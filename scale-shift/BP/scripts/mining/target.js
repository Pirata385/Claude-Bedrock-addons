import { NS, SIZES, getBlock, isOpen } from "../core.js";
import { giantCube, gridRay } from "../lib/space.js";
import { raycast } from "../lib/voxel.js";
import { CARVED, canCarve, read } from "../carve/carve.js";
import { eyeOf } from "../scaling/player.js";

/** Side of the mini block each tiny size breaks, in units of 1/64 of a block. */
const UNIT = [1, 1, 2, 4, 8, 16, 32];

export function tinyTarget(player, tier) {
  const s = SIZES[tier], size = UNIT[tier], eye = eyeOf(player), dir = player.getViewDirection(), { dimension } = player;
  for (const step of gridRay(eye, dir, 6 * s)) {
    const block = getBlock(dimension, step);
    if (!block) return undefined;
    /** @type {{x: number, y: number, z: number}} */ let unit;
    let type;
    if (block.typeId === CARVED) {
      const info = read(block);
      if (!info) return { block, broken: true };
      const o = { x: (eye.x - block.x) * 64, y: (eye.y - block.y) * 64, z: (eye.z - block.z) * 64 }, hit = raycast(info.data, o, dir);
      if (!hit || hit.t / 64 > 6 * s) continue;
      unit = hit; type = info.type;
    } else if (isOpen(block)) continue;
    else if (!canCarve(block.typeId)) return { block, native: true };
    else {
      const at = (a) => { let v = (eye[a] + dir[a] * step.t - block[a]) * 64; if (a === step.axis) v += Math.sign(dir[a]) * 1e-3; return Math.min(63, Math.max(0, Math.floor(v))); };
      unit = { x: at("x"), y: at("y"), z: at("z") }; type = block.typeId;
    }
    const snap = (v) => Math.floor(v / size) * size, corner = { x: snap(unit.x), y: snap(unit.y), z: snap(unit.z) };
    return { block, type, unit: corner, size, min: { x: block.x + corner.x / 64, y: block.y + corner.y / 64, z: block.z + corner.z / 64 }, side: size / 64, key: `${block.x},${block.y},${block.z}:${corner.x},${corner.y},${corner.z}` };
  }
  return undefined;
}

export function giantTarget(player, tier) {
  const s = SIZES[tier], hit = player.dimension.getBlockFromRay(eyeOf(player), player.getViewDirection(), { maxDistance: Math.min(96, 6 * s), includePassableBlocks: false, includeLiquidBlocks: false });
  if (!hit) return undefined;
  const n = player.isSneaking ? 1 : s, box = giantCube(hit.block.location, hit.face, n, Math.floor(player.location.y + 0.001));
  return { block: hit.block, type: hit.block.typeId, box, n, min: box.min, side: n, key: `${box.min.x},${box.min.y},${box.min.z}:${n}` };
}
export const OWN_ITEM = new RegExp(`^${NS}:`);
