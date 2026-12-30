// Pure geometry helpers: rays through the block grid, the giant's cube and dome coordinates.

/** Walks the block grid along a ray. Yields { x, y, z, t, axis } with t in blocks. */
export function* gridRay(o, d, reach) {
  const p = { x: Math.floor(o.x), y: Math.floor(o.y), z: Math.floor(o.z) }, next = {}, step = {}, delta = {};
  for (const a of ["x", "y", "z"]) {
    step[a] = Math.sign(d[a]);
    delta[a] = d[a] ? Math.abs(1 / d[a]) : Infinity;
    next[a] = d[a] ? ((d[a] > 0 ? p[a] + 1 - o[a] : o[a] - p[a]) * delta[a]) : Infinity;
  }
  let t = 0, axis = "y";
  while (t <= reach) {
    yield { ...p, t, axis };
    axis = next.x <= next.y && next.x <= next.z ? "x" : next.y <= next.z ? "y" : "z";
    t = next[axis]; p[axis] += step[axis]; next[axis] += delta[axis];
  }
}

const NORMALS = { Up: ["y", 1], Down: ["y", -1], North: ["z", -1], South: ["z", 1], East: ["x", 1], West: ["x", -1] };

/** The n x n x n cube a giant digs: it goes inwards from the face that was hit and never digs below their feet by accident. */
export function giantCube(hit, face, n, feetY) {
  const [axis, sign] = NORMALS[face] ?? NORMALS.Up, half = Math.floor((n - 1) / 2);
  const min = { x: hit.x - half, y: hit.y - half, z: hit.z - half };
  min[axis] = sign > 0 ? hit[axis] - n + 1 : hit[axis];
  if (axis !== "y" && hit.y >= feetY) min.y = Math.max(min.y, feetY);
  return { min, max: { x: min.x + n - 1, y: min.y + n - 1, z: min.z + n - 1 } };
}

// ------------------------------------------------------------------ dome interiors
export const AREA = 16;
export const POCKET_Y = 64;
const SPACING = 256, ROW = 64;
/** Lowest corner of the area stored for a dome. */
export const cellOrigin = (slot) => ({ x: (slot % ROW) * SPACING, y: POCKET_Y, z: Math.floor(slot / ROW) * SPACING });
export const slotAt = (pos) => Math.round(pos.x / SPACING) + ROW * Math.round(pos.z / SPACING);

/** Interior position -> position in the miniature, relative to the bottom centre of the dome block. */
export const toMini = (origin, pos, mini) => ({
  x: (pos.x - origin.x - AREA / 2) * mini, y: 1 / 16 + (pos.y - origin.y) * mini, z: (pos.z - origin.z - AREA / 2) * mini,
});

/** The 16x16x16 area behind a Miniaturizer whose front looks towards `front` ({x, z}). */
export function areaBehind(bench, front, depth) {
  const back = { x: -front.x, z: -front.z };
  const side = (v, dir) => (dir > 0 ? v + 1 : dir < 0 ? v - AREA : v - AREA / 2);
  return { x: side(bench.x, back.x), y: bench.y - depth, z: side(bench.z, back.z) };
}

/** Corner, edge and quarter points of a box, used to draw outlines. */
export function outlinePoints(min, size, parts = 4) {
  const out = [], n = parts;
  for (let i = 0; i <= n; i++) for (const a of [0, n]) for (const b of [0, n]) {
    const f = (v) => (v / n) * size;
    out.push([f(i), f(a), f(b)]);
    if (i > 0 && i < n) out.push([f(a), f(i), f(b)], [f(a), f(b), f(i)]);
  }
  return out.map(([x, y, z]) => ({ x: min.x + x, y: min.y + y, z: min.z + z }));
}
