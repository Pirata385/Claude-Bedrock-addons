// The full-size room behind each dome: a stage around the stored area, under a big glass dome.
import { BlockVolume, EnchantmentType, ItemStack, system, world } from "@minecraft/server";
import { NS, POCKET, boxFree, clamp, runJob } from "../core.js";
import { DropPile } from "../mining/tools.js";
import { residents } from "./transfer.js";
import { AREA, POCKET_Y, cellOrigin } from "../lib/space.js";

const R = 20.5, REACH = 23, B = (n) => `${NS}:${n}`;
export const pocket = () => world.getDimension(POCKET);
export const middle = (slot) => { const o = cellOrigin(slot); return { x: o.x + AREA / 2, y: o.y, z: o.z + AREA / 2 }; };
/** Where visitors arrive: on the stage, next to the exit, looking at the content. */
export const arrival = (slot, depth) => { const m = middle(slot); return { x: m.x, y: POCKET_Y + depth, z: m.z + 13.5 }; };
const bounds = (slot) => { const m = middle(slot); return { min: { x: m.x - REACH, y: POCKET_Y - 2, z: m.z - REACH }, max: { x: m.x + REACH, y: POCKET_Y + 40, z: m.z + REACH } }; };

// ------------------------------------------------------------------ loading
/** @type {Map<string, Set<string>>} */
const holders = new Map();
const opening = new Map();
async function ensure(name, options) {
  const manager = world.tickingAreaManager;
  if (manager.hasTickingArea(name)) return opening.get(name);
  if (!manager.hasCapacity(options)) throw new Error("too many ticking areas in this world");
  const p = manager.createTickingArea(name, options);
  opening.set(name, p);
  try { await p; } finally { opening.delete(name); }
}
async function load(name, options, reason) {
  if (!holders.has(name)) holders.set(name, new Set());
  holders.get(name).add(reason);
  await ensure(name, options);
}
function unload(name, reason) {
  const set = holders.get(name);
  if (!set) return;
  set.delete(reason);
  if (set.size) return;
  holders.delete(name);
  if (world.tickingAreaManager.hasTickingArea(name)) world.tickingAreaManager.removeTickingArea(name);
}
/** Keeps an interior loaded for as long as somebody needs it. */
export const openCell = (slot, reason) => { const { min, max } = bounds(slot); return load(`${NS}:cell_${slot}`, { dimension: pocket(), from: min, to: max }, reason); };
export const closeCell = (slot, reason) => unload(`${NS}:cell_${slot}`, reason);
export const openArea = (id, { dimension, min }) => load(`${NS}:area_${id}`, { dimension, from: min, to: { x: min.x + AREA - 1, y: min.y, z: min.z + AREA - 1 } }, "area");
export const closeArea = (id) => unload(`${NS}:area_${id}`, "area");
world.afterEvents.worldLoad.subscribe(() => { for (const a of world.tickingAreaManager.getAllTickingAreas()) if (a.identifier.startsWith(`${NS}:`)) world.tickingAreaManager.removeTickingArea(a); });

// ------------------------------------------------------------------ building
export const everythingIn = (slot) => { const { min, max } = bounds(slot); return pocket().getEntities({ location: min, volume: { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z }, excludeTypes: ["minecraft:player"] }); };

function* clear(slot) {
  const d = pocket(), { min, max } = bounds(slot);
  for (let y = min.y; y <= max.y; y += 8) { d.fillBlocks(new BlockVolume({ ...min, y }, { ...max, y: Math.min(max.y, y + 7) }), "minecraft:air"); yield; }
}
/** Empties an interior completely, content included. */
export async function wipe(slot) {
  for (const e of everythingIn(slot)) e.remove();
  await runJob(clear(slot)); await system.waitTicks(2);
  for (const e of everythingIn(slot)) e.remove();
}

function* shell(slot, depth) {
  const d = pocket(), m = middle(slot), top = POCKET_Y + depth, half = AREA / 2, set = (x, y, z, id) => d.setBlockType({ x, y, z }, id);
  d.fillBlocks(new BlockVolume({ x: m.x - half - 1, y: POCKET_Y - 1, z: m.z - half - 1 }, { x: m.x + half, y: top - 1, z: m.z + half }), B("dome_floor"));
  if (depth) d.fillBlocks(new BlockVolume({ x: m.x - half, y: POCKET_Y, z: m.z - half }, { x: m.x + half - 1, y: top - 1, z: m.z + half - 1 }), "minecraft:air");
  yield;
  for (let z = -22; z < 22; z++) for (let x = -22; x < 22; x++) {
    const flat = Math.hypot(x + 0.5, z + 0.5);
    if (flat > R + 1) continue;
    if (Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) > half) set(m.x + x, top - 1, m.z + z, B("dome_floor"));
    for (let y = 0; y < 22; y++) { const r = Math.hypot(flat, y + 0.5); if (r >= R - 0.5 && r < R + 0.62) set(m.x + x, top + y, m.z + z, B("dome_glass")); }
    if (x % 8 === 0) yield;
  }
  for (let z = 16; z <= 18; z++) for (let x = -1; x <= 1; x++) set(m.x + x, top - 1, m.z + z, B("exit_pad"));
}
export async function build(slot, depth) { await wipe(slot); await runJob(shell(slot, depth)); }

// ------------------------------------------------------------------ nothing gets lost
/** Brings back mobs and items that wandered off to the stage, so they travel with the area. */
export function gather(slot) {
  const o = cellOrigin(slot), d = pocket(), home = new Set(residents({ dimension: d, min: o }).map((e) => e.id));
  for (const e of everythingIn(slot)) {
    if (home.has(e.id) || e.typeId.startsWith(`${NS}:`)) continue;
    const l = e.location, x = clamp(l.x, o.x + 0.5, o.x + AREA - 0.5), z = clamp(l.z, o.z + 0.5, o.z + AREA - 0.5);
    let y = clamp(l.y, o.y, o.y + AREA - 1);
    while (y < o.y + AREA - 1 && !boxFree(d, { x: x - 0.3, y: y + 0.001, z: z - 0.3 }, { x: x + 0.3, y: y + 0.9, z: z + 0.3 })) y = Math.floor(y) + 1;
    e.teleport({ x, y, z });
  }
}
/** Drops of everything visitors built on the stage, outside the area. */
export function salvage(slot) {
  const { min, max } = bounds(slot), o = cellOrigin(slot), d = pocket(), pile = new DropPile(), tool = new ItemStack("minecraft:netherite_pickaxe");
  tool.getComponent("minecraft:enchantable").addEnchantment({ type: new EnchantmentType("silk_touch"), level: 1 });
  for (let y = min.y; y <= max.y; y += 8) {
    const found = d.getBlocks(new BlockVolume({ ...min, y }, { ...max, y: Math.min(max.y, y + 7) }), { excludeTypes: ["minecraft:air", B("dome_floor"), B("dome_glass"), B("exit_pad")] });
    for (const p of found.getBlockLocationIterator()) {
      if (p.x >= o.x && p.x < o.x + AREA && p.y >= o.y && p.y < o.y + AREA && p.z >= o.z && p.z < o.z + AREA) continue;
      const block = d.getBlock(p), bag = block.getComponent("minecraft:inventory")?.container;
      if (bag) { for (let i = 0; i < bag.size; i++) { const s = bag.getItem(i); if (s) pile.add(s); } bag.clearAll(); }
      pile.addBlock(block, tool); block.setType("minecraft:air");
    }
  }
  return pile;
}
