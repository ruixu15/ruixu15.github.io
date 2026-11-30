export const radians = Math.PI / 180;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export async function readPointCloud(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Point cloud unavailable");
  const packet = await response.blob();
  const magic = new Uint8Array(await packet.slice(0, 2).arrayBuffer());
  // Hosts can serve .gz files as archives or transparently decode them over HTTP.
  const buffer = magic[0] === 31 && magic[1] === 139
    ? await new Response(packet.stream().pipeThrough(new DecompressionStream("gzip"), { signal })).arrayBuffer()
    : await packet.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder();
  if (bytes.length < 8 || text.decode(bytes.subarray(0, 4)) !== "VGPC")
    throw new Error("Invalid point cloud");
  const headerEnd =
    8 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  const { count, origin, step, view, visibilityGroups } = JSON.parse(
    text.decode(bytes.subarray(8, headerEnd)),
  );
  const pointBytes = count * (visibilityGroups ? 11 : 9);
  const cameraCount = view.cameraTrail?.count ?? 0;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    (visibilityGroups !== undefined && visibilityGroups !== 9) ||
    !Number.isSafeInteger(cameraCount) || cameraCount < 0 ||
    bytes.length - headerEnd !== pointBytes + 33 * cameraCount
  )
    throw new Error("Incomplete point cloud");

  // Restore the Morton-ordered display coordinates from the six delta byte planes.
  // RGB occupies the next three planes. Inspection packets can also carry visibility masks.
  const planes = bytes.subarray(headerEnd);
  const vertices = new Uint8Array(count * 9);
  const positions = new Uint16Array(vertices.buffer, 0, count * 3);
  const colors = vertices.subarray(count * 6);
  for (let axis = 0; axis < 3; axis++) {
    const low = 2 * axis * count;
    const high = low + count;
    const color = (6 + axis) * count;
    let coordinate = 0;
    for (let i = 0; i < count; i++) {
      coordinate =
        (coordinate + planes[low + i] + 256 * planes[high + i]) & 65535;
      positions[3 * i + axis] = coordinate;
      colors[3 * i + axis] = planes[color + i];
    }
  }
  let visibility;
  if (visibilityGroups) {
    visibility = new Uint16Array(count);
    for (let i = 0; i < count; i++)
      visibility[i] = planes[9 * count + i] | (planes[10 * count + i] << 8);
  }
  let trail;
  if (cameraCount) {
    // Each pose contributes five xyz vertices and one chronological RGB color.
    // Copy the short coordinates because the variable-length JSON can end on an odd byte.
    const colorStart = pointBytes + 30 * cameraCount;
    trail = {
      ...view.cameraTrail,
      vertices: new Uint16Array(planes.slice(pointBytes, colorStart).buffer),
      colors: planes.slice(colorStart),
    };
  }
  return { count, vertices, origin, step, camera: view, visibility, trail };
}

export function linkProgram(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(log || "Point rendering unavailable");
  }
  return program;
}
