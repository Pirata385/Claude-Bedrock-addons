import { aim, bot, check, near, note, until, wait, Y } from "./kit.js";
import { EntityComponentTypes, ItemStack } from "@minecraft/server";
import { NS, SIZES } from "../core.js";
import { setTier } from "../scaling/player.js";
import { giantTarget } from "../mining/target.js";

const count = (d, box, type) => { let n = 0; for (let x = box[0]; x <= box[3]; x++) for (let y = box[1]; y <= box[4]; y++) for (let z = box[2]; z <= box[5]; z++) if (d.getBlock({ x, y, z })?.typeId === type) n++; return n; };
const bag = (p) => p.getComponent("minecraft:inventory").container;
const carried = (p) => { const c = bag(p), out = []; for (let i = 0; i < c.size; i++) { const s = c.getItem(i); if (s && !/pickaxe/.test(s.typeId)) out.push(s); } return out; };
// Drops appear at the player's feet, so many are already picked up.
const items = (d, p) => [...d.getEntities({ type: "minecraft:item" }).map((e) => e.getComponent(EntityComponentTypes.Item).itemStack), ...carried(p)];
const clearItems = (d) => d.getEntities({ type: "minecraft:item" }).forEach((e) => e.remove());
const total = (d, p, id) => { let n = 0; for (const s of items(d, p)) if (s.typeId === id) n += s.amount; return n; };
const hold = (p, id) => { bag(p).setItem(0, id ? new ItemStack(id) : undefined); p.selectedSlotIndex = 0; };

async function wall(d, x0, tier, { tool = "minecraft:netherite_pickaxe", mode = "Survival", ticks = 160 } = {}) {
  const s = SIZES[tier], size = 20, z0 = Math.ceil(2.5 * s) + 2;
  d.runCommand(`fill ${x0 - size} ${Y} ${z0} ${x0 + size - 1} ${Y + 19} ${z0 + 17} stone`); clearItems(d);
  const p = await bot(`giant${tier}`, x0 + 0.5, 0.5, mode); hold(p, tool); setTier(p, tier); await wait(4);
  await aim(p, { x: x0 + 0.5, y: Y + Math.min(8, 1 * s) + 0.5, z: z0 });
  const box = [x0 - size, Y, z0, x0 + size - 1, Y + 19, z0 + 17], before = count(d, box, "minecraft:stone");
  return { p, s, z0, box, before, left: () => count(d, box, "minecraft:stone"), clean: () => { p.disconnect(); clearItems(d); d.runCommand(`fill ${box.slice(0, 3).join(" ")} ${box.slice(3).join(" ")} air`); } };
}
export const cases = {
  async cubes(d) {
    for (const tier of [8, 9, 10, 11]) {
      const w = await wall(d, 0, tier), t = giantTarget(w.p, tier); if (!t) { check(false, `giant ${w.s}x sees the wall`, [w.p.location, w.p.getViewDirection()]); w.clean(); continue; }
      const start = w.left(); w.p.breakBlock(t.block.location);
      const hit = await until(() => (d.getBlock(t.block.location).isAir ? 1 : 0), 120); w.p.stopBreakingBlock(); await wait(tier === 11 ? 60 : 15);
      const gone = start - w.left(), dropped = total(d, w.p, "minecraft:cobblestone");
      check(!!hit && gone >= w.s ** 3 && gone % w.s ** 3 === 0, `${w.s}x breaks whole ${w.s}x${w.s}x${w.s} cubes`, { gone, cubes: gone / w.s ** 3 });
      check(dropped === gone && items(d, w.p).length <= Math.ceil(gone / 64) + 2, `${w.s}x drops everything in stacks`, { dropped, stacks: items(d, w.p).length, box: t.box }); w.clean(); await wait(5);
    }
  },
  async sneak(d) {
    const w = await wall(d, 0, 10); w.p.isSneaking = true; await wait(3); const t = giantTarget(w.p, 10); w.p.breakBlock(t.block.location); await until(() => d.getBlock(t.block.location).isAir, 120); w.p.stopBreakingBlock(); await wait(5);
    check(w.before - w.left() >= 1 && w.before - w.left() <= 4, "sneaking breaks single blocks", w.before - w.left()); w.clean();
  },
  async bareHands(d) {
    const w = await wall(d, 0, 8, { tool: null }), t = giantTarget(w.p, 8); w.p.breakBlock(t.block.location); await wait(60); const early = w.before - w.left(); await until(() => d.getBlock(t.block.location).isAir, 200); w.p.stopBreakingBlock(); await wait(8);
    check(early === 0 && w.before - w.left() >= 8, "bare hands are slow but work", [early, w.before - w.left()]); check(total(d, w.p, "minecraft:cobblestone") === 0, "stone needs a pickaxe to drop", items(d, w.p).map((i) => i.typeId)); w.clean();
  },
  async special(d) {
    const w = await wall(d, 0, 10), t = giantTarget(w.p, 10), m = t.box.min;
    d.getBlock({ x: m.x + 1, y: m.y + 1, z: m.z + 1 }).setType("bedrock"); d.getBlock({ x: m.x + 2, y: m.y + 1, z: m.z + 1 }).setType(`${NS}:dome_floor`);
    const chest = d.getBlock({ x: m.x + 3, y: m.y + 3, z: m.z + 3 }); chest.setType("chest"); chest.getComponent("minecraft:inventory").container.setItem(4, new ItemStack("minecraft:diamond", 13));
    d.runCommand(`fill ${m.x} ${m.y + 7} ${m.z} ${m.x + 7} ${m.y + 7} ${m.z + 1} diamond_ore`); const ores = 16;
    w.p.breakBlock(t.block.location); await until(() => d.getBlock(t.block.location).isAir, 120); w.p.stopBreakingBlock(); await wait(12);
    check(d.getBlock({ x: m.x + 1, y: m.y + 1, z: m.z + 1 }).typeId === "minecraft:bedrock" && d.getBlock({ x: m.x + 2, y: m.y + 1, z: m.z + 1 }).typeId === `${NS}:dome_floor`, "bedrock and dome parts resist");
    check(total(d, w.p, "minecraft:diamond") === 13 + ores, "chest contents and ore drops are kept", [total(d, w.p, "minecraft:diamond"), total(d, w.p, "minecraft:chest")]);
    const tool = w.p.getComponent("minecraft:equippable").getEquipment("Mainhand"); check(tool?.getComponent("minecraft:durability").damage > 0, "the tool wears", tool?.getComponent("minecraft:durability").damage); w.clean();
  },
  async creative(d) {
    const w = await wall(d, 0, 9, { mode: "Creative", tool: null }), t = giantTarget(w.p, 9); w.p.breakBlock(t.block.location); await until(() => w.left() < w.before, 60); w.p.stopBreakingBlock(); await wait(10); const gone = w.before - w.left();
    check(gone > 0 && gone % 64 === 0 && items(d, w.p).length === 0, "creative giants break at once without drops", [gone, items(d, w.p).length]); w.clean();
  },
  async edge(d) { // cubes that reach below the world are outlined and dug without errors
    const p = await bot("edge", 0.5, 0.5); hold(p, "minecraft:netherite_pickaxe"); setTier(p, 11); await wait(4); await aim(p, { x: 0.5, y: Y - 1, z: 12.5 }); const t = giantTarget(p, 11); await wait(12); d.getBlock(t.block.location) && p.breakBlock(t.block.location); await wait(60); p.stopBreakingBlock();
    check(t.box.min.y < -64 && d.getBlock({ x: 0, y: -64, z: 12 })?.typeId === "minecraft:bedrock" && d.getBlock(t.block.location).isAir, "digging down to the bottom of the world", t.box); p.disconnect();
  },
};
