// Digging in proportion to the player's size. Everything is timed from arm swings, because the game itself only aims from normal height.
import { BlockPermutation, EntitySwingSource, system, world } from "@minecraft/server";
import { NORMAL, NS, SIZES, canBuild, centre, everyPlayer, getBlock, guard, isCreative, runJob, unbreakable } from "../core.js";
import { CARVED, canCarve, carveBlock, collect, remains, remove } from "../carve/carve.js";
import { outlinePoints } from "../lib/space.js";
import { drawOutline, localTier, particleVars } from "../scaling/player.js";
import { OWN_ITEM, giantTarget, tinyTarget } from "./target.js";
import { DropPile, breakTicks, heldTool, wearTool } from "./tools.js";

const digging = new Map(), attacked = new Map(), busy = new Set();
const HOLD = 10, CLICK = 6;

function swing(player) {
  const tier = localTier(player), tool = heldTool(player), now = system.currentTick;
  if (tier === NORMAL || busy.has(player.id) || !canBuild(player) || OWN_ITEM.test(tool?.typeId ?? "") || attacked.get(player.id) >= now - 2) return;
  const target = tier < NORMAL ? tinyTarget(player, tier) : giantTarget(player, tier);
  if (!target || target.native) return;
  if (target.broken) return remove(target.block);
  if (unbreakable(target.type)) return;
  let d = digging.get(player.id);
  if (d?.key !== target.key) { d = { key: target.key, done: 0, last: d?.last ?? -HOLD, until: d?.until ?? 0 }; digging.set(player.id, d); }
  if (now < d.until) return;
  const gap = now - d.last;
  d.done += gap <= HOLD ? Math.max(1, gap) : CLICK; d.last = now;
  const creative = isCreative(player);
  if (!creative && d.done < breakTicks(permutationOf(target), tool)) return hitEffect(player, target);
  digging.set(player.id, { key: "", done: 0, last: now, until: now + (creative ? 4 : 1) });
  if (tier < NORMAL) breakTiny(player, target, tool, creative); else breakGiant(player, target, tool, creative);
}
const permutationOf = (target) => BlockPermutation.resolve(target.type);

function hitEffect(player, target) {
  const m = target.min, h = target.side / 2;
  player.dimension.playSound("hit.stone", { x: m.x + h, y: m.y + h, z: m.z + h }, { volume: 0.3, pitch: target.side < 1 ? 1.6 : 0.6 });
}

function breakTiny(player, target, tool, creative) {
  const { dimension } = player, h = target.side / 2, at = { x: target.min.x + h, y: target.min.y + h, z: target.min.z + h };
  const removed = carveBlock(target.block, target.unit, target.size);
  dimension.playSound("dig.stone", at, { volume: 0.5, pitch: 1.8 });
  dimension.spawnParticle(`${NS}:puff`, at, particleVars({ size: target.side, way: 1 }));
  if (creative || !removed) return;
  const { stacks, share } = collect(player, target.type, removed, tool);
  for (const s of stacks) dimension.spawnItem(s, player.location);
  player.onScreenDisplay.setActionBar({ translate: `${NS}.mining.crumbs`, with: { rawtext: [{ translate: permutationOf(target).localizationKey }, { text: `${(share * 100).toFixed(share < 0.01 ? 2 : 0)}` }] } });
  if (Math.random() < 0.25) wearTool(player, 1);
}

/** Removes every breakable block of a box, collecting what they drop.
 * @param {import("@minecraft/server").Dimension} dimension @param {{min: any, max: any}} box
 * @param {{drops?: DropPile, tool?: import("@minecraft/server").ItemStack, collectInventories?: boolean}} options */
export function* clearBox(dimension, { min, max }, { drops, tool, collectInventories = true } = {}) {
  let count = 0, work = 0;
  for (let y = max.y; y >= min.y; y--) for (let z = min.z; z <= max.z; z++) for (let x = min.x; x <= max.x; x++) {
    if (++work % 48 === 0) yield;
    const block = getBlock(dimension, { x, y, z });
    if (!block || block.isAir || block.isLiquid || unbreakable(block.typeId)) continue;
    if (block.typeId === CARVED) { remove(block); count++; continue; }
    const bag = block.getComponent("minecraft:inventory")?.container;
    if (bag) { if (collectInventories && drops) for (let i = 0; i < bag.size; i++) { const s = bag.getItem(i); if (s) drops.add(s); } bag.clearAll(); }
    drops?.addBlock(block, tool);
    block.setType("minecraft:air"); count++;
  }
  return count;
}

function breakGiant(player, target, tool, creative) {
  const { dimension } = player, drops = new DropPile(), { id } = player, h = target.side / 2, at = { x: target.min.x + h, y: target.min.y + h, z: target.min.z + h };
  busy.add(id);
  dimension.playSound("random.explode", at, { volume: Math.min(4, target.n / 3), pitch: 1.4 - target.n * 0.04 });
  runJob(clearBox(dimension, target.box, { drops: creative ? undefined : drops, tool })).then(() => {
    const near = player.isValid && player.dimension.id === dimension.id;
    drops.spill(dimension, near ? player.location : at);
    if (near && !creative) wearTool(player, target.n);
  }).catch((e) => console.error(`[Scale Shift] giant dig: ${e}\n${e?.stack ?? ""}`)).finally(() => busy.delete(id));
}

world.afterEvents.playerSwingStart.subscribe(({ player, swingSource }) => {
  if (swingSource !== EntitySwingSource.Attack && swingSource !== EntitySwingSource.Mine) return;
  if (localTier(player) !== NORMAL) system.run(() => player.isValid && guard("dig", () => swing(player)));
});
world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: e }) => { if (e.typeId === "minecraft:player") attacked.set(e.id, system.currentTick); });
world.afterEvents.playerLeave.subscribe(({ playerId }) => { digging.delete(playerId); attacked.delete(playerId); busy.delete(playerId); });

// The normal break of a whole block only stays for things that cannot be divided, like chests, when tiny.
world.beforeEvents.playerBreakBlock.subscribe((e) => {
  const { player, block } = e, tier = localTier(player);
  if (tier === NORMAL) {
    if (block.typeId !== CARVED) return;
    const left = remains(block);
    if (left && !isCreative(player)) system.run(() => { for (const s of collect(player, left.type, left.volume, heldTool(player)).stacks) player.dimension.spawnItem(s, centre(block)); });
    return;
  }
  if (tier > NORMAL || block.typeId === CARVED || canCarve(block.typeId)) e.cancel = true;
});

// Outline of what the next hit removes.
system.runInterval(() => {
  for (const p of everyPlayer()) guard("outline", () => {
    const tier = localTier(p);
    if (tier === NORMAL || !canBuild(p) || OWN_ITEM.test(heldTool(p)?.typeId ?? "")) return;
    const t = tier < NORMAL ? tinyTarget(p, tier) : giantTarget(p, tier);
    if (!t?.min || unbreakable(t.type)) return;
    drawOutline(p, outlinePoints(t.min, t.side, tier < NORMAL ? 4 : 8), { size: Math.max(0.0004, 0.012 * SIZES[tier]) * (tier > NORMAL ? 1.4 : 1), r: 1, g: 1, b: 1 });
  });
}, 3);
