// Mini blocks in the world: stores their data, picks a collision shape and keeps their display entities in sync.
import { BlockPermutation, world } from "@minecraft/server";
import { CARVE } from "../generated/blocks.js";
import { SHAPES } from "../generated/shapes.js";
import { NS, add, centre, key } from "../core.js";
import * as V from "../lib/voxel.js";

export const CARVED = `${NS}:carved`;
const TEXTURE = new Map(CARVE.map((n, i) => [`minecraft:${n}`, i]));
export const canCarve = (typeId) => TEXTURE.has(typeId);
export const textureOf = (typeId) => TEXTURE.get(typeId) ?? TEXTURE.get("minecraft:stone");

const store = (block) => block.getComponent("minecraft:dynamic_properties");
/** { type, data } of a carved block, or undefined if its data is missing. */
export function read(block) {
  const s = store(block), type = s?.get("t"), text = s?.get("d");
  return typeof type === "string" && typeof text === "string" ? { type, data: V.decode(text) } : undefined;
}

const displays = (dimension, pos) => dimension.getEntities({ type: `${NS}:voxels`, location: centre(pos), maxDistance: 1.2 }).filter((e) => e.getDynamicProperty(`${NS}:block`) === key(pos));
export const clearDisplays = (dimension, pos) => { for (const e of displays(dimension, pos)) e.remove(); };

function sync(dimension, pos, type, data) {
  const old = new Map(displays(dimension, pos).map((e) => [e.getDynamicProperty(`${NS}:path`), e])), texture = textureOf(type);
  for (const n of V.displayNodes(data)) {
    let e = old.get(n.path); old.delete(n.path);
    if (!e) {
      e = dimension.spawnEntity(`${NS}:voxels`, add(pos, n));
      e.setDynamicProperties({ [`${NS}:block`]: key(pos), [`${NS}:path`]: n.path });
      e.setProperty(`${NS}:tex`, texture); e.setProperty(`${NS}:level`, n.level);
    }
    [n.mask[0] & 0xffff, n.mask[0] >>> 16, n.mask[1] & 0xffff, n.mask[1] >>> 16].forEach((v, i) => { if (e.getProperty(`${NS}:m${i}`) !== v) e.setProperty(`${NS}:m${i}`, v); });
  }
  for (const e of old.values()) e.remove();
}

function shapePermutation(data) {
  const i = V.pickShape(SHAPES, V.passable(data));
  return BlockPermutation.resolve(CARVED, { [`${NS}:a`]: i & 15, [`${NS}:b`]: (i >> 4) & 15, [`${NS}:c`]: i >> 8 });
}

/** Removes the mini block that contains `unit` (0-63 on each axis). Returns the volume removed. */
export function carveBlock(block, unit, size) {
  const fresh = block.typeId !== CARVED, info = fresh ? { type: block.typeId, data: V.newBlock() } : read(block);
  if (!info) { block.setType("minecraft:air"); return 0; }
  const { dimension, location } = block, removed = V.carve(info.data, unit.x, unit.y, unit.z, size);
  V.simplify(info.data);
  if (V.isEmpty(info.data)) { remove(block); return removed; }
  block.setPermutation(shapePermutation(info.data));
  const s = store(dimension.getBlock(location));
  s.set("t", info.type); s.set("d", V.encode(info.data));
  sync(dimension, location, info.type, info.data);
  return removed;
}
/** Volume and type still left in a carved block. */
export const remains = (block) => { const i = read(block); return i && { type: i.type, volume: V.volume(i.data) }; };
export function remove(block) {
  const { dimension, location } = block;
  block.setType("minecraft:air"); clearDisplays(dimension, location);
}
/** Rebuilds the display of a carved block, for example after it was moved with a structure. */
export function redraw(block) { const i = read(block); if (i) sync(block.dimension, block.location, i.type, i.data); }

export const carvedComponent = { onBreak: ({ block, dimension }) => clearDisplays(dimension, block.location) };

/** Mini blocks add up: a full block of volume is worth one block drop. Returns { stacks, share } */
export function collect(player, type, volume, tool) {
  const name = `${NS}:crumbs`, all = JSON.parse(player.getDynamicProperty(name) ?? "{}"), total = (all[type] ?? 0) + volume, whole = Math.floor(total / V.VOLUME), stacks = [];
  for (let i = 0; i < whole; i++) stacks.push(...(world.getLootTableManager().generateLootFromBlockPermutation(BlockPermutation.resolve(type), tool) ?? []));
  all[type] = total - whole * V.VOLUME;
  if (!all[type]) delete all[type];
  player.setDynamicProperty(name, JSON.stringify(all));
  return { stacks, share: (total % V.VOLUME) / V.VOLUME };
}
