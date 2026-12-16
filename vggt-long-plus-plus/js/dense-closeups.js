import { clamp, linkProgram, radians, readPointCloud } from "./point-cloud-data.js";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const panelTimes = new WeakMap();
let playbackChoice;
let hardwareWebGL;

// The virtual cameras orbit the selected landmarks in metric coordinates.
function cameraView(yaw, pitch, { pivot, lens, fromNative }) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const [px, py, pz] = pivot;
  const right = [cy, 0, -sy, px - cy * px + sy * pz];
  const down = [sy * sp, cp, cy * sp, py - sy * sp * px - cp * py - cy * sp * pz];
  const forward = [sy * cp, -sp, cy * cp, pz - sy * cp * px + sp * py - cy * cp * pz];
  const [fx, fy, cx, cyOffset] = lens;
  const view = {
    x: right.map((v, k) => fx * v + cx * forward[k]),
    y: down.map((v, k) => -fy * v + cyOffset * forward[k]),
    z: forward,
  };
  if (fromNative) {
    // The teaser camera uses a different basis from the stored points.
    for (const axis of ["x", "y", "z"]) {
      const row = view[axis];
      view[axis] = row.map((_, j) =>
        row[0] * fromNative[0][j] + row[1] * fromNative[1][j] +
        row[2] * fromNative[2][j] + (j === 3 ? row[3] : 0),
      );
    }
  }
  return view;
}

const imageWidth = 640, imageHeight = 400;

// Visibility masks select point sets. The camera itself moves continuously.
function visibilityBit(x, y) {
  const col = x <= -5 ? 0 : x >= 5 ? 2 : 1;
  const row = y <= -3 ? 0 : y >= 3 ? 2 : 1;
  return 1 << (3 * row + col);
}

function inspectionAngle(yaw, pitch, expanded) {
  const limit = expanded ? 16 : 5;
  const x = clamp(yaw / radians, -limit, limit);
  const y = expanded ? clamp(pitch / radians, -8, 8) : 0;
  let group = 0;
  if (y !== 0 || Math.abs(x) > 5) {
    const left = Math.floor(x), right = Math.ceil(x);
    const bottom = Math.floor(y), top = Math.ceil(y);
    group = visibilityBit(left, bottom) | visibilityBit(left, top)
          | visibilityBit(right, bottom) | visibilityBit(right, top);
  }
  return { x, y, group };
}

function createRenderer(canvas) {
  if (hardwareWebGL === undefined) {
    const probe = document.createElement("canvas").getContext("webgl", {
      failIfMajorPerformanceCaveat: true,
    });
    const info = probe?.getExtension("WEBGL_debug_renderer_info");
    const driver = info
      ? probe.getParameter(info.UNMASKED_RENDERER_WEBGL)
      : "";
    // The typed-array rasterizer avoids a software GL driver's per-point overhead.
    hardwareWebGL =
      !!probe &&
      !/swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(
        driver,
      );
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  const gl =
    hardwareWebGL &&
    canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
    });
  return gl ? webglRenderer(canvas, gl) : softwareRenderer(canvas);
}

function webglRenderer(canvas, gl) {
  const program = linkProgram(gl, `
      precision highp float;
      attribute vec3 position, rgb;
      attribute float visibility;
      uniform vec3 origin, stepSize;
      uniform vec4 viewX, viewY, viewZ, activeBits;
      varying vec3 color;
      void main() {
        // WebGL 1 has no integer bitwise operators. Each nonzero multiplier
        // shifts one of the four neighboring visibility bits into the low bit.
        if (visibility >= 0. && !any(greaterThan(
            mod(floor(visibility * activeBits), 2.), vec4(.5)))) {
          gl_Position = vec4(2., 2., 2., 1.);
          gl_PointSize = 1.;
          return;
        }
        vec4 p = vec4(origin + stepSize * position, 1.);
        float depth = dot(viewZ, p);
        vec2 size = vec2(640., 400.);
        vec2 projected = vec2(dot(viewX, p), -dot(viewY, p)) / depth;
        vec2 pixel = floor((.5 + .5 * projected) * size);
        vec2 center = (pixel + .5) / size * 2. - 1.;
        gl_Position = vec4(center.x, -center.y, (depth - .1) / 199.9 * 2. - 1., 1.);
        gl_PointSize = 1.;
        color = rgb;
      }`, `
      precision mediump float;
      varying vec3 color;
      void main() {
        gl_FragColor = vec4(color, 1.);
      }`);
  const present = linkProgram(gl, `
      attribute vec2 corner;
      varying vec2 uv;
      void main() {
        uv = corner * .5 + .5;
        gl_Position = vec4(corner, 0., 1.);
      }`, `
      precision highp float;
      uniform sampler2D nativeImage;
      uniform vec2 outputPixel;
      varying vec2 uv;
      void main() {
        vec4 color = vec4(0.);
        for (int y = 0; y < 4; y++) {
          for (int x = 0; x < 4; x++) {
            vec2 offset = (vec2(float(x), float(y)) + .5) / 4. - .5;
            color += texture2D(nativeImage, uv + offset * outputPixel);
          }
        }
        gl_FragColor = color / 16.;
      }`);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(present, "corner");
  const outputPixel = gl.getUniformLocation(present, "outputPixel");
  const image = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, image);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, imageWidth, imageHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, imageWidth, imageHeight);
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw Error("Point rendering unavailable");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const position = gl.getAttribLocation(program, "position");
  const rgb = gl.getAttribLocation(program, "rgb");
  const mask = gl.getAttribLocation(program, "visibility");
  const activeBits = new Float32Array(4);
  const u = Object.fromEntries(
    ["origin", "stepSize", "viewX", "viewY", "viewZ", "activeBits"].map(
      (name) => [name, gl.getUniformLocation(program, name)],
    ),
  );
  const clouds = new Map();
  return {
    kind: "webgl",
    upload(index, data, expanded = false) {
      const key = index + (expanded ? 4 : 0);
      if (clouds.has(key)) gl.deleteBuffer(clouds.get(key).buffer);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      let maskOffset;
      if (data.visibility) {
        maskOffset = 2 * Math.ceil(data.vertices.byteLength / 2);
        gl.bufferData(gl.ARRAY_BUFFER, maskOffset + data.visibility.byteLength, gl.STATIC_DRAW);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.vertices);
        gl.bufferSubData(gl.ARRAY_BUFFER, maskOffset, data.visibility);
      } else {
        gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
      }
      clouds.set(key, { buffer, maskOffset, count: data.count, origin: data.origin, step: data.step });
    },
    draw(rects, view, group) {
      activeBits.fill(0);
      for (let bit = 1, i = 0; bit <= group; bit *= 2) {
        if (group & bit) activeBits[i++] = 1 / bit;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const [index, { x, top, w, h }] of rects.entries()) {
        if (!w || !h) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, imageWidth, imageHeight);
        gl.clearColor(1, 1, 1, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(program);
        gl.enableVertexAttribArray(position);
        gl.enableVertexAttribArray(rgb);
        gl.uniform4fv(u.viewX, view.x);
        gl.uniform4fv(u.viewY, view.y);
        gl.uniform4fv(u.viewZ, view.z);
        gl.uniform4fv(u.activeBits, activeBits);
        for (const key of group ? [index, index + 4] : [index]) {
          const cloud = clouds.get(key);
          if (!cloud) continue;
          gl.uniform3fv(u.origin, cloud.origin);
          gl.uniform3fv(u.stepSize, cloud.step);
          gl.bindBuffer(gl.ARRAY_BUFFER, cloud.buffer);
          gl.vertexAttribPointer(position, 3, gl.UNSIGNED_SHORT, false, 0, 0);
          gl.vertexAttribPointer(rgb, 3, gl.UNSIGNED_BYTE, true, 0, cloud.count * 6);
          if (cloud.maskOffset !== undefined) {
            gl.enableVertexAttribArray(mask);
            gl.vertexAttribPointer(mask, 1, gl.UNSIGNED_SHORT, false, 0, cloud.maskOffset);
          } else {
            gl.disableVertexAttribArray(mask);
            gl.vertexAttrib1f(mask, -1);
          }
          gl.drawArrays(gl.POINTS, 0, cloud.count);
        }
        gl.disableVertexAttribArray(position);
        gl.disableVertexAttribArray(rgb);
        gl.disableVertexAttribArray(mask);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(x, canvas.height - top - h, w, h);
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(present);
        gl.uniform2f(outputPixel, 1 / w, 1 / h);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(corner);
      }
    },
    dispose() {
      for (const cloud of clouds.values()) gl.deleteBuffer(cloud.buffer);
      gl.deleteBuffer(quad);
      gl.deleteTexture(image);
      gl.deleteRenderbuffer(depth);
      gl.deleteFramebuffer(target);
      gl.deleteProgram(present);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function softwareRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  const clouds = new Map();
  const nativeCanvas = document.createElement("canvas");
  nativeCanvas.width = imageWidth;
  nativeCanvas.height = imageHeight;
  const native = nativeCanvas.getContext("2d");
  const image = native.createImageData(imageWidth, imageHeight);
  const pixels = new Uint32Array(image.data.buffer);
  const depth = new Float32Array(pixels.length);
  return {
    kind: "canvas",
    upload(index, { count, vertices, origin, step, visibility }, expanded = false) {
      const encoded = new Uint16Array(vertices.buffer, vertices.byteOffset, count * 3);
      const rgb = vertices.subarray(count * 6);
      const xyz = new Float32Array(count * 3);
      const bytes = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          xyz[3 * i + k] = origin[k] + step[k] * encoded[3 * i + k];
          bytes[4 * i + k] = rgb[3 * i + k];
        }
        bytes[4 * i + 3] = 255;
      }
      clouds.set(index + (expanded ? 4 : 0), { xyz, colors: new Uint32Array(bytes.buffer), visibility });
    },
    draw(rects, view, group) {
      const [xx, xy, xz, xt] = view.x, [yx, yy, yz, yt] = view.y, [zx, zy, zz, zt] = view.z;
      const halfW = imageWidth / 2, halfH = imageHeight / 2;
      for (const [index, rect] of rects.entries()) {
        if (!rect.w || !rect.h) continue;
        pixels.fill(0xffffffff);
        depth.fill(Infinity);
        for (const key of group ? [index, index + 4] : [index]) {
          const cloud = clouds.get(key);
          if (!cloud) continue;
          const { xyz, colors, visibility } = cloud;
          for (let i = 0, k = 0; i < colors.length; i++, k += 3) {
            if (visibility && !(visibility[i] & group)) continue;
            const a = xyz[k], b = xyz[k + 1], c = xyz[k + 2];
            const d = zx * a + zy * b + zz * c + zt;
            if (d < .1 || d >= 200) continue;
            const inv = 1 / d;
            const px = Math.floor((xx * a + xy * b + xz * c + xt) * inv * halfW + halfW);
            const py = Math.floor(halfH - (yx * a + yy * b + yz * c + yt) * inv * halfH);
            if (px < 0 || py < 0 || px >= imageWidth || py >= imageHeight) continue;
            const j = py * imageWidth + px;
            if (d < depth[j]) { depth[j] = d; pixels[j] = colors[i]; }
          }
        }
        native.putImageData(image, 0, 0);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(nativeCanvas, rect.x, rect.top, rect.w, rect.h);
      }
    },
    dispose() { clouds.clear(); },
  };
}

class CloseupRow {
  constructor(row, holdPointer, togglePlayback, onLost, onRestore) {
    this.row = row;
    this.onLost = onLost;
    this.cells = [...row.querySelectorAll("[data-points]")].filter(cell => cell.offsetWidth);
    this.canvas = document.createElement("canvas");
    this.canvas.className = "closeup-overlay";
    this.canvas.hidden = true;
    this.canvas.setAttribute("aria-hidden", "true");
    row.append(this.canvas);
    this.sweepYaw = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.returnView = null;
    this.frame = 0;
    this.events = new AbortController();
    const { signal } = this.events;
    this.resize = new ResizeObserver(() => {
      this.layout = null;
      this.lastCamera = null;
      this.refresh();
    });
    this.resize.observe(row);
    const rail = row.closest(".dense-rail");
    let pointer;
    row.addEventListener("pointerdown", (event) => {
      if (pointer || event.button !== 0 || !event.target.closest("[data-points]")) return;
      const narrowTouch = event.pointerType === "touch" && rail.scrollWidth > rail.clientWidth + 1;
      pointer = {
        id: event.pointerId, startX: event.clientX, startY: event.clientY,
        x: event.clientX, y: event.clientY, started: event.timeStamp,
        scrollLeft: rail.scrollLeft, action: narrowTouch ? "pending" : "orbit",
      };
      row.setPointerCapture(event.pointerId);
      holdPointer(event.pointerId, true);
    }, { signal });
    row.addEventListener("pointermove", (event) => {
      if (pointer?.id !== event.pointerId) return;
      const travelX = event.clientX - pointer.startX, travelY = event.clientY - pointer.startY;
      if (pointer.action === "pending") {
        if (Math.max(Math.abs(travelX), Math.abs(travelY)) < 4) return;
        // A quick horizontal swipe traverses the narrow gallery. A held drag or a vertical drag orbits.
        const swipe = Math.abs(travelX) > Math.abs(travelY) && event.timeStamp - pointer.started < 230;
        pointer.action = swipe ? "scroll" : "orbit";
      }
      if (pointer.action === "scroll") {
        rail.scrollLeft = pointer.scrollLeft - travelX;
      } else {
        const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
        if (dx || dy) {
          pointer.orbited = true;
          this.rotate(dx * 0.004, dy * 0.004);
        }
      }
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }, { signal });
    for (const type of ["pointerup", "lostpointercapture", "pointercancel"]) {
      row.addEventListener(
        type,
        (e) => {
          if (pointer?.id === e.pointerId) {
            if (pointer.orbited && this.lastCamera) {
              // Late inspection data must not change the pose the user just released.
              this.startReturn(this.lastCamera.x * radians, this.lastCamera.y * radians);
            }
            pointer = undefined;
            holdPointer(e.pointerId, false);
          }
        },
        { signal },
      );
    }
    row.addEventListener("dblclick", () => this.reset(), { signal });
    row.addEventListener(
      "keydown",
      (e) => {
        const delta = {
          ArrowLeft: [-0.09, 0],
          ArrowRight: [0.09, 0],
          ArrowUp: [0, -0.06],
          ArrowDown: [0, 0.06],
        }[e.key];
        if (delta) {
          e.preventDefault();
          this.rotate(...delta);
          this.startReturn(this.yaw, this.pitch);
        } else if (e.key === "Home") {
          e.preventDefault();
          this.reset();
        } else if (e.key === " ") {
          e.preventDefault();
          if (!e.repeat) togglePlayback();
        }
      },
      { signal },
    );
    this.canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        this.loading?.abort();
        this.extraLoading?.abort();
        this.expanded = false;
        this.lastCamera = null;
        this.ready = false;
        this.visible = false;
        this.renderer = null;
        this.canvas.hidden = true;
        this.row.removeAttribute("data-orbit");
        onLost();
      },
      { signal },
    );
    this.canvas.addEventListener("webglcontextrestored", onRestore, {
      signal,
    });
  }
  rotate(dx, dy) {
    if (!this.visible) return;
    if (!this.expanded && !this.extraFailed) this.loadExtra().catch(() => {});
    this.returnView = null;
    this.yaw = clamp(this.yaw + dx, -16 * radians, 16 * radians);
    this.pitch = clamp(this.pitch + dy, -8 * radians, 8 * radians);
    this.refresh();
  }
  reset() {
    if (!this.visible) return;
    this.returnView = null;
    this.yaw = this.sweepYaw;
    this.pitch = 0;
    this.refresh();
  }
  startReturn(yaw, pitch) {
    this.yaw = yaw;
    this.pitch = pitch;
    const distance = Math.hypot(yaw - this.sweepYaw, pitch) / radians;
    this.returnView = { yaw, pitch, elapsed: 0, duration: 460 + 62 * distance };
  }
  setSweep(yaw, delta) {
    this.sweepYaw = yaw;
    const from = this.returnView;
    if (from) {
      from.elapsed += delta;
      const t = Math.min(from.elapsed / from.duration, 1);
      const blend = t * t * (3 - 2 * t);
      this.yaw = from.yaw + (yaw - from.yaw) * blend;
      this.pitch = from.pitch * (1 - blend);
      if (t === 1) this.returnView = null;
    } else {
      this.yaw = yaw;
      this.pitch = 0;
    }
    this.draw();
  }
  async loadExtra() {
    if (this.expanded || this.extraLoading || !this.ready) return;
    const request = new AbortController();
    this.extraLoading = request;
    try {
      // Prepare each packet on arrival and expose the wider view once all four are ready.
      await Promise.all(this.cells.map(async (cell, index) => {
        const data = await readPointCloud(cell.dataset.orbitPoints, request.signal);
        if (!request.signal.aborted) this.renderer.upload(index, data, true);
      }));
      if (request.signal.aborted) return;
      this.expanded = true;
      this.extraFailed = false;
      this.refresh();
    } catch (error) {
      if (!request.signal.aborted) {
        this.extraFailed = true;
        this.onLost(true);
        throw error;
      }
    } finally {
      request.abort();
      if (this.extraLoading === request) this.extraLoading = null;
    }
  }
  async load() {
    if (this.ready) {
      if (this.extraFailed) await this.loadExtra();
      return;
    }
    const request = new AbortController();
    this.loading = request;
    try {
      this.renderer ||= createRenderer(this.canvas);
      await Promise.all(
        this.cells.map(async (cell, index) => {
          const data = await readPointCloud(
            cell.dataset.points,
            request.signal,
          );
          if (!request.signal.aborted) {
            this.camera = data.camera;
            this.renderer.upload(index, data);
          }
        }),
      );
      this.ready = !request.signal.aborted;
    } catch (error) {
      request.abort();
      throw error;
    } finally {
      if (this.loading === request) this.loading = null;
    }
  }
  measure() {
    const bounds = this.row.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(bounds.width * dpr);
    this.canvas.height = Math.round(bounds.height * dpr);
    return this.cells.map((cell) => {
      const b = cell.getBoundingClientRect(),
        border = cell.clientLeft;
      if (!b.width) return { w: 0, h: 0 };
      const x = Math.round((b.left - bounds.left + border) * dpr),
        top = Math.round((b.top - bounds.top + border) * dpr);
      return {
        x,
        top,
        w: Math.round((b.right - bounds.left - border) * dpr) - x,
        h: Math.round((b.bottom - bounds.top - border) * dpr) - top,
      };
    });
  }
  refresh() {
    if (this.frame || !this.ready || !this.visible) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }
  draw() {
    if (!this.ready || !this.visible) return;
    this.layout ||= this.measure();
    if (!this.layout) return;
    this.canvas.hidden = false;
    const a = inspectionAngle(this.yaw, this.pitch, this.expanded);
    if (this.lastCamera?.x === a.x && this.lastCamera?.y === a.y) return;
    this.lastCamera = a;
    this.renderer.draw(this.layout, cameraView(a.x * radians, a.y * radians, this.camera), a.group);
    this.row.dataset.orbit = this.renderer.kind;
  }
  dispose() {
    this.events.abort();
    this.loading?.abort();
    this.extraLoading?.abort();
    this.resize.disconnect();
    this.row.removeAttribute("data-orbit");
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    this.renderer?.dispose();
  }
}

// Only request the visible comparisons, including when rotating a phone or switching methods.
export function mountPanel(panel) {
  const picker = panel.querySelector(".compare-picker");
  const paired = matchMedia("(max-width: 760px)");
  let dispose = mountRows(panel);
  function remount() {
    dispose();
    dispose = mountRows(panel);
  }
  picker.addEventListener("change", remount);
  paired.addEventListener("change", remount);
  return () => {
    picker.removeEventListener("change", remount);
    paired.removeEventListener("change", remount);
    dispose();
  };
}

// Both landmarks share one clock. All maps in each row share the same camera move.
function mountRows(panel) {
  const events = new AbortController(),
    { signal } = events;
  const rail = panel.querySelector(".dense-rail");
  const retryButton = panel.querySelector(".dense-retry");
  const playback = document.getElementById("toggle-motion");
  const reset = document.getElementById("reset-comparison");
  const cycle = 6200;
  const heldPointers = new Set();
  let visible = false,
    ready = false,
    busy = false,
    failed = false;
  let elapsed = panelTimes.get(panel) ?? 0,
    frame = 0,
    lastDraw = null;
  const playing = () => playbackChoice ?? !reducedMotion.matches;
  const rows = [...panel.querySelectorAll(".dense-row")].map(
    (row) => new CloseupRow(row, holdPointer, togglePlayback, lost, prepare),
  );
  function controls() {
    retryButton.hidden = !failed;
    panel.setAttribute("aria-busy", String(busy));
    playback.disabled = reset.disabled = !ready;
    playback.classList.toggle("paused", !playing());
    playback.title = playing() ? "Pause" : "Play";
    playback.querySelector("span").textContent = playback.title;
  }
  function togglePlayback() {
    if (!ready) return;
    playbackChoice = !playing();
    sync();
  }
  function updateView(delta = 0) {
    const yaw = 5 * radians * Math.sin((2 * Math.PI * elapsed) / cycle);
    for (const row of rows) row.setSweep(yaw, delta);
  }
  function tick(now) {
    const sinceDraw = lastDraw === null ? 0 : now - lastDraw;
    const interval = hardwareWebGL ? 1000 / 60 : 1000 / 30;
    if (lastDraw === null || sinceDraw >= interval - 1) {
      // A slow frame advances the visual clock by at most 50 ms.
      const delta = Math.min(sinceDraw, 50);
      elapsed = (elapsed + delta) % cycle;
      lastDraw = now;
      updateView(delta);
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    if (
      ready &&
      playing() &&
      visible &&
      !document.hidden &&
      !heldPointers.size
    ) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      lastDraw = null;
    }
    controls();
  }
  function holdPointer(id, held) {
    if (held) heldPointers.add(id);
    else heldPointers.delete(id);
    sync();
  }
  function lost(optional = false) {
    if (!optional) ready = false;
    failed = true;
    sync();
  }
  async function prepare() {
    if (signal.aborted || busy || (ready && !failed)) return;
    busy = true;
    failed = false;
    controls();
    try {
      const results = await Promise.allSettled(rows.map((row) => row.load()));
      if (signal.aborted) return;
      const firstView = !ready;
      ready = rows.every((row) => row.ready);
      failed = !ready || results.some((result) => result.status === "rejected");
      if (ready) {
        for (const row of rows) row.visible = true;
        if (firstView) updateView();
      }
    } finally {
      busy = false;
      if (!signal.aborted) sync();
    }
  }
  retryButton.addEventListener("click", prepare, { signal });
  playback.addEventListener("click", togglePlayback, { signal });
  reset.addEventListener("click", () => {
    playbackChoice = false;
    elapsed = 0;
    for (const row of rows) row.reset();
    updateView();
    sync();
  }, { signal });
  const preload = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        preload.disconnect();
        prepare();
      }
    },
    { rootMargin: "200px 0px" },
  );
  const visibility = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
      sync();
    },
    { threshold: [0, 0.35] },
  );
  preload.observe(rail);
  visibility.observe(rail);
  document.addEventListener("visibilitychange", sync, { signal });
  reducedMotion.addEventListener("change", sync, { signal });
  controls();
  return () => {
    panelTimes.set(panel, elapsed);
    events.abort();
    preload.disconnect();
    visibility.disconnect();
    cancelAnimationFrame(frame);
    retryButton.hidden = true;
    for (const row of rows) row.dispose();
  };
}
