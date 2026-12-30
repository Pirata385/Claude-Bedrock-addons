// The Miniaturizer and the Glass Dome: capturing an area, walking into it and putting it back.
import { Direction, EquipmentSlot, ItemStack, system, world } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { DOME_TIER, NS, POCKET, PROTECTED, SIZES, add, boxFree, canBuild, centre, clamp, everyPlayer, getBlock, guard, inPocket, isOpen, key, tell } from "../core.js";
import { AREA, areaBehind, cellOrigin, outlinePoints, slotAt } from "../lib/space.js";
import { menuFailed } from "../scaling/camera.js";
import { drawOutline, particleVars, setLeaveDome, sizeEffect, tierOf } from "../scaling/player.js";
import { arrival, build, closeArea, closeCell, gather, openArea, openCell, pocket, salvage, wipe } from "./interior.js";
import { domeAt, domeOfSlot, domes, forget, newId, release, reserveSlot, save } from "./registry.js";
import { copy, erase, residents, survey, sweep, vacant } from "./transfer.js";

const DOME = `${NS}:dome`, PACKED = `${NS}:packed_dome`, busy = new Set();
/** @typedef {import("./registry.js").Dome} Dome */
const inside = (dome) => ({ dimension: pocket(), min: cellOrigin(dome.slot) });
const origin = (dome) => ({ dimension: world.getDimension(dome.from.dim), min: { x: dome.from.x, y: dome.from.y, z: dome.from.z } });
export const visitors = (dome) => pocket().getPlayers().filter((p) => slotAt(p.location) === dome.slot);
const report = (name, e) => console.error(`[Scale Shift] ${name}: ${e}\n${e?.stack ?? ""}`);
const say = (player, message, ...args) => { if (player?.isValid) tell(player, `dome.${message}`, ...args); };

// ------------------------------------------------------------------ Miniaturizer
const FACING = { north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, west: { x: -1, z: 0 }, east: { x: 1, z: 0 } };
/** The area lies on the far side of the bench, seen by whoever placed it. */
export function areaOf(bench, depth) {
  const away = FACING[String(bench.permutation.getState("minecraft:cardinal_direction"))] ?? FACING.north;
  return { dimension: bench.dimension, min: areaBehind(bench.location, { x: -away.x, z: -away.z }, depth) };
}
export function preview(player, area) {
  let left = 20;
  const id = system.runInterval(() => {
    if (left-- <= 0 || !player.isValid || player.dimension.id !== area.dimension.id) return system.clearRun(id);
    guard("preview", () => drawOutline(player, outlinePoints(area.min, AREA, 16), { size: 0.09, r: 0.35, g: 0.9, b: 1 }));
  }, 10);
}
async function benchMenu(player, bench) {
  const t = (k) => ({ translate: `${NS}.dome.${k}` }), { dimension, location } = bench;
  const { canceled, formValues } = await new ModalFormData().title(t("title"))
    .slider(t("depth"), 0, 15, { defaultValue: clamp(Number(player.getDynamicProperty(`${NS}:depth`) ?? 5), 0, 15), valueStep: 1 })
    .dropdown(t("action"), [t("preview"), t("capture")], { defaultValueIndex: 0 }).show(player);
  const block = !canceled && player.isValid ? getBlock(dimension, location) : undefined;
  if (block?.typeId !== `${NS}:miniaturizer`) return;
  const depth = Number(formValues[0]);
  player.setDynamicProperty(`${NS}:depth`, depth);
  if (formValues[1] === 0) preview(player, areaOf(block, depth)); else await capture(player, block, depth);
}

/** Moves the area behind a bench into a new dome on top of it. Resolves with the dome, or undefined if it was refused. */
export async function capture(player, bench, depth) {
  const { dimension, location } = bench, spot = add(location, { x: 0, y: 1, z: 0 }), area = areaOf(bench, depth), lock = `${dimension.id}:${key(location)}`;
  if (dimension.id === POCKET) return say(player, "in_pocket");
  if (busy.has(lock)) return say(player, "busy");
  if (!getBlock(dimension, spot)?.isAir) return say(player, "top_blocked");
  if (area.min.y < dimension.heightRange.min || area.min.y + AREA > dimension.heightRange.max) return say(player, "height");
  const ready = () => { const s = survey(area, PROTECTED); return s.problem ?? (s.solid || residents(area).length ? undefined : "empty"); };
  const problem = ready();
  if (problem) return say(player, problem);
  const slot = reserveSlot(), reason = `capture ${lock}`;
  /** @type {Dome | undefined} */ let made;
  busy.add(lock); say(player, "working");
  try {
    await openCell(slot, reason);
    await build(slot, depth);
    if (getBlock(dimension, location)?.typeId !== `${NS}:miniaturizer` || !getBlock(dimension, spot)?.isAir) return say(player, "top_blocked");
    const late = ready();
    if (late) { await wipe(slot); return say(player, late); }
    // From here to the end of the block everything happens in a single tick.
    const target = { dimension: pocket(), min: cellOrigin(slot) }, receipt = copy(area, target);
    /** @type {Dome} */
    const dome = { id: newId(), slot, depth, state: "placed", from: { dim: dimension.id, ...area.min }, at: { dim: dimension.id, ...spot } };
    save(dome); made = dome; // from now on the copy inside is the real one
    dimension.setBlockType(spot, DOME); erase(area, receipt, target);
    system.runTimeout(() => guard("sweep", () => sweep(area, receipt)), 2);
    dimension.playSound("beacon.power", spot, { pitch: 1.4 });
    dimension.spawnParticle(`${NS}:puff`, centre(spot), particleVars({ size: 2, way: -1 }));
    say(player, "done");
    return dome;
  } catch (e) {
    report("capture", e);
    if (!made) { await wipe(slot).catch((x) => report("clean-up", x)); say(player, "failed"); }
    return made;
  } finally { busy.delete(lock); release(slot); closeCell(slot, reason); }
}

// ------------------------------------------------------------------ taking a dome away
const blockOf = (dome) => getBlock(world.getDimension(dome.at.dim), dome.at);
function drop(dome) {
  const stack = new ItemStack(PACKED);
  stack.setDynamicProperty(`${NS}:dome`, dome.id);
  stack.setLore([{ translate: `${NS}.dome.lore` }]);
  world.getDimension(dome.at.dim).spawnItem(stack, centre(dome.at));
}
/** Turns a placed dome into an item that keeps the content. */
export function pack(dome) {
  const block = blockOf(dome);
  if (block?.typeId === DOME) block.setType("minecraft:air");
  save({ ...dome, state: "item" }); drop(dome);
}
/** Breaking a dome: the content goes back where it came from, or into an item when that place is taken. */
export async function open(player, dome) {
  if (busy.has(dome.id)) return say(player, "busy");
  if (visitors(dome).length) return say(player, "occupied");
  const area = origin(dome), stored = inside(dome), reason = "restore";
  busy.add(dome.id); say(player, "working");
  try {
    await openCell(dome.slot, reason); await openArea(dome.id, area);
    if (visitors(dome).length) return say(player, "occupied");
    if (!vacant(area)) { pack(dome); return say(player, "packed"); }
    gather(dome.slot);
    const receipt = copy(stored, area);
    if (receipt.stay.length) { receipt.undo(); throw new Error(`cannot move ${receipt.stay.map((e) => e.typeId)}`); }
    const block = blockOf(dome);
    if (block?.typeId === DOME) block.setType("minecraft:air");
    forget(dome); erase(stored, receipt, area);
    guard("salvage", () => salvage(dome.slot).spill(world.getDimension(dome.at.dim), centre(dome.at)));
    area.dimension.playSound("beacon.deactivate", centre(dome.at), { pitch: 0.8 });
    say(player, "restored", dome.from.x + AREA / 2, dome.from.y + dome.depth, dome.from.z + AREA / 2);
    await wipe(dome.slot);
  } catch (e) { report("restore", e); say(player, "failed"); } finally { busy.delete(dome.id); closeCell(dome.slot, reason); closeArea(dome.id); }
}
function pickUp(player, dome) {
  if (busy.has(dome.id)) return say(player, "busy");
  if (visitors(dome).length) return say(player, "occupied");
  pack(dome); say(player, "picked");
}
const SIDE = { [Direction.Up]: [0, 1, 0], [Direction.Down]: [0, -1, 0], [Direction.North]: [0, 0, -1], [Direction.South]: [0, 0, 1], [Direction.East]: [1, 0, 0], [Direction.West]: [-1, 0, 0] };
/** Puts a packed dome back into the world. */
export function unpack(player, stack, block, face) {
  const dome = domes.get(String(stack.getDynamicProperty(`${NS}:dome`))), { dimension } = block;
  if (dome?.state !== "item") return say(player, "duplicate");
  if (dimension.id === POCKET) return say(player, "in_pocket");
  const [x, y, z] = SIDE[face], spot = isOpen(block) && !block.isLiquid ? block.location : add(block.location, { x, y, z }), target = getBlock(dimension, spot);
  if (!canBuild(player) || !target || !isOpen(target) || dimension.getPlayers({ location: centre(spot), maxDistance: 1 }).some((p) => tierOf(p) > DOME_TIER && overlaps(p, spot))) return say(player, "blocked");
  target.setType(DOME); save({ ...dome, state: "placed", at: { dim: dimension.id, ...spot } });
  const hand = player.getComponent("minecraft:equippable");
  if (hand?.getEquipment(EquipmentSlot.Mainhand)?.typeId === PACKED) hand.setEquipment(EquipmentSlot.Mainhand);
  dimension.playSound("dig.stone", centre(spot)); say(player, "tip");
}
function overlaps(player, spot, margin = 0) {
  const s = SIZES[tierOf(player)], w = 0.3 * s + margin, l = player.location;
  return l.x + w > spot.x && l.x - w < spot.x + 1 && l.z + w > spot.z && l.z - w < spot.z + 1 && l.y - margin < spot.y + 1 && l.y + 1.8 * s + margin > spot.y;
}

// ------------------------------------------------------------------ going in and out
const travelling = new Set(), latched = new Set();
export async function enter(player, dome) {
  if (travelling.has(player.id) || busy.has(dome.id)) return;
  const l = player.location;
  travelling.add(player.id);
  try {
    await openCell(dome.slot, `trip ${player.id}`);
    if (!player.isValid || inPocket(player) || domes.get(dome.id)?.state !== "placed" || busy.has(dome.id)) return;
    player.setDynamicProperty(`${NS}:back`, JSON.stringify({ dim: player.dimension.id, x: l.x, y: l.y, z: l.z }));
    sizeEffect(player, SIZES[tierOf(player)], -1);
    player.teleport(arrival(dome.slot, dome.depth), { dimension: pocket(), rotation: { x: 0, y: 180 } });
    await system.waitTicks(20);
  } catch (e) { report("enter", e); } finally { travelling.delete(player.id); closeCell(dome.slot, `trip ${player.id}`); }
}
function backOf(player) { try { return JSON.parse(String(player.getDynamicProperty(`${NS}:back`))); } catch { return undefined; } }
/** Sends a player out of a dome, next to it, if they fit there at that size. */
export function leave(player, tier = tierOf(player)) {
  const dome = domeOfSlot(slotAt(player.location)), back = backOf(player), s = SIZES[tier], w = 0.3 * s, spots = [];
  let dimension;
  if (dome?.state === "placed") {
    const c = add(dome.at, { x: 0.5, y: 0, z: 0.5 }), away = 0.5 + w + 0.12, from = back ?? c;
    dimension = world.getDimension(dome.at.dim);
    for (const y of [0, -1]) for (const [x, z] of [[away, 0], [-away, 0], [0, away], [0, -away]]) spots.push({ x: c.x + x, y: c.y + y, z: c.z + z });
    spots.sort((a, b) => Math.hypot(a.x - from.x, (a.y - from.y) / 4, a.z - from.z) - Math.hypot(b.x - from.x, (b.y - from.y) / 4, b.z - from.z));
    spots.push({ x: c.x, y: c.y + 1, z: c.z });
  } else { dimension = world.getDimension(back?.dim ?? "minecraft:overworld"); spots.push(back ?? worldSpawn(dimension)); }
  const room = spots.find((p) => boxFree(dimension, { x: p.x - w, y: p.y + 0.001, z: p.z - w }, { x: p.x + w, y: p.y + 1.8 * s, z: p.z + w })) ?? (dome?.state === "placed" ? undefined : spots[0]);
  if (!room) return false;
  latched.add(player.id);
  player.teleport(room, { dimension });
  return true;
}
function worldSpawn(dimension) { const p = world.getDefaultSpawnLocation(), y = p.y > 1000 ? undefined : p.y; return { x: p.x + 0.5, y: y ?? (dimension.getTopmostBlock({ x: p.x, z: p.z })?.y ?? 100) + 1, z: p.z + 0.5 }; }
setLeaveDome((player) => leave(player, tierOf(player) + 1));

/** The dome whose glass a tiny player is touching. */
function touched(player) {
  const s = SIZES[tierOf(player)], m = 0.03, w = 0.3 * s + m, l = player.location;
  const range = (a, b) => { const out = []; for (let i = Math.floor(a); i <= Math.floor(b); i++) out.push(i); return out; };
  for (const x of range(l.x - w, l.x + w)) for (const y of range(l.y - m, l.y + 1.8 * s + m)) for (const z of range(l.z - w, l.z + w)) {
    if (getBlock(player.dimension, { x, y, z })?.typeId === DOME) return domeAt(player.dimension, { x, y, z });
  }
  return undefined;
}
let clock = 0;
system.runInterval(() => {
  clock++;
  for (const p of everyPlayer()) guard("travel", () => {
    if (inPocket(p)) {
      if (travelling.has(p.id)) return;
      const dome = domeOfSlot(slotAt(p.location)), l = p.location;
      if (dome?.state !== "placed") { leave(p); return; }
      if (tierOf(p) > DOME_TIER) { leave(p); return; }
      if (l.y < cellOrigin(dome.slot).y - 4) p.teleport(arrival(dome.slot, dome.depth));
      else if (getBlock(p.dimension, { x: l.x, y: l.y - 0.1, z: l.z })?.typeId === `${NS}:exit_pad` && !leave(p)) tell(p, "lens.no_room");
    } else if (tierOf(p) <= DOME_TIER) {
      const dome = touched(p);
      if (!dome) latched.delete(p.id); else if (!latched.has(p.id)) enter(p, dome);
    } else latched.delete(p.id);
  });
  // A dome removed by other means, such as a command, is never lost: it drops as an item.
  if (clock % 5 === 0) for (const dome of [...domes.values()]) if (dome.state === "placed" && !busy.has(dome.id)) guard("dome check", () => { const b = blockOf(dome); if (b && b.typeId !== DOME && !visitors(dome).length) pack(dome); });
}, 4);
world.afterEvents.playerLeave.subscribe(({ playerId }) => { travelling.delete(playerId); latched.delete(playerId); });

// ------------------------------------------------------------------ events
export const benchComponent = {
  onPlayerInteract: ({ block, player }) => { if (player) benchMenu(player, block).catch(menuFailed); },
};
export const domeComponent = {
  onPlayerInteract: ({ block, player }) => {
    const dome = player && domeAt(block.dimension, block.location);
    if (!dome) return;
    const empty = !player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand);
    if (player.isSneaking && empty && canBuild(player)) pickUp(player, dome); else if (tierOf(player) <= DOME_TIER) enter(player, dome); else say(player, "shrink");
  },
};
export const packedComponent = {
  onUseOn: ({ source, itemStack, block, blockFace }) => { if (source.typeId === "minecraft:player") guard("unpack", () => unpack(/** @type {import("@minecraft/server").Player} */ (source), itemStack, block, blockFace)); },
};
world.beforeEvents.playerBreakBlock.subscribe((e) => {
  if (e.block.typeId !== DOME) return;
  const { player, block } = e, dome = domeAt(block.dimension, block.location);
  if (!dome) return;
  e.cancel = true;
  system.run(() => { if (player.isValid && canBuild(player)) open(player, dome); });
});
