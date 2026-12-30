import { aim, bot, check, near, note, until, wait, Y } from "./kit.js";
import { BlockVolume, EntityComponentTypes, ItemStack } from "@minecraft/server";
import { NS, SIZES } from "../core.js";
import { CARVED, read, remains, remove } from "../carve/carve.js";
import * as V from "../lib/voxel.js";
import { setTier } from "../scaling/player.js";
import { tinyTarget } from "../mining/target.js";

const bag = (p) => p.getComponent("minecraft:inventory").container;
const has = (p, d, id) => { let n = 0; for (let i = 0; i < 36; i++) { const s = bag(p).getItem(i); if (s?.typeId === id) n += s.amount; } for (const e of d.getEntities({ type: "minecraft:item" })) { const s = e.getComponent(EntityComponentTypes.Item).itemStack; if (s.typeId === id) n += s.amount; } return n; };
const shows = (d, b) => d.getEntities({ type: `${NS}:voxels`, location: { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 }, maxDistance: 1.5 });
const crumbs = (p) => JSON.parse(p.getDynamicProperty(`${NS}:crumbs`) ?? "{}");
async function tiny(d, x, tier, id = "stone", tool = "minecraft:netherite_pickaxe", mode = "Survival") {
  const s = SIZES[tier]; d.runCommand(`fill ${x} ${Y} 4 ${x} ${Y} 4 ${id}`);
  const p = await bot(`tiny${tier}_${x}`, x + 0.5, 2.5, mode); bag(p).setItem(0, new ItemStack(tool)); setTier(p, tier); await wait(3); p.teleport({ x: x + 0.5, y: Y, z: 4 - 0.3 * s - 2 * s }); await wait(3);
  await aim(p, { x: x + 0.5 + 0.4 * s, y: Y + Math.min(0.9, 1.1 * s), z: 4 }); return { p, s, b: { x, y: Y, z: 4 } };
}
export const cases = {
  async tunnel(d) { // a 1/16 player digs and walks into the block
    const { p, b } = await tiny(d, 40, 3, "dirt", "minecraft:netherite_shovel"); d.runCommand(`fill 40 ${Y} 5 40 ${Y} 6 dirt`); const z0 = p.location.z; p.setItem?.(new ItemStack("minecraft:netherite_shovel"), 0, true); p.breakBlock(b); let far = z0;
    for (let i = 0; i < 24; i++) { const l = p.location; for (const h of [0.095, 0.03]) for (const dx of [-0.031, 0.031]) { await aim(p, { x: 40.5 + dx, y: Y + h, z: l.z + 0.16 }); await wait(2); } p.moveRelative(0, 1, 1); await wait(6); p.stopMoving(); far = Math.max(far, p.location.z); }
    p.stopBreakingBlock(); const l = p.location; check(far > 4.15 && near(l.y, Y, 0.06), "a 1/16 player tunnels into a block", { from: z0, far, y: l.y - Y, remains: remains(d.getBlock(b)) }); p.disconnect();
  },
};
