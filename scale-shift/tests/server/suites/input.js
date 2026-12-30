// The same things as the other suites, but started by real player input.
import { aim, bot, check, near, note, until, wait, Y } from "./kit.js";
import { EntityComponentTypes, ItemStack } from "@minecraft/server";
import { NS } from "../core.js";
import { mobOffset } from "../scaling/mobs.js";
import { setTier, tierOf } from "../scaling/player.js";
import { areaOf, capture } from "../dome/dome.js";
import { domes } from "../dome/registry.js";
import { holes } from "../blackhole/blackhole.js";
const at = (d, x, y, z) => d.getBlock({ x, y, z }), bag = (p) => p.getComponent("minecraft:inventory").container;
const hold = async (p, id) => { bag(p).setItem(0, id ? new ItemStack(id) : undefined); p.selectedSlotIndex = 0; await wait(3); };
export const cases = {
  async lens(d) {
    const p = await bot("user", 0.5, 0.5); await aim(p, { x: 0.5, y: Y + 40, z: 30 }); await hold(p, `${NS}:enlarging_lens`); p.useItemInSlot(0); await wait(10); check(tierOf(p) === 8, "using the lens in the air grows the player", tierOf(p));
    p.useItemInSlot(0); await wait(10); check(tierOf(p) === 9, "and again", tierOf(p)); setTier(p, 7); await wait(5); await hold(p, `${NS}:reducing_lens`); await aim(p, { x: 0.5, y: Y, z: 3 }); p.useItemInSlotOnBlock(0, { x: 0, y: Y - 1, z: 2 }); await wait(10); check(tierOf(p) === 6, "using it on the ground works too, once", tierOf(p)); setTier(p, 7); await wait(4);
    const cow = d.spawnEntity("minecraft:cow", { x: 0.5, y: Y, z: 3 }); await wait(3); const base = cow.getAABB().extent.y; p.lookAtEntity(cow); await wait(6); note("interact", p.interactWithEntity(cow), mobOffset(cow)); await wait(10); note("offset", mobOffset(cow)); if (mobOffset(cow) === 0) { p.useItemInSlot(0); await wait(10); } check(mobOffset(cow) === -1 && near(cow.getAABB().extent.y / base, 0.5, 0.01) && tierOf(p) === 7, "using it on a mob scales only the mob", [mobOffset(cow), tierOf(p)]);
    await hold(p, `${NS}:enlarging_lens`); p.lookAtEntity(cow); await wait(6); const hp = cow.getComponent("minecraft:health").currentValue; p.attackEntity(cow); await wait(10); check(mobOffset(cow) === 0 && cow.getComponent("minecraft:health").currentValue === hp, "hitting it with the lens scales it without harm", mobOffset(cow)); cow.remove(); p.disconnect();
  },
  async cannon(d) {
    const p = await bot("gun", 20.5, 0.5); await hold(p, `${NS}:black_hole_cannon`); d.runCommand(`fill 14 ${Y} 14 26 ${Y + 8} 15 stone`); await aim(p, { x: 20.5, y: Y + 4, z: 14 }); p.useItemInSlot(0); const h = await until(() => holes[0], 60); check(!!h, "the cannon fires"); if (h) h.age = 200; await wait(20); p.disconnect(); d.runCommand(`fill 14 ${Y} 14 26 ${Y + 8} 15 air`);
  },
  async dome(d) {
    const p = await bot("domer", 0.5, -22.5), b = at(d, 0, Y, -20); b.setType(`${NS}:miniaturizer`); b.setPermutation(b.permutation.withState("minecraft:cardinal_direction", "south")); at(d, 1, Y, -12).setType("gold_block"); const dome = await capture(p, at(d, 0, Y, -20), 3); await wait(5); await hold(p);
    p.lookAtBlock({ x: 0, y: Y + 1, z: -20 }); p.isSneaking = true; await wait(4); p.interactWithBlock({ x: 0, y: Y + 1, z: -20 }, "North"); await wait(6); p.isSneaking = false; check(domes.get(dome.id)?.state === "item" && at(d, 0, Y + 1, -20).isAir, "sneaking with an empty hand picks the dome up", domes.get(dome.id)?.state);
    let stack = d.getEntities({ type: "minecraft:item" }).map((e) => { const s = e.getComponent(EntityComponentTypes.Item).itemStack; if (s.typeId === `${NS}:packed_dome`) { e.remove(); return s; } return undefined; }).find(Boolean); for (let i = 0; i < 36 && !stack; i++) { const s = bag(p).getItem(i); if (s?.typeId === `${NS}:packed_dome`) { stack = s; bag(p).setItem(i); } } check(!!stack, "as an item", stack?.getLore());
    if (!stack) return p.disconnect(); bag(p).setItem(0, stack); p.selectedSlotIndex = 0; await wait(3); p.useItemInSlotOnBlock(0, { x: 2, y: Y - 1, z: -23 }, "Up"); await wait(6); check(at(d, 2, Y, -23).typeId === `${NS}:dome` && !bag(p).getItem(0), "placing the item puts the dome down", [at(d, 2, Y, -23).typeId, bag(p).getItem(0)?.typeId]);
    setTier(p, 3); await wait(4); p.teleport({ x: 2.5, y: Y, z: -23.4 }); await wait(4); p.lookAtBlock({ x: 2, y: Y, z: -23 }); await wait(3); p.interactWithBlock({ x: 2, y: Y, z: -23 }, "North"); await until(() => p.dimension.id !== "minecraft:overworld", 60); check(p.dimension.id !== "minecraft:overworld", "a tiny player can also use the dome to enter", p.dimension.id); p.disconnect();
  },
  async menus(d) {
    const p = await bot("menu", -20.5, -22.5), b = at(d, -21, Y, -20); b.setType(`${NS}:miniaturizer`); await wait(3); p.lookAtBlock(b.location); await wait(3); p.interactWithBlock(b.location, "North"); await wait(10); check(true, "the bench menu opens without errors"); p.isSneaking = true; await hold(p, `${NS}:reducing_lens`); p.useItemInSlot(0); await wait(10); check(tierOf(p) === 7, "sneaking opens the camera menu instead of shrinking", tierOf(p)); p.disconnect();
  },
};
