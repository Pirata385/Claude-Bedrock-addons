// A block split into mini blocks: a 4x4x4 tree, three levels deep (1/4, 1/16 and 1/64 of a block).
// Positions are in units of 1/64 of a block. Masks are pairs of 32-bit halves, [low, high].

export const UNITS = 64;
export const VOLUME = UNITS ** 3;
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
const VALUE = new Map([...ALPHABET].map((c, i) => [c, i]));
const MAX_TEXT = 840; // a block entity holds a little under 1000 bytes

export const cellIndex = (x, y, z) => x + 4 * z + 16 * y;
export const cellPos = (i) => ({ x: i & 3, y: i >> 4, z: (i >> 2) & 3 });
export const has = (m, i) => (i < 32 ? (m[0] >>> i) & 1 : (m[1] >>> (i - 32)) & 1) === 1;
export const setBit = (m, i, on) => {
  const h = i < 32 ? 0 : 1, b = (1 << (i & 31)) >>> 0;
  m[h] = (on ? m[h] | b : m[h] & ~b) >>> 0;
};
export const popcount = (n) => {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
export const countBits = (m) => popcount(m[0]) + popcount(m[1]);

const fullNode = () => ({ mask: [0xffffffff, 0xffffffff], subs: new Map() });
/** A block that has not been carved yet. `open` marks partial cells that players can already walk into. */
export const newBlock = () => ({ ...fullNode(), open: [0, 0] });
export const isEmpty = (node) => node.mask[0] === 0 && node.mask[1] === 0 && node.subs.size === 0;

/** Volume left in a node whose cells are `cell` units wide. */
export function volume(node, cell = 16) {
  let v = countBits(node.mask) * cell ** 3;
  for (const s of node.subs.values()) v += volume(s, cell / 4);
  return v;
}

function carveNode(node, x, y, z, size, cell) {
  let removed = 0;
  const from = (v) => Math.max(0, Math.floor(v / cell)), to = (v) => Math.min(3, Math.floor((v + size - 1) / cell));
  for (let cy = from(y); cy <= to(y); cy++) for (let cz = from(z); cz <= to(z); cz++) for (let cx = from(x); cx <= to(x); cx++) {
    const i = cellIndex(cx, cy, cz), full = has(node.mask, i), sub = node.subs.get(i);
    if (!full && !sub) continue;
    if (size >= cell || cell === 1) {
      removed += full ? cell ** 3 : volume(sub, cell / 4);
      setBit(node.mask, i, false); node.subs.delete(i);
      continue;
    }
    const child = sub ?? fullNode();
    removed += carveNode(child, x - cx * cell, y - cy * cell, z - cz * cell, size, cell / 4);
    setBit(node.mask, i, false);
    if (isEmpty(child)) node.subs.delete(i); else node.subs.set(i, child);
  }
  return removed;
}

/** Removes the cube of `size` units that contains the unit x, y, z. Returns the volume that was really there. */
export function carve(block, x, y, z, size) {
  const at = (v) => Math.floor(v / size) * size;
  const removed = carveNode(block, at(x), at(y), at(z), size, 16);
  // A partial cell opens once a 1 wide, 2 tall tunnel of this size has crossed it.
  const needed = size >= 16 ? 1 : Math.min(4096, 2 * size * size * 16);
  for (const [i, s] of block.subs) if (4096 - volume(s, 4) >= needed) setBit(block.open, i, true);
  return removed;
}

/** Cells without collision: gone, or open. */
export function passable(block) {
  const solid = [block.mask[0], block.mask[1]];
  for (const i of block.subs.keys()) if (!has(block.open, i)) setBit(solid, i, true);
  return [~solid[0] >>> 0, ~solid[1] >>> 0];
}

const AXES = ["x", "y", "z"];
function boxRay(o, d, min, size) {
  let near = -Infinity, far = Infinity, axis = "y";
  for (const a of AXES) {
    if (Math.abs(d[a]) < 1e-12) { if (o[a] < min[a] || o[a] > min[a] + size) return undefined; continue; }
    let t0 = (min[a] - o[a]) / d[a], t1 = (min[a] + size - o[a]) / d[a];
    if (t0 > t1) [t0, t1] = [t1, t0];
    if (t0 > near) { near = t0; axis = a; }
    if (t1 < far) far = t1;
  }
  return far >= Math.max(near, 0) ? { t: Math.max(near, 0), axis } : undefined;
}

/** @returns {any} */
function rayNode(node, o, d, base, cell) {
  const found = [];
  for (let i = 0; i < 64; i++) {
    const sub = node.subs.get(i);
    if (!sub && !has(node.mask, i)) continue;
    const c = cellPos(i), min = { x: base.x + c.x * cell, y: base.y + c.y * cell, z: base.z + c.z * cell };
    const hit = boxRay(o, d, min, cell);
    if (hit) found.push({ ...hit, sub, min });
  }
  found.sort((a, b) => a.t - b.t);
  let best;
  for (const f of found) {
    if (best && f.t >= best.t) break;
    const hit = f.sub ? rayNode(f.sub, o, d, f.min, cell / 4) : f;
    if (hit && (!best || hit.t < best.t)) best = hit;
  }
  return best;
}

/** First mini block hit by a ray, in units. Returns its unit position just past the surface.
 * @returns {{x: number, y: number, z: number, t: number} | undefined} */
export function raycast(block, origin, dir) {
  const hit = rayNode(block, origin, dir, { x: 0, y: 0, z: 0 }, 16);
  if (!hit) return undefined;
  /** @type {any} */ const p = {};
  for (const a of AXES) {
    let v = origin[a] + dir[a] * hit.t;
    if (a === hit.axis) v += Math.sign(dir[a]) * 1e-4;
    p[a] = Math.min(63, Math.max(0, Math.floor(v)));
  }
  return { ...p, t: hit.t };
}

const maskText = (m) => {
  let s = "";
  for (let i = 0; i < 11; i++) {
    const bit = i * 6, lo = bit < 32 ? m[0] >>> bit : 0, hi = bit >= 32 ? m[1] >>> (bit - 32) : bit > 26 ? m[1] << (32 - bit) : 0;
    s += ALPHABET[(lo | hi) & 63];
  }
  return s;
};
const textMask = (s, at) => {
  const m = [0, 0];
  for (let i = 0; i < 11; i++) {
    const v = VALUE.get(s[at + i]), bit = i * 6;
    if (bit < 32) m[0] |= v << bit;
    if (bit >= 32) m[1] |= v << (bit - 32); else if (bit > 26) m[1] |= v >>> (32 - bit);
  }
  return [m[0] >>> 0, m[1] >>> 0];
};

/** Drops the most worn mini blocks until the data fits in one block entity. Returns the volume dropped. */
export function simplify(block, limit = MAX_TEXT) {
  const length = () => 22 + [...block.subs.values()].reduce((n, s) => n + 13 + 12 * s.subs.size, 0);
  let lost = 0;
  while (length() > limit) {
    let worst;
    for (const [i, s] of block.subs) for (const [j, t] of s.subs) {
      const v = volume(t, 1);
      if (!worst || v < worst.v) worst = { v, drop: () => { s.subs.delete(j); if (isEmpty(s)) block.subs.delete(i); } };
    }
    if (!worst) for (const [i, s] of block.subs) {
      const v = volume(s, 4);
      if (!worst || v < worst.v) worst = { v, drop: () => block.subs.delete(i) };
    }
    worst.drop(); lost += worst.v;
  }
  return lost;
}

export function encode(block) {
  let s = maskText(block.mask) + maskText(block.open);
  for (const [i, a] of block.subs) {
    s += ALPHABET[i] + maskText(a.mask) + ALPHABET[Math.min(63, a.subs.size)];
    let n = 0;
    for (const [j, b] of a.subs) if (n++ < 63) s += ALPHABET[j] + maskText(b.mask);
  }
  return s;
}

export function decode(text) {
  const block = { mask: textMask(text, 0), open: textMask(text, 11), subs: new Map() };
  let at = 22;
  while (at < text.length) {
    const cell = VALUE.get(text[at]), node = { mask: textMask(text, at + 1), subs: new Map() }, n = VALUE.get(text[at + 12]);
    at += 13;
    for (let k = 0; k < n; k++, at += 12) node.subs.set(VALUE.get(text[at]), { mask: textMask(text, at + 1), subs: new Map() });
    block.subs.set(cell, node);
  }
  return block;
}

/** Everything that needs a display entity: { path, level, mask, x, y, z } with x/z at the centre and y at the bottom, in blocks. */
export function displayNodes(block) {
  const out = [];
  const visit = (node, path, level, x, y, z, size) => {
    if (node.mask[0] || node.mask[1]) out.push({ path, level, mask: node.mask, x: x + size / 2, y, z: z + size / 2 });
    for (const [i, s] of node.subs) { const c = cellPos(i), q = size / 4; visit(s, `${path}.${i}`, level + 1, x + c.x * q, y + c.y * q, z + c.z * q, q); }
  };
  visit(block, "r", 0, 0, 0, 0, 1);
  return out;
}

/** Index of the shape that removes every passable cell and as few others as possible. `shapes` is a flat [low, high, ...] list. */
export function pickShape(shapes, removed) {
  let best = 0, least = Infinity;
  for (let i = 0; i < shapes.length; i += 2) {
    const a = shapes[i], b = shapes[i + 1];
    if ((removed[0] & ~a) !== 0 || (removed[1] & ~b) !== 0) continue;
    const n = popcount(a) + popcount(b);
    if (n < least) { least = n; best = i / 2; }
  }
  return best;
}
