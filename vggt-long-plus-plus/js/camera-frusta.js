const edges = [0,1, 0,2, 0,3, 0,4, 1,2, 2,3, 3,4, 4,1];
const verticesPerCamera = 5;

function webGL(gl, position, color) {
  const vertices = gl.createBuffer();
  const indices = gl.createBuffer();
  // One reusable 16-bit index buffer also supports maps with more than 65,535 vertices.
  const batch = 8192;
  const elements = new Uint16Array(batch * edges.length);
  for (let i = 0; i < batch; i++)
    for (let j = 0; j < edges.length; j++)
      elements[i * edges.length + j] = verticesPerCamera * i + edges[j];
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, elements, gl.STATIC_DRAW);

  let colorOffset = 0;
  return {
    set(trail) {
      const vertexColors = new Uint8Array(trail.count * verticesPerCamera * 3);
      for (let i = 0, j = 0; i < trail.count; i++) {
        for (let v = 0; v < verticesPerCamera; v++) {
          vertexColors[j++] = trail.colors[3 * i];
          vertexColors[j++] = trail.colors[3 * i + 1];
          vertexColors[j++] = trail.colors[3 * i + 2];
        }
      }
      colorOffset = trail.vertices.byteLength;
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      gl.bufferData(gl.ARRAY_BUFFER, colorOffset + vertexColors.length, gl.STATIC_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, trail.vertices);
      gl.bufferSubData(gl.ARRAY_BUFFER, colorOffset, vertexColors);
    },
    draw(trail) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      for (let i = 0; i < trail.count; i += batch) {
        gl.vertexAttribPointer(position, 3, gl.UNSIGNED_SHORT, false, 0, 30 * i);
        gl.vertexAttribPointer(color, 3, gl.UNSIGNED_BYTE, true, 0, colorOffset + 15 * i);
        gl.drawElements(gl.LINES, edges.length * Math.min(batch, trail.count - i), gl.UNSIGNED_SHORT, 0);
      }
    },
  };
}

function software(trail) {
  const { vertices, colors, origin, step, count } = trail;
  const projected = new Float32Array(vertices.length);
  return (view, image, depths) => {
    const { width, height, data } = image;
    const { center, right, up, back, distance, near, far } = view;
    const focal = height * view.focal / 2;
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i] * step[0] + origin[0] - center[0];
      const y = vertices[i + 1] * step[1] + origin[1] - center[1];
      const z = vertices[i + 2] * step[2] + origin[2] - center[2];
      const depth = distance - (x * back[0] + y * back[1] + z * back[2]);
      const inv = depth > near && depth < far ? 1 / depth : 0;
      projected[i] = width / 2 + focal * inv * (x * right[0] + y * right[1] + z * right[2]);
      projected[i + 1] = height / 2 - focal * inv * (x * up[0] + y * up[1] + z * up[2]);
      projected[i + 2] = inv;
    }
    function pixel(x, y, depth, rgb, coverage) {
      if (x < 0 || x >= width || y < 0 || y >= height || coverage <= 0) return;
      const index = y * width + x;
      if (depth > depths[index]) return;
      if (coverage > .5) depths[index] = depth;
      const p = 4 * index;
      for (let k = 0; k < 3; k++)
        data[p + k] += (colors[rgb + k] - data[p + k]) * coverage;
    }
    // Sample along the major axis, with subpixel coverage on the minor axis.
    for (let i = 0; i < count; i++) {
      const first = i * verticesPerCamera * 3, rgb = i * 3;
      for (let e = 0; e < edges.length; e += 2) {
        let a = first + 3 * edges[e], b = first + 3 * edges[e + 1];
        if (!projected[a + 2] || !projected[b + 2]) continue;
        const steep = Math.abs(projected[b + 1] - projected[a + 1]) > Math.abs(projected[b] - projected[a]);
        const main = steep ? 1 : 0, minor = 1 - main;
        if (projected[b + main] < projected[a + main]) [a, b] = [b, a];
        const lo = projected[a + main], hi = projected[b + main], span = hi - lo;
        if (span < 1e-5) continue;
        const begin = Math.max(0, Math.floor(lo)), end = Math.min(steep ? height : width, Math.ceil(hi));
        for (let q = begin; q < end; q++) {
          const cover = Math.min(hi, q + 1) - Math.max(lo, q);
          const t = Math.max(0, Math.min(1, (q + .5 - lo) / span));
          const side = projected[a + minor] + t * (projected[b + minor] - projected[a + minor]) - .5;
          const base = Math.floor(side), fraction = side - base;
          const depth = 1 / (projected[a + 2] + t * (projected[b + 2] - projected[a + 2]));
          pixel(steep ? base : q, steep ? q : base, depth, rgb, cover * (1 - fraction));
          pixel(steep ? base + 1 : q, steep ? q : base + 1, depth, rgb, cover * fraction);
        }
      }
    }
  };
}

export const cameraFrusta = { webGL, software };
