// Moves a 16x16x16 area, with everything in it, between two places. The source is only erased after the copy was checked.
import { BlockVolume, StructureSaveMode, world } from "@minecraft/server";
import { NS, add, isOpen, unbreakable } from "../core.js";
import { AREA } from "../lib/space.js";
import { CARVED, clearDisplays, redraw } from "../carve/carve.js";

/** @typedef {{ dimension: import("@minecraft/server").Dimension, min: {x: number, y: number, z: number} }} Area */
const NAME = `${NS}:transfer`, BACKUP = `${NS}:backup`, OURS = `${NS}_display`;
/** Things that last a moment and may be left behind. */
const FLEETING = ["minecraft:player", "minecraft:xp_orb", "minecraft:arrow", "minecraft:lightning_bolt", "minecraft:falling_block", "minecraft:fishing_hook", "minecraft:snowball", "minecraft:egg", `${NS}:singularity`];
const cornerOf = (min) => ({ x: min.x + AREA - 1, y: min.y + AREA - 1, z: min.z + AREA - 1 });
export function* cells() { for (let y = 0; y < AREA; y++) for (let z = 0; z < AREA; z++) for (let x = 0; x < AREA; x++) yield { x, y, z }; }

/** Entities whose position is inside the area. Players, projectiles and the addon's own displays do not count. */
export function residents({ dimension, min }) {
  const inside = (l) => l.x >= min.x && l.y >= min.y && l.z >= min.z && l.x < min.x + AREA && l.y < min.y + AREA && l.z < min.z + AREA;
  return dimension.getEntities({ location: min, volume: { x: AREA, y: AREA, z: AREA }, excludeTypes: FLEETING, excludeFamilies: [OURS] }).filter((e) => inside(e.location));
}
const bagOf = (block) => block.getComponent("minecraft:inventory")?.container;
const stock = (bag) => { const out = []; for (let i = 0; i < bag.size; i++) { const s = bag.getItem(i); out.push(s ? `${s.typeId}*${s.amount}` : ""); } return out; };

/** Tells whether an area can be used as it is: `problem` is the message to show, if any. */
export function survey({ dimension, min }, forbidden) {
  let solid = 0;
  for (const c of cells()) {
    const b = dimension.getBlock(add(min, c));
    if (!b) return { problem: "unloaded" };
    if (forbidden.has(b.typeId)) return { problem: "contains_dome" };
    if (!b.isAir && !unbreakable(b.typeId)) solid++;
  }
  return { solid };
}
/** True when nothing would be lost by putting blocks there. */
export function vacant({ dimension, min }) {
  for (const c of cells()) { const b = dimension.getBlock(add(min, c)); if (!b || !(isOpen(b) || unbreakable(b.typeId))) return false; }
  return !dimension.getPlayers().some((p) => { const l = p.location; return l.x > min.x - 0.3 && l.y > min.y - 1.8 && l.z > min.z - 0.3 && l.x < min.x + AREA + 0.3 && l.y < min.y + AREA && l.z < min.z + AREA + 0.3; });
}

/** Copies everything in one tick and checks it. Returns what `erase` needs and an `undo`, or throws after undoing the copy.
 * @param {Area} from @param {Area} to */
export function copy(from, to) {
  const structures = world.structureManager, living = residents(from), carved = [];
  structures.delete(NAME); structures.delete(BACKUP);
  const native = new Set(residents(to).map((e) => e.id)), backup = structures.createFromWorld(BACKUP, to.dimension, to.min, cornerOf(to.min), { includeEntities: false, saveMode: StructureSaveMode.Memory });
  const arrivals = () => residents(to).filter((e) => !native.has(e.id));
  const undo = () => {
    for (const e of arrivals()) e.remove();
    for (const c of cells()) { const b = to.dimension.getBlock(add(to.min, c)); if (b.typeId === CARVED) clearDisplays(to.dimension, b.location); bagOf(b)?.clearAll(); }
    structures.place(backup, to.dimension, to.min, { includeEntities: false });
  };
  const s = structures.createFromWorld(NAME, from.dimension, from.min, cornerOf(from.min), { includeEntities: true, saveMode: StructureSaveMode.Memory });
  const expected = [], keep = new Set();
  for (const c of cells()) {
    const source = from.dimension.getBlock(add(from.min, c)), target = to.dimension.getBlock(add(to.min, c));
    if (unbreakable(target.typeId)) { s.setBlockPermutation(c, undefined); expected.push(target.typeId); continue; } // stays where it is
    if (unbreakable(source.typeId)) { keep.add(source.typeId); s.setBlockPermutation(c, undefined); expected.push("minecraft:air"); target.setType("minecraft:air"); continue; }
    expected.push(source.typeId);
    if (source.typeId === CARVED) carved.push(c);
  }
  structures.place(s, to.dimension, to.min, { includeEntities: true });
  structures.delete(NAME);
  for (const e of to.dimension.getEntities({ location: to.min, volume: { x: AREA, y: AREA, z: AREA }, families: [OURS] })) e.remove(); // displays are drawn again below
  const problems = [], cut = []; let i = 0;
  for (const c of cells()) {
    const a = from.dimension.getBlock(add(from.min, c)), b = to.dimension.getBlock(add(to.min, c)), wanted = expected[i++];
    if (bagOf(a)?.size === DOUBLE && bagOf(b)?.size !== DOUBLE) { cut.push(c); continue; } // the other half of this chest stays outside
    if (b.typeId !== wanted) { problems.push(`${wanted} became ${b.typeId}`); continue; }
    if (a.typeId !== wanted) continue;
    const old = bagOf(a), fresh = old && bagOf(b);
    if (old && (!fresh || (stock(fresh).join() !== stock(old).join()))) problems.push(`contents of ${a.typeId}`);
  }
  const tally = (list) => { const m = new Map(); for (const e of list) m.set(e.typeId, [...(m.get(e.typeId) ?? []), e]); return m; };
  const before = tally(living), after = tally(arrivals()), moved = [];
  for (const [type, list] of before) {
    if ((after.get(type)?.length ?? 0) >= list.length) moved.push(...list); else for (const e of after.get(type) ?? []) e.remove(); // this kind cannot travel
  }
  if (problems.length) { undo(); throw new Error(`copy check failed: ${problems.length} differences, ${problems.slice(0, 5).join("; ")}`); }
  for (const c of carved) redraw(to.dimension.getBlock(add(to.min, c)));
  const gone = new Set(moved), stay = living.filter((e) => !gone.has(e));
  return { moved, keep, stay, cut, undo };
}

/** Empties an area that was copied, without dropping anything. Unbreakable blocks stay.
 * @param {Area} area @param {{moved: import("@minecraft/server").Entity[], keep: Set<string>, cut?: any[]}} receipt @param {Area} [copied] */
export function erase({ dimension, min }, { moved, keep, cut = [] }, copied) {
  for (const c of cut) splitChest(dimension.getBlock(add(min, c)), copied.dimension.getBlock(add(copied.min, c)));
  for (const c of cells()) {
    const block = dimension.getBlock(add(min, c));
    if (block.typeId === CARVED) clearDisplays(dimension, block.location);
    bagOf(block)?.clearAll();
  }
  for (const e of moved) if (e.isValid) e.remove();
  dimension.fillBlocks(new BlockVolume(min, cornerOf(min)), "minecraft:air", keep.size ? { blockFilter: { excludeTypes: [...keep] } } : {});
}
const DOUBLE = 54;
/** A double chest cut by the edge of the area: one half of its slots stays, the other travels. */
function splitChest(block, target) {
  const bag = bagOf(block), items = [], shape = block.permutation, partners = [block.north(), block.south(), block.east(), block.west()].filter((b) => b && bagOf(b)?.size === DOUBLE);
  if (bag?.size !== DOUBLE) return; // its other half was handled already
  for (let i = 0; i < bag.size; i++) items.push(bag.getItem(i));
  bag.clearAll(); block.setType("minecraft:air");
  if (target.typeId !== shape.type.id) target.setPermutation(shape);
  const other = bagOf(partners.find((b) => bagOf(b)?.size === DOUBLE / 2) ?? target), mine = bagOf(target);
  items.forEach((s, i) => { if (i < DOUBLE / 2) other.setItem(i, s); else mine.setItem(i - DOUBLE / 2, s); });
}
/** Attached blocks pop off when their support goes. Their copies already travelled, so those drops go away. */
export const sweep = (area, { stay }) => { const ids = new Set(stay.map((e) => e.id)); for (const e of residents(area)) if (e.typeId === "minecraft:item" && !ids.has(e.id)) e.remove(); };
