import test from "node:test";
import assert from "node:assert/strict";
import * as V from "../../BP/scripts/lib/voxel.js";
import * as S from "../../BP/scripts/lib/space.js";
import { buildClusters } from "../../BP/scripts/lib/cluster.js";
import { SHAPES } from "../../BP/scripts/generated/shapes.js";

test("carving removes exactly the cube of the player's size", () => {
  for (const size of [32, 16, 8, 4, 2, 1]) {
    const b = V.newBlock();
    assert.equal(V.carve(b, 33, 5, 62, size), size ** 3);
    assert.equal(V.volume(b), V.VOLUME - size ** 3);
    assert.equal(V.carve(b, 33, 5, 62, size), 0, "the same spot is already empty");
  }
});
test("a block disappears after carving every mini block", () => {
  for (const size of [32, 16, 8, 4]) {
    const b = V.newBlock(); let total = 0;
    for (let y = 0; y < 64; y += size) for (let z = 0; z < 64; z += size) for (let x = 0; x < 64; x += size) total += V.carve(b, x, y, z, size);
    assert.equal(total, V.VOLUME); assert.ok(V.isEmpty(b));
  }
});
test("mixed sizes keep the volume consistent", () => {
  const b = V.newBlock(); let removed = 0, seed = 1; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 400; i++) { removed += V.carve(b, r(64), r(64), r(64), [1, 2, 4, 8, 16, 32][r(5)]); assert.equal(V.volume(b), V.VOLUME - removed); }
});
test("encode and decode are inverse and fit in a block entity", () => {
  const b = V.newBlock(); let seed = 9; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 300; i++) V.carve(b, r(64), r(64), r(64), [1, 2, 4, 8][r(4)]);
  const before = V.volume(b), lost = V.simplify(b), text = V.encode(b);
  assert.ok(text.length <= 840, `${text.length}`); assert.equal(V.volume(b), before - lost);
  const c = V.decode(text);
  assert.equal(V.volume(c), V.volume(b)); assert.deepEqual(c.open, b.open); assert.equal(V.encode(c), text);
});
test("rays stop at the first remaining mini block", () => {
  const b = V.newBlock();
  assert.deepEqual(V.raycast(b, { x: 32.5, y: 10.5, z: -20 }, { x: 0, y: 0, z: 1 }), { x: 32, y: 10, z: 0, t: 20 });
  V.carve(b, 32, 10, 0, 4); let h = V.raycast(b, { x: 32.5, y: 10.5, z: -20 }, { x: 0, y: 0, z: 1 }); assert.equal(h.z, 4);
  V.carve(b, 32, 10, 4, 1); h = V.raycast(b, { x: 32.5, y: 10.5, z: -20 }, { x: 0, y: 0, z: 1 }); assert.equal(h.z, 5);
  h = V.raycast(b, { x: 32.5, y: 80, z: 40.5 }, { x: 0, y: -1, z: 0 }); assert.equal(h.y, 63);
});
test("a 1x2 tunnel opens the cells it crosses, for every tiny size", () => {
  for (const size of [8, 4, 2, 1]) {
    const b = V.newBlock();
    for (let z = 0; z < 16; z += size) { V.carve(b, 0, 0, z, size); V.carve(b, 0, size, z, size); }
    assert.ok(V.has(V.passable(b), 0), `size ${size}`); assert.ok(!V.has(V.passable(b), 1));
  }
});
test("collision never blocks an opening", () => {
  let seed = 5; const r = (n) => (seed = (seed * 48271) % 2147483647) % n; let extra = 0;
  for (let k = 0; k < 300; k++) {
    const b = V.newBlock(); for (let i = 0; i < 1 + r(12); i++) V.carve(b, r(64), r(64), r(64), 16);
    const gone = V.passable(b), i = V.pickShape(SHAPES, gone);
    assert.equal((gone[0] & ~SHAPES[2 * i]) | (gone[1] & ~SHAPES[2 * i + 1]), 0);
    extra += V.popcount(SHAPES[2 * i]) + V.popcount(SHAPES[2 * i + 1]) - V.countBits(gone);
  }
  assert.equal(V.pickShape(SHAPES, [0, 0]), 0); assert.ok(extra > 0);
});
test("straight tunnels have an exact collision shape", () => {
  const b = V.newBlock(); for (let z = 0; z < 64; z += 16) { V.carve(b, 16, 0, z, 16); V.carve(b, 16, 16, z, 16); }
  const gone = V.passable(b), i = V.pickShape(SHAPES, gone); assert.deepEqual([SHAPES[2 * i], SHAPES[2 * i + 1]], gone);
});
test("display nodes cover every remaining mini block", () => {
  const b = V.newBlock(); V.carve(b, 20, 40, 3, 1);
  const n = V.displayNodes(b); assert.deepEqual(n.map((e) => e.level), [0, 1, 2]);
  assert.equal(n.reduce((s, e) => s + V.countBits(e.mask) * (16 / 4 ** e.level) ** 3, 0), V.volume(b));
});
test("grid rays visit neighbouring blocks in order", () => {
  const seen = [...S.gridRay({ x: 0.5, y: 0.5, z: 0.5 }, { x: 0.8, y: 0, z: 0.6 }, 5)];
  for (let i = 1; i < seen.length; i++) assert.equal(Math.abs(seen[i].x - seen[i - 1].x) + Math.abs(seen[i].y - seen[i - 1].y) + Math.abs(seen[i].z - seen[i - 1].z), 1);
  assert.ok(seen.at(-1).t <= 5);
});
test("giant cubes have n^3 blocks, include the target and respect the floor", () => {
  for (const n of [1, 2, 4, 8, 16]) for (const f of ["Up", "Down", "North", "South", "East", "West"]) {
    const { min, max } = S.giantCube({ x: 10, y: 70, z: -4 }, f, n, 70);
    assert.equal((max.x - min.x + 1) * (max.y - min.y + 1) * (max.z - min.z + 1), n ** 3);
    assert.ok(min.x <= 10 && max.x >= 10 && min.y <= 70 && max.y >= 70 && min.z <= -4 && max.z >= -4);
    if (f !== "Up" && f !== "Down") assert.ok(min.y >= 70);
  }
  assert.equal(S.giantCube({ x: 0, y: 70, z: 0 }, "Up", 16, 71).max.y, 70);
});
test("the captured area is behind the bench and never contains it", () => {
  const bench = { x: 100, y: 64, z: -30 };
  for (const front of [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }]) {
    const a = S.areaBehind(bench, front, 5); const inside = (p) => p.x >= a.x && p.x < a.x + 16 && p.z >= a.z && p.z < a.z + 16;
    assert.ok(!inside(bench)); assert.ok(inside({ x: bench.x - front.x, z: bench.z - front.z })); assert.equal(a.y, 59);
  }
});
test("the miniature fits inside the dome", () => {
  const o = S.cellOrigin(3), m = 0.0508;
  for (const slot of [0, 3, 63, 64, 200]) { const c = S.cellOrigin(slot); for (const [dx, dz] of [[0, 0], [28, -12], [-12, 28]]) assert.equal(S.slotAt({ x: c.x + dx, z: c.z + dz }), slot); }
  const a = S.toMini(o, o, m), b = S.toMini(o, { x: o.x + 16, y: o.y + 16, z: o.z + 16 }, m);
  assert.ok(a.x > -0.46 && b.x < 0.46 && a.y > 0 && b.y < 0.92);
});
test("clusters keep visible blocks and skip buried ones", () => {
  const g = new Int16Array(4096).fill(2); const c = buildClusters(g);
  assert.ok(!c.has(21) && !c.has(22), "buried clusters are skipped"); assert.ok(c.has(63));
  const one = new Int16Array(4096).fill(-1); one[5 + 16 * 6 + 256 * 7] = 9;
  const only = buildClusters(one); assert.equal(only.size, 1);
  const [cl, d] = [...only][0]; assert.equal(cl, V.cellIndex(1, 1, 1)); assert.deepEqual(d.looks, [9]);
  const i = V.cellIndex(1, 3, 2); assert.equal(Math.floor(d.p[Math.floor(i / 5)] / 8 ** (i % 5)) % 8, 1);
  assert.ok(Math.max(...[...c.values()].flatMap((e) => e.p)) <= 32767);
});
