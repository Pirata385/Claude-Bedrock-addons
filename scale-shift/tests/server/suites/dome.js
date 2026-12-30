import { aim, bot, check, near, note, until, wait, Y } from "./kit.js";
import { EntityComponentTypes, ItemStack, system, world } from "@minecraft/server";
import { NS, POCKET } from "../core.js";
import { CARVED, carveBlock, remains } from "../carve/carve.js";
import { areaOf, capture, open, preview, unpack } from "../dome/dome.js";
import { closeCell, openCell } from "../dome/interior.js";
import { domes } from "../dome/registry.js";
import { copy, residents } from "../dome/transfer.js";
import { cellOrigin } from "../lib/space.js";
import { changeSize, setTier, tierOf } from "../scaling/player.js";

const at = (d, x, y, z) => d.getBlock({ x, y, z });
const bag = (b) => b.getComponent("minecraft:inventory").container;
const pocket = () => world.getDimension(POCKET);
const drops = (d) => d.getEntities({ type: "minecraft:item" });
const B = { x: 0, y: Y, z: 0 }, TOP = { x: 0, y: Y + 1, z: 0 };
async function scene(d) { // bench at 0,0 with the area to the south: x -8..7, z 1..16
  const p = await bot("builder", 0.5, -2.5, "Survival"); d.getBlock(B).setType(`${NS}:miniaturizer`);
  const b = d.getBlock(B); b.setPermutation(b.permutation.withState("minecraft:cardinal_direction", "south")); return { p, b, area: areaOf(b, 3) };
}
function furnish(d) {
  d.runCommand(`fill -4 ${Y} 4 3 ${Y + 4} 11 oak_planks hollow`); d.runCommand(`setblock -6 ${Y} 6 water`); at(d, 5, Y, 5).setType("torch"); at(d, 5, Y, 6).setType("poppy");
  at(d, 0, Y + 1, 6).setType("chest"); bag(at(d, 0, Y + 1, 6)).setItem(3, new ItemStack("minecraft:diamond", 21)); bag(at(d, 0, Y + 1, 6)).setItem(9, new ItemStack("minecraft:bread", 7));
  at(d, 6, Y, 12).setType("stone"); carveBlock(at(d, 6, Y, 12), { x: 0, y: 48, z: 0 }, 16);
  at(d, 6, Y, 14).setType("bedrock");
  const cow = d.spawnEntity("minecraft:cow", { x: 0.5, y: Y + 1, z: 8.5 }); cow.nameTag = "Mimosa"; const pig = d.spawnEntity("minecraft:pig", { x: 5.5, y: Y, z: 9.5 }); pig.triggerEvent(`${NS}:size_5`); pig.setDynamicProperty(`${NS}:offset`, -2);
  d.spawnItem(new ItemStack("minecraft:emerald", 5), { x: -5.5, y: Y + 0.2, z: 12.5 });
}
const snapshot = (d, min) => { const out = []; for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) out.push(at(d, min.x + x, min.y + y, min.z + z).typeId); return out; };
const wet = (v) => (/water/.test(v) ? "minecraft:air" : v === "minecraft:grass_block" ? "minecraft:dirt" : v); // water keeps flowing and covered grass dies
const diff = (a, b) => { const m = {}; a.forEach((v, i) => { if (wet(v) !== wet(b[i])) { const k = `${v} > ${b[i]}`; m[k] = (m[k] ?? 0) + 1; } }); return m; };
const same = (a, b) => a.reduce((n, v, i) => n + (wet(v) !== wet(b[i]) ? 1 : 0), 0);
let dome, original;

export const cases = {
  async placing(d) {
    for (const [z, facing, side] of [[-20, 0, "south"], [-30, 180, "north"]]) {
      const p = await bot(`placer${z}`, 30.5, z + 0.5, "Creative"); p.setRotation?.({ x: 40, y: facing }); d.getBlock({ x: 30, y: Y - 1, z: z + (facing ? -2 : 2) }).setType("stone"); await wait(3); const spot = { x: 30, y: Y - 1, z: z + (facing ? -2 : 2) }; await aim(p, { x: spot.x + 0.5, y: Y, z: spot.z + 0.5 });
      p.giveItem?.(new ItemStack(`${NS}:miniaturizer`), true); await wait(2); p.useItemInSlotOnBlock?.(0, spot, "Up"); await wait(4); const b = at(d, spot.x, Y, spot.z);
      check(b.typeId === `${NS}:miniaturizer` && b.permutation.getState("minecraft:cardinal_direction") === side, `a bench placed facing ${side} knows it`, [b.typeId, b.permutation.getAllStates()]);
      if (b.typeId === `${NS}:miniaturizer`) { const a = areaOf(b, 5).min; check(side === "south" ? a.z === spot.z + 1 : a.z === spot.z - 16, "and its area is on the far side", [spot, a]); } p.disconnect();
    }
  },
  async refuse(d) {
    const { p, b, area } = await scene(d); await wait(2);
    at(d, 0, Y + 1, 0).setType("stone"); check((await capture(p, b, 3)) === undefined, "needs a free block on top"); at(d, 0, Y + 1, 0).setType("air");
    at(d, 0, Y, 6).setType(`${NS}:miniaturizer`); check((await capture(p, b, 3)) === undefined, "refuses other benches in the area"); at(d, 0, Y, 6).setType("air");
    check((await capture(p, b, 9)) === undefined, "refuses areas below the world"); check(domes.size === 0, "nothing was created", domes.size); check(at(d, 0, Y - 1, 6).typeId !== "minecraft:air", "nothing changed"); p.disconnect(); note("area", area.min); const v = await bot("watcher", 3.5, -3.5); preview(v, areaOf(b, 15)); await wait(25); v.disconnect();
  },
  async captures(d) {
    const { p, b, area } = await scene(d); furnish(d); await wait(5); original = snapshot(d, area.min); const t = Date.now(), tick = system.currentTick;
    dome = await capture(p, b, 3); note("capture took ms/ticks", Date.now() - t, system.currentTick - tick); check(!!dome, "captures the area"); if (!dome) return p.disconnect(); await openCell(dome.slot, "test"); await wait(5);
    const o = cellOrigin(dome.slot), k = pocket(), now = snapshot(d, area.min), copy = snapshot(k, o), beds = original.map((v) => v === "minecraft:bedrock");
    check(now.every((v, i) => v === (beds[i] ? "minecraft:bedrock" : "minecraft:air") || /water/.test(v)), "the original place is empty, bedrock stays", now.filter((v, i) => v !== "minecraft:air" && !beds[i]).slice(0, 5));
    check(same(original.map((v) => (v === "minecraft:bedrock" ? "minecraft:air" : v)), copy) === 0, "every block is inside", same(original, copy)); check(d.getBlock(TOP).typeId === `${NS}:dome`, "the dome is on the bench"); check(drops(d).length === 0, "nothing dropped outside", drops(d).length);
    const c = at(k, o.x + 8, o.y + 4, o.z + 5); check(c.typeId === "minecraft:chest" && bag(c).getItem(3)?.amount === 21 && bag(c).getItem(9)?.amount === 7, "the chest keeps its items", c.typeId);
    const who = residents({ dimension: k, min: o }); check(who.some((e) => e.nameTag === "Mimosa") && who.some((e) => e.typeId === "minecraft:pig" && e.getDynamicProperty(`${NS}:offset`) === -2 && near(e.getAABB().extent.y * 2, 0.225, 0.03)) && who.some((e) => e.typeId === "minecraft:item"), "cow, small pig and item are inside", who.map((e) => [e.typeId, e.nameTag, e.getAABB().extent.y * 2]));
    check(residents(area).length === 0, "and no longer outside", residents(area).map((e) => e.typeId)); const m = at(k, o.x + 14, o.y + 3, o.z + 11); check(m.typeId === CARVED && remains(m).volume === 64 ** 3 - 16 ** 3 && k.getEntities({ type: `${NS}:voxels` }).length === 1, "carved blocks keep their holes", [m.typeId, k.getEntities({ type: `${NS}:voxels` }).length]); closeCell(dome.slot, "test"); p.disconnect(); await wait(3);
  },
  async miniature(d) {
    if (!dome) return; const p = await bot("viewer", 0.5, -4.5); await wait(80); const near0 = (type) => d.getEntities({ type, location: { x: 0.5, y: Y + 1.5, z: 0.5 }, maxDistance: 2 }), minis = near0(`${NS}:mini`);
    check(minis.length > 5 && minis.length <= 64, "the miniature is drawn", minis.length); const cow = near0(`${NS}:mini_cow`)[0], pig = near0(`${NS}:mini_pig`)[0]; check(!!cow && !!pig, "with its mobs", [cow?.location, pig?.location]); check(pig && near(pig.getProperty(`${NS}:size`), 0.0508 / 4, 0.003), "in proportion", pig?.getProperty(`${NS}:size`));
    const real = residents({ dimension: pocket(), min: cellOrigin(dome.slot) }).find((e) => e.typeId === "minecraft:cow"), o = cellOrigin(dome.slot); real.teleport({ x: o.x + 2.5, y: o.y + 4, z: o.z + 2.5 }); await wait(6); check(cow && near(cow.location.x, 0.5 + (2.5 - 8) * 0.0508, 0.06), "mobs move in the miniature", cow?.location);
    const before = minis.length; pocket().runCommand(`fill ${o.x} ${o.y + 14} ${o.z} ${o.x + 15} ${o.y + 14} ${o.z + 15} gold_block`); await wait(70); check(near0(`${NS}:mini`).length === before + 16, "changes inside show up", [before, near0(`${NS}:mini`).length]); pocket().runCommand(`fill ${o.x} ${o.y + 14} ${o.z} ${o.x + 15} ${o.y + 14} ${o.z + 15} air`);
    p.teleport({ x: 0.5, y: Y, z: -45.5 }); await wait(45); check(near0(`${NS}:mini`).length === 0 && near0(`${NS}:mini_cow`).length === 0, "nothing is drawn when nobody is near", near0(`${NS}:mini`).length); p.disconnect();
  },
  async visit(d) {
    if (!dome) return; const p = await bot("guest", 0.5, -1.5); setTier(p, 7); await wait(2); p.teleport({ x: 0.5, y: Y + 1, z: -0.31 }); await wait(10); check(p.dimension.id === "minecraft:overworld", "normal size players stay outside");
    setTier(p, 3); await wait(3); p.teleport({ x: 0.5, y: Y + 1.3, z: -0.03 }); await until(() => p.dimension.id === POCKET, 100); check(p.dimension.id === POCKET, "a 1/16 player touching the glass gets in", [p.dimension.id, p.location]); await wait(30);
    check(near(p.getAABB().extent.y * 2, 1.8, 0.05), "and is normal size in there", p.getAABB().extent.y * 2); const o = cellOrigin(dome.slot); check(near(p.location.y, o.y + dome.depth, 0.1), "standing on the stage", [p.location, o]); const floorAt = at(pocket(), Math.floor(p.location.x), p.location.y - 1, Math.floor(p.location.z)); check(floorAt?.typeId === `${NS}:dome_floor`, "made of dome floor", floorAt?.typeId);
    let refused; await open(p, dome); refused = domes.get(dome.id)?.state; check(refused === "placed" && d.getBlock(TOP).typeId === `${NS}:dome`, "an occupied dome cannot be broken", refused);
    p.teleport({ x: o.x + 8.5, y: o.y + dome.depth, z: o.z + 25.5 }); await until(() => p.dimension.id !== POCKET, 60); await wait(10); check(p.dimension.id === "minecraft:overworld" && Math.hypot(p.location.x - 0.5, p.location.z - 0.5) < 1.2, "the exit leads back next to the dome", [p.dimension.id, p.location]); check(near(p.getAABB().extent.y * 2, 1.8 / 16, 0.01), "tiny again", p.getAABB().extent.y * 2);
    await wait(10); p.teleport({ x: 0.5, y: Y + 1.3, z: -0.03 }); await until(() => p.dimension.id === POCKET, 100); await wait(25); changeSize(p, 1); await wait(15); check(p.dimension.id === "minecraft:overworld" && tierOf(p) === 4 && near(p.getAABB().extent.y * 2, 1.8 / 8, 0.01), "growing inside sends you out", [p.dimension.id, tierOf(p), p.getAABB().extent.y * 2]); p.disconnect(); await wait(3);
  },
  async restores(d) {
    if (!dome) return; await openCell(dome.slot, "test"); const o = cellOrigin(dome.slot), k = pocket(); at(k, o.x + 8, o.y + 3, o.z + 19).setType("barrel"); bag(at(k, o.x + 8, o.y + 3, o.z + 19)).setItem(0, new ItemStack("minecraft:apple", 9)); residents({ dimension: k, min: o }).find((e) => e.typeId === "minecraft:cow")?.teleport({ x: o.x + 8.5, y: o.y + 3, z: o.z + 17.5 }); k.getEntities({ type: "minecraft:cow" })[0]?.teleport({ x: o.x + 8.5, y: o.y + 3, z: o.z + 17.5 }); closeCell(dome.slot, "test");
    const p = await bot("breaker", 0.5, -2.5); setTier(p, 7); await wait(3); p.lookAtBlock(TOP); await wait(3); p.breakBlock(TOP); const t = system.currentTick; await until(() => !domes.has(dome.id), 200); p.stopBreakingBlock(); note("restore ticks", system.currentTick - t); await wait(5); const area = areaOf(d.getBlock(B), 3), now = snapshot(d, area.min);
    check(!domes.has(dome.id) && d.getBlock(TOP).isAir, "breaking the dome opens it", [domes.size, d.getBlock(TOP).typeId]); check(same(original, now) === 0, "every block is back", diff(original, now)); const c = at(d, 0, Y + 1, 6); check(c.typeId === "minecraft:chest" && bag(c).getItem(3)?.amount === 21 && bag(c).getItem(9)?.amount === 7, "the chest is back with its items");
    const who = residents(area); check(who.some((e) => e.nameTag === "Mimosa") && who.some((e) => e.typeId === "minecraft:pig") && who.filter((e) => e.typeId === "minecraft:item").length === 1, "mobs and items are back once", who.map((e) => e.typeId)); const got = drops(d).filter((e) => e.location.z < 1).map((e) => e.getComponent(EntityComponentTypes.Item).itemStack), c2 = p.getComponent("minecraft:inventory").container; for (let i = 0; i < c2.size; i++) { const s = c2.getItem(i); if (s) got.push(s); } check(got.some((s) => s.typeId === "minecraft:apple" && s.amount === 9) && got.some((s) => s.typeId === "minecraft:barrel"), "things built on the stage drop next to the dome", got.map((s) => s.typeId)); for (const e of drops(d)) e.remove(); check(pocket().getEntities().length === 0, "the interior is empty again", pocket().getEntities().map((e) => e.typeId)); check(remains(at(d, 6, Y, 12))?.volume === 64 ** 3 - 16 ** 3 && d.getEntities({ type: `${NS}:voxels` }).length === 1, "the carved block is back"); p.disconnect();
  },
  async packs(d) {
    const { p, b, area } = await scene(d); original = snapshot(d, area.min); dome = await capture(p, b, 3); await wait(5); at(d, 0, Y, 8).setType("stone"); await open(p, dome); await wait(3);
    check(domes.get(dome.id)?.state === "item" && d.getBlock(TOP).isAir && at(d, 0, Y, 8).typeId === "minecraft:stone", "an occupied place turns the dome into an item"); const item = drops(d).map((e) => e.getComponent(EntityComponentTypes.Item).itemStack).find((s) => s.typeId === `${NS}:packed_dome`) ?? p.getComponent("minecraft:inventory").container.getItem(0); check(item?.typeId === `${NS}:packed_dome`, "which exists", item?.typeId);
    unpack(p, item, at(d, -12, Y - 1, -12), "Up"); await wait(3); check(at(d, -12, Y, -12).typeId === `${NS}:dome` && domes.get(dome.id).state === "placed", "it can be placed elsewhere"); unpack(p, item, at(d, -14, Y - 1, -12), "Up"); check(at(d, -14, Y, -12).isAir, "but only once"); at(d, 0, Y, 8).setType("air");
    at(d, -12, Y, -12).setType("air"); await wait(25); check(domes.get(dome.id).state === "item", "a dome removed by command drops as an item"); const again = drops(d).map((e) => e.getComponent(EntityComponentTypes.Item).itemStack).filter((s) => s.typeId === `${NS}:packed_dome`); unpack(p, again[0] ?? item, at(d, -12, Y - 1, -12), "Up"); await wait(2); await open(p, domes.get(dome.id)); await wait(3); check(same(original, snapshot(d, area.min)) === 0 && domes.size === 0, "and still opens in the original place", [diff(original, snapshot(d, area.min)), domes.size]); p.disconnect();
  },
  async halfChest(d) {
    const { p, b, area } = await scene(d); d.runCommand(`fill -8 ${Y} 1 7 ${Y + 12} 16 air`); const edge = area.min.x + 15; for (const x of [edge, edge + 1]) d.runCommand(`setblock ${x} ${Y} 3 chest ["minecraft:cardinal_direction"="north"]`); await wait(3); const whole = bag(at(d, edge, Y, 3)); note("double size", whole.size);
    for (let i = 0; i < whole.size; i++) whole.setItem(i, new ItemStack("minecraft:stick", 1 + (i % 60))); const sum = (b2) => { let n = 0; for (let i = 0; i < b2.size; i++) n += b2.getItem(i)?.amount ?? 0; return n; }, all = sum(whole); dome = await capture(p, b, 3); await openCell(dome.slot, "test"); await wait(5); const o = cellOrigin(dome.slot), out = bag(at(d, edge + 1, Y, 3)), into = bag(at(pocket(), o.x + 15, o.y + 3, o.z + 2));
    check(sum(out) + sum(into) === all && sum(out) > 0 && sum(into) > 0 && drops(d).filter((e) => e.getComponent(EntityComponentTypes.Item).itemStack.typeId === "minecraft:stick").length === 0, "half a double chest is split without loss or copies", [all, sum(out), sum(into), out.size, into.size]); closeCell(dome.slot, "test"); await open(p, dome); await wait(3); const back = [bag(at(d, edge, Y, 3)), bag(at(d, edge + 1, Y, 3))]; check(back[0].size === 54 ? sum(back[0]) === all : sum(back[0]) + sum(back[1]) === all, "and comes back complete", back.map((c) => [c.size, sum(c)])); p.disconnect();
  },
  async undo(d) { // a failed copy leaves the target as it was
    const from = { dimension: d, min: { x: 40, y: Y, z: 0 } }, to = { dimension: d, min: { x: 40, y: Y, z: -20 } }; d.runCommand(`fill 41 ${Y} 1 50 ${Y + 5} 10 stone`); at(d, 42, Y, 12).setType("chest"); bag(at(d, 42, Y, 12)).setItem(0, new ItemStack("minecraft:gold_ingot", 9)); d.spawnEntity("minecraft:cow", { x: 52.5, y: Y, z: 12.5 });
    d.runCommand(`fill 41 ${Y} -19 44 ${Y + 1} -16 bedrock`); at(d, 50, Y, -10).setType("poppy"); const pig = d.spawnEntity("minecraft:pig", { x: 48.5, y: Y, z: -8.5 }); await wait(3); const before = snapshot(d, to.min), source = snapshot(d, from.min), r = copy(from, to); check(same(before, snapshot(d, to.min)) > 500 && at(d, 41, Y, -19).typeId === "minecraft:bedrock", "a copy lands around bedrock"); r.undo(); await wait(3);
    check(same(before, snapshot(d, to.min)) === 0 && pig.isValid && residents(to).length === 1, "and can be undone completely", [diff(before, snapshot(d, to.min)), residents(to).map((e) => e.typeId)]); check(same(source, snapshot(d, from.min)) === 0 && bag(at(d, 42, Y, 12)).getItem(0)?.amount === 9 && residents(from).length === 1, "without touching the source", residents(from).map((e) => e.typeId));
  },
};
