import { clamp, linkProgram, radians, readPointCloud } from "./point-cloud-data.js";
import { cameraFrusta } from "./camera-frusta.js";
import { closeExplorer, enableExpansion } from "./explorer.js?v=a2d4d3ccbf";

const cache = new Map();
const detailRaster = { width: 720, height: 480, diameter: 1.38 };
const compact = matchMedia("(max-width: 680px), (pointer: coarse)");

function createViewer(drawOverlay) {
  const canvas = document.createElement("canvas");
  canvas.className = "point-view";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-describedby", "map-controls");
  canvas.tabIndex = 0;
  canvas.hidden = true;
  let card, stage, poster, resetButton, retryButton, status;
  let pending, cloud, renderer, orbit, base, overlay, detailSurface;
  let frame = 0;
  let graphicsLost = false;
  let expanded, cameraRequest;
  let pointScale = 1, showTrajectory = false;

  function axes(yaw, pitch) {
    const [x, y, z] = cloud.camera.axes;
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      b = Math.sin(pitch),
      a = Math.cos(pitch);
    return {
      right: x.map((v, i) => c * v - s * z[i]),
      up: x.map((v, i) => -s * b * v + a * y[i] - c * b * z[i]),
      back: x.map((v, i) => s * a * v + b * y[i] + c * a * z[i]),
    };
  }

  function fit(aspect) {
    if (base?.aspect === aspect) return base;
    const { yaw, pitch, fov, margin, support, anchor, inspection } = cloud.camera;
    const focal = 1 / Math.tan((fov * radians) / 2);
    if (inspection) {
      // Keep the calibrated field of view of a landmark as its viewport resizes.
      base = {
        aspect, center: inspection.center, distance: inspection.distance,
        focal: focal * Math.min(1, aspect / inspection.aspect),
      };
      return base;
    }
    const { right, up } = axes(yaw * radians, pitch * radians);
    const slopes = [(aspect * margin) / focal, margin / focal];
    const center = anchor.slice();
    let distance = 0;
    for (const [k, axis] of [right, up].entries()) {
      const upper = Math.max(...support.map((p) => p[k] + p[2] * slopes[k]));
      const lower = Math.min(...support.map((p) => p[k] - p[2] * slopes[k]));
      const offset = (upper + lower) / 2;
      for (let i = 0; i < 3; i++) center[i] += offset * axis[i];
      distance = Math.max(distance, (upper - lower) / (2 * slopes[k]));
    }
    base = { aspect, focal, center, distance };
    return base;
  }

  function camera() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    const aspect = cloud.camera.inspection ? detailRaster.width / detailRaster.height : w / h;
    const initial = fit(aspect);
    const distance = initial.distance * orbit.zoom;
    const { radius } = cloud.camera;
    return {
      ...axes(orbit.yaw, orbit.pitch),
      aspect,
      focal: initial.focal,
      initial: initial.distance,
      distance,
      center: initial.center.map((v, i) => v + orbit.pan[i]),
      near: Math.max(radius * 0.00006, distance * 0.0007),
      far: distance + 3 * radius + Math.hypot(...orbit.pan),
      diameter: pointScale * (cloud.camera.inspection ? detailRaster.diameter : clamp(h * 0.002408, 0.672, 1.6)),
      cameras: cloud.trail && (expanded ? showTrajectory : !!cloud.camera.cameraTrail),
    };
  }

  function webGLRenderer(gl) {
    const vertex = `
      attribute vec3 position, color;
      uniform vec3 center, right, up, back, origin, pointStep;
      uniform float distanceToCenter, initial, focal, aspect, near, far, size, inspect;
      uniform vec2 raster;
      varying vec2 sampleCenter;
      varying float sampleRadius;
      varying vec3 rgb;
      void main() {
        vec3 v = position * pointStep + (origin - center);
        float z = distanceToCenter - dot(v, back);
        gl_Position = vec4(dot(v, right)*focal/aspect, dot(v, up)*focal,
            ((far+near)*z - 2.0*near*far)/(far-near), z);
        float diameter = size*clamp(pow(initial/max(near,z),0.7),0.55,6.0);
        gl_PointSize = diameter;
        sampleRadius = .5*diameter;
        sampleCenter = vec2(0.);
        if (inspect > .5) {
          sampleCenter = (gl_Position.xy/z*.5+.5)*raster;
          vec2 pixel = floor(sampleCenter)+.5;
          gl_Position.xy = (2.*pixel/raster-1.)*z;
          gl_PointSize = 2.*ceil(sampleRadius)+1.;
        }
        rgb = color;
      }`;
    const fragment = `
      #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      varying vec3 rgb;
      uniform float inspect;
      uniform bool cameraEdges;
      varying vec2 sampleCenter;
      varying float sampleRadius;
      void main() {
        if (inspect > .5) {
          vec2 d = gl_FragCoord.xy - sampleCenter;
          if (dot(d,d) > sampleRadius*sampleRadius) discard;
        } else if (!cameraEdges && distance(gl_PointCoord,vec2(0.5)) > .5) discard;
        gl_FragColor = vec4(rgb,1.0);
      }`;
    const program = linkProgram(gl, vertex, fragment);
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const position = gl.getAttribLocation(program, "position");
    const color = gl.getAttribLocation(program, "color");
    gl.enableVertexAttribArray(position);
    gl.enableVertexAttribArray(color);
    function bindPoints(count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(position, 3, gl.UNSIGNED_SHORT, false, 0, 0);
      gl.vertexAttribPointer(color, 3, gl.UNSIGNED_BYTE, true, 0, count * 6);
    }
    let wireMesh;
    const u = {};
    for (const name of [
      "origin",
      "pointStep",
      "center",
      "right",
      "up",
      "back",
      "distanceToCenter",
      "initial",
      "focal",
      "aspect",
      "near",
      "far",
      "size",
      "inspect",
      "raster",
      "cameraEdges",
    ])
      u[name] = gl.getUniformLocation(program, name);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(1, 1, 1, 1);
    return {
      kind: "webgl",
      set(data) {
        bindPoints(data.count);
        gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
        if (data.trail) this.setTrail(data.trail);
      },
      setTrail(trail) {
        wireMesh ??= cameraFrusta.webGL(gl, position, color);
        wireMesh.set(trail);
      },
      draw(v, dpr) {
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        for (const k of ["center", "right", "up", "back"])
          gl.uniform3fv(u[k], v[k]);
        for (const k of ["initial", "focal", "aspect", "near", "far"])
          gl.uniform1f(u[k], v[k]);
        gl.uniform1f(u.distanceToCenter, v.distance);
        gl.uniform1f(u.inspect, cloud.camera.inspection ? 1 : 0);
        gl.uniform2f(u.raster, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.uniform1f(u.size, cloud.camera.inspection ? v.diameter : v.diameter * dpr);
        bindPoints(cloud.count);
        gl.uniform3fv(u.origin, cloud.origin);
        gl.uniform3fv(u.pointStep, cloud.step);
        gl.uniform1i(u.cameraEdges, 0);
        gl.drawArrays(gl.POINTS, 0, cloud.count);
        if (v.cameras) {
          // Keep the route visible over the map while preserving depth between frusta.
          gl.clear(gl.DEPTH_BUFFER_BIT);
          gl.uniform3fv(u.origin, cloud.trail.origin);
          gl.uniform3fv(u.pointStep, cloud.trail.step);
          gl.uniform1i(u.cameraEdges, 1);
          wireMesh.draw(cloud.trail);
        }
      },
    };
  }

  // A z-buffered software view keeps the same 3D interaction on devices without WebGL.
  function canvasRenderer(ctx) {
    let xyz, colors, image, depth, drawCameras;
    return {
      kind: "canvas",
      setTrail(trail) {
        drawCameras = cameraFrusta.software(trail);
      },
      set(data) {
        drawCameras = data.trail ? cameraFrusta.software(data.trail) : null;
        const positions = new Uint16Array(
          data.vertices.buffer,
          0,
          3 * data.count,
        );
        const rgb = data.vertices.subarray(6 * data.count);
        const step = data.camera.inspection || data.trail ? 1 : Math.max(1, Math.ceil(data.count / 200000));
        const count = Math.ceil(data.count / step);
        xyz = new Float32Array(3 * count);
        colors = new Uint8Array(3 * count);
        for (let i = 0, k = 0; i < data.count; i += step, k += 3) {
          for (let d = 0; d < 3; d++) {
            xyz[k + d] = data.origin[d] + positions[3 * i + d] * data.step[d];
            colors[k + d] = rgb[3 * i + d];
          }
        }
      },
      draw(v, dpr) {
        const w = ctx.canvas.width,
          h = ctx.canvas.height;
        if (!image || image.width !== w || image.height !== h) {
          image = ctx.createImageData(w, h);
          depth = new Float32Array(w * h);
        }
        const pixels = image.data;
        pixels.fill(255);
        depth.fill(Infinity);
        const k = (v.focal * h) / 2;
        for (let i = 0; i < xyz.length; i += 3) {
          const x = xyz[i] - v.center[0],
            y = xyz[i + 1] - v.center[1],
            z = xyz[i + 2] - v.center[2];
          const distance =
            v.distance - (x * v.back[0] + y * v.back[1] + z * v.back[2]);
          if (distance < v.near) continue;
          const px =
            w / 2 +
            ((x * v.right[0] + y * v.right[1] + z * v.right[2]) * k) /
              distance;
          const py =
            h / 2 -
            ((x * v.up[0] + y * v.up[1] + z * v.up[2]) * k) / distance;
          const r = v.diameter * (cloud.camera.inspection ? .5 : dpr * .72) *
            clamp((v.initial / distance) ** .7, .55, 6);
          for (
            let row = Math.max(0, Math.ceil(py - r - 0.5));
            row < h && row + 0.5 <= py + r;
            row++
          ) {
            for (
              let col = Math.max(0, Math.ceil(px - r - 0.5));
              col < w && col + 0.5 <= px + r;
              col++
            ) {
              const j = row * w + col;
              if (
                (col + 0.5 - px) ** 2 + (row + 0.5 - py) ** 2 > r * r ||
                distance >= depth[j]
              )
                continue;
              depth[j] = distance;
              pixels[4 * j] = colors[i];
              pixels[4 * j + 1] = colors[i + 1];
              pixels[4 * j + 2] = colors[i + 2];
            }
          }
        }
        if (v.cameras) {
          depth.fill(Infinity);
          drawCameras(v, image, depth);
        }
        ctx.putImageData(image, 0, 0);
      },
    };
  }

  function makeRenderer(inspection) {
    if (inspection && !detailSurface) {
      detailSurface = document.createElement("canvas");
      detailSurface.width = detailRaster.width;
      detailSurface.height = detailRaster.height;
      detailSurface.addEventListener("webglcontextlost", onContextLost);
      detailSurface.addEventListener("webglcontextrestored", onContextRestored);
    }
    const target = inspection ? detailSurface : canvas;
    const gl = target.getContext("webgl", {
      alpha: false,
      antialias: !inspection,
      depth: true,
    });
    let source;
    if (gl) source = webGLRenderer(gl);
    else {
      const ctx = target.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("Canvas unavailable");
      source = canvasRenderer(ctx);
    }
    if (!inspection) return source;
    // Resolve the entire fixed point raster into device pixels. Letting CSS minify
    // the raw WebGL canvas would sample isolated holes and exaggerate their size.
    const display = canvas.getContext("2d", { alpha: false });
    if (!display) throw new Error("Canvas unavailable");
    const highQuality = "imageSmoothingQuality" in display;
    const halves = [];
    return {
      kind: source.kind,
      set: source.set,
      draw(view, dpr) {
        source.draw(view, dpr);
        let image = target;
        if (highQuality) display.imageSmoothingQuality = "high";
        else {
          // Bilinear filtering averages all four source pixels at each exact 2:1 step.
          for (let i = 0; image.width >= 2 * canvas.width && image.height >= 2 * canvas.height; i++) {
            if (!halves[i]) {
              const level = document.createElement("canvas");
              level.width = Math.floor(image.width / 2);
              level.height = Math.floor(image.height / 2);
              halves[i] = level.getContext("2d", { alpha: false });
            }
            const half = halves[i];
            half.drawImage(image, 0, 0, half.canvas.width, half.canvas.height);
            image = half.canvas;
          }
        }
        display.drawImage(image, 0, 0, canvas.width, canvas.height);
      },
    };
  }
  function draw() {
    frame = 0;
    if (!cloud || canvas.hidden || !canvas.clientWidth) return;
    const inspection = cloud.camera.inspection;
    const dpr = inspection ? clamp(devicePixelRatio || 1, 1, 2) :
      renderer.kind === "webgl" ? clamp(devicePixelRatio || 1, 1.5, 2) : 1;
    const bounds = inspection && canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round((bounds ? bounds.width : canvas.clientWidth) * dpr));
    const h = Math.max(1, Math.round((bounds ? bounds.height : canvas.clientHeight) * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const view = camera();
    renderer.draw(view, dpr);
    overlay?.(view);
  }
  function refresh() {
    if (!frame && cloud) frame = requestAnimationFrame(draw);
  }
  function reset(drawNext = true) {
    orbit = {
      yaw: Number(card.dataset.restYaw ?? cloud.camera.yaw) * radians,
      pitch: Number(card.dataset.restPitch ?? cloud.camera.pitch) * radians,
      zoom: 1,
      pan: [0, 0, 0],
    };
    if (drawNext) refresh();
  }
  function showPoster() {
    cancelTrajectory();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    cloud = null;
    overlay?.(null);
    canvas.hidden = resetButton.hidden = retryButton.hidden = true;
    poster.hidden = false;
    status.textContent = "";
    stage.removeAttribute("aria-busy");
    expanded?.(false, false);
  }

  function showCloud(data) {
    if (!renderer) renderer = makeRenderer(data.camera.inspection);
    renderer.set(data);
    cloud = data;
    base = null;
    canvas.dataset.renderer = renderer.kind;
    canvas.hidden = false;
    reset(false);
    draw();
    poster.hidden = retryButton.hidden = true;
    resetButton.hidden = false;
    status.textContent = "";
    if (expanded) updateTrajectory();
  }

  function cancelTrajectory() {
    cameraRequest?.abort();
    cameraRequest = null;
  }

  // City maps include their camera path. Benchmark maps fetch it only when shown.
  async function updateTrajectory() {
    expanded(true, showTrajectory && !!cloud.trail);
    if (!showTrajectory || cloud.trail || !card.dataset.cameras || cameraRequest) return;
    status.textContent = "";
    const request = new AbortController();
    cameraRequest = request;
    try {
      const response = await fetch(card.dataset.cameras, { signal: request.signal });
      if (!response.ok) throw Error("Camera data unavailable");
      const buffer = await response.arrayBuffer();
      if (request.signal.aborted) return;
      const count = buffer.byteLength / 33;
      if (!Number.isInteger(count) || !count) throw Error("Invalid camera data");
      const trail = {
        count, origin: cloud.origin, step: cloud.step,
        vertices: new Uint16Array(buffer, 0, 15 * count),
        colors: new Uint8Array(buffer, 30 * count),
      };
      renderer.setTrail(trail);
      cloud.trail = trail;
      expanded(true, true);
      refresh();
    } catch {
      if (request.signal.aborted) return;
      status.textContent = "Camera trajectory unavailable.";
      expanded(true, false, true);
    } finally {
      if (cameraRequest === request) cameraRequest = null;
    }
  }

  function setDisplay(size, visible) {
    pointScale = size;
    showTrajectory = visible;
    if (!visible) cancelTrajectory();
    if (expanded && cloud) updateTrajectory();
    refresh();
  }

  function setExpanded(onChange) {
    expanded = onChange;
    if (!expanded) {
      if (cloud) status.textContent = "";
      setDisplay(1, false);
    } else if (!cloud) loadCurrent();
  }

  async function loadCurrent() {
    if (!card || pending || cloud || graphicsLost) return;
    if (location.protocol === "file:") {
      status.textContent = "Use the HTTP preview for the interactive view.";
      return;
    }
    const controller = new AbortController();
    pending = controller;
    retryButton.hidden = true;
    status.textContent = "Loading point cloud…";
    stage.setAttribute("aria-busy", "true");
    try {
      const url = new URL(card.dataset.cloud, document.baseURI).href;
      let data = cache.get(url);
      if (!data) {
        data = await readPointCloud(url, controller.signal);
        if (controller.signal.aborted) return;
        if (cache.size >= 6) cache.delete(cache.keys().next().value);
        cache.set(url, data);
      }
      if (!graphicsLost) showCloud(data);
    } catch {
      if (controller.signal.aborted) return;
      showPoster();
      status.textContent = "Could not load this point cloud.";
      retryButton.hidden = false;
    } finally {
      if (pending === controller) {
        pending = null;
        stage.removeAttribute("aria-busy");
      }
    }
  }

  function resetView() {
    if (cloud) reset();
  }

  function attach(next) {
    if (card === next) return;
    if (card) {
      pending?.abort();
      pending = null;
      pointers.clear();
      showPoster();
      resetButton.removeEventListener("click", resetView);
      retryButton.removeEventListener("click", loadCurrent);
    }
    card = next;
    overlay = drawOverlay?.(card);
    stage = card.querySelector(".map-stage");
    poster = card.querySelector(".map-poster");
    resetButton = card.querySelector(".map-reset");
    retryButton = card.querySelector(".map-retry");
    status = card.querySelector(".map-status");
    stage.prepend(canvas);
    canvas.setAttribute(
      "aria-label",
      card.dataset.viewLabel || "Interactive point cloud of " + card.querySelector("h3").textContent,
    );
    resetButton.addEventListener("click", resetView);
    retryButton.addEventListener("click", loadCurrent);
    if (!compact.matches && !navigator.connection?.saveData) loadCurrent();
  }

  const pointers = new Map();
  function rotate(dx, dy) {
    if (cloud.camera.inspection) {
      orbit.yaw = clamp(orbit.yaw - dx * .003, -.28, .28);
      orbit.pitch = clamp(orbit.pitch + dy * .003, -.16, .16);
    } else {
      orbit.yaw -= dx * .006;
      orbit.pitch = clamp(orbit.pitch + dy * .006, -1.55, 1.55);
    }
    refresh();
  }
  function pan(dx, dy, v = camera()) {
    const units = (2 * v.distance) / (v.focal * canvas.clientHeight);
    for (let i = 0; i < 3; i++)
      orbit.pan[i] += units * (-dx * v.right[i] + dy * v.up[i]);
    refresh();
  }
  // Keep the point on the orbit plane below the cursor stationary while zooming.
  function zoom(factor, x = 0, y = 0) {
    const old = orbit.zoom;
    const next = clamp(old * factor, 0.016, 7);
    if (next === old) return;
    if (x || y) pan(x * (next / old - 1), y * (next / old - 1));
    orbit.zoom = next;
    refresh();
  }
  function pair() {
    const [a, b] = [...pointers.values()];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      length: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (!cloud || pointers.size >= 2 || ![0, 1, 2].includes(e.button)) return;
    canvas.focus({ preventScroll: true });
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    const previous = pointers.get(e.pointerId);
    if (!previous || !cloud) return;
    const oldPair = pointers.size === 2 ? pair() : null;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (oldPair) {
      const next = pair(),
        rect = canvas.getBoundingClientRect();
      if (oldPair.length && next.length)
        zoom(
          oldPair.length / next.length,
          oldPair.x - rect.left - rect.width / 2,
          oldPair.y - rect.top - rect.height / 2,
        );
      pan(next.x - oldPair.x, next.y - oldPair.y);
    } else if (e.shiftKey || e.buttons & 6)
      pan(e.clientX - previous.x, e.clientY - previous.y);
    else rotate(e.clientX - previous.x, e.clientY - previous.y);
  });
  for (const type of ["lostpointercapture", "pointerup", "pointercancel"])
    canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!cloud || (!expanded && document.activeElement !== canvas && !e.ctrlKey)) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const delta =
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1);
      zoom(
        Math.exp(clamp(delta, -450, 450) * 0.0018),
        e.clientX - rect.left - rect.width / 2,
        e.clientY - rect.top - rect.height / 2,
      );
    },
    { passive: false },
  );
  canvas.addEventListener("keydown", (e) => {
    if (!cloud) return;
    if (e.key === "Escape") {
      if (expanded) return;
      const panel = card.closest('[role="tabpanel"]');
      document.getElementById(panel.getAttribute("aria-labelledby")).focus({ preventScroll: true });
      return;
    }
    const movements = {
      ArrowLeft: [-15, 0],
      ArrowRight: [15, 0],
      ArrowUp: [0, -15],
      ArrowDown: [0, 15],
    };
    if (e.key in movements) (e.shiftKey ? pan : rotate)(...movements[e.key]);
    else if (e.key === "+" || e.key === "=") zoom(0.82);
    else if (e.key === "-") zoom(1 / 0.82);
    else if (e.key === "Home") reset();
    else return;
    e.preventDefault();
  });
  function onContextLost(event) {
    event.preventDefault();
    graphicsLost = true;
    showPoster();
    status.textContent = "Restoring 3D view…";
  }
  function onContextRestored() {
    graphicsLost = false;
    renderer = null;
    loadCurrent();
  }
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  new ResizeObserver(refresh).observe(canvas);
  compact.addEventListener("change", () => {
    if (!compact.matches && !navigator.connection?.saveData) loadCurrent();
  });
  return { attach, setExpanded, setDisplay };
}

function landmarkPositions(card) {
  const stage = card.querySelector(".map-stage");
  const spots = [...card.querySelectorAll(".wild-pin")].map((pin) => ({
    pin, world: pin.dataset.world.split(" ").map(Number),
  }));
  return (view) => {
    card.toggleAttribute("data-live", !!view);
    if (!view) {
      for (const { pin } of spots) {
        pin.style.removeProperty("left");
        pin.style.removeProperty("top");
        pin.hidden = false;
      }
      return;
    }
    const w = stage.clientWidth, h = stage.clientHeight;
    function project(point) {
      const x = point[0] - view.center[0], y = point[1] - view.center[1], z = point[2] - view.center[2];
      const dot = (axis) => x * axis[0] + y * axis[1] + z * axis[2];
      const depth = view.distance - dot(view.back);
      if (depth <= view.near || depth >= view.far) return null;
      const k = h * view.focal / (2 * depth);
      return [w / 2 + k * dot(view.right), h / 2 - k * dot(view.up)];
    }
    for (const { pin, world } of spots) {
      const uv = project(world);
      pin.hidden = !uv;
      if (uv) {
        pin.style.left = uv[0] + "px";
        pin.style.top = uv[1] + "px";
      }
    }
  };
}

export function mapGallery(section) {
  const cards = section.id === "in-the-wild" ? ".wild-cloud" : ".sequence-column";
  const panels = section.querySelectorAll('[role="tabpanel"]');
  const viewers = Array.from(panels[0].querySelectorAll(cards), card =>
    createViewer(card.classList.contains("wild-map") ? landmarkPositions : undefined),
  );
  for (const panel of panels) {
    panel.querySelectorAll(cards).forEach((card, index) => enableExpansion(card, viewers[index]));
  }
  return panel => {
    closeExplorer(section);
    panel.querySelectorAll(cards).forEach((card, index) => viewers[index].attach(card));
  };
}
