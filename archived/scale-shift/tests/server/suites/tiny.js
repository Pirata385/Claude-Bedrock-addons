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
  async everySize(d) {
    const units = [1, 1, 2, 4, 8, 16, 32];
    for (let tier = 0; tier < 7; tier++) {
      const x = tier * 3, { p, b } = await tiny(d, x, tier), t = tinyTarget(p, tier); if (!t) { check(false, `1/${1 / SIZES[tier]} sees the block`, p.location); continue; }
      p.breakBlock(b); const ok = await until(() => d.getBlock(b).typeId === CARVED, 60); p.stopBreakingBlock(); await wait(3);
      const left = remains(d.getBlock(b)), gone = V.VOLUME - (left?.volume ?? 0);
      check(ok && left.type === "minecraft:stone" && gone >= units[tier] ** 3 && gone % units[tier] ** 3 === 0, `size 1/${Math.round(1 / SIZES[tier])} removes ${units[tier]}/64 cubes`, { gone, each: units[tier] ** 3, displays: shows(d, b).length }); check(shows(d, b).every((e) => Math.abs(e.getRotation().y) < 0.01), "its pieces are not turned", shows(d, b).map((e) => e.getRotation()));
      check(near(crumbs(p)["minecraft:stone"], gone, 0.5), "the crumbs match what was removed", crumbs(p)); p.disconnect();
    }
  },
  async wholeBlock(d) {
    const { p, b } = await tiny(d, 30, 6), corners = []; for (const y of [0.75, 0.25]) for (const z of [4, 4.5]) for (const x of [0.25, 0.75]) corners.push({ x: 30 + x, y: Y + y, z });
    p.breakBlock(b); for (const c of corners) { await aim(p, c); await wait(12); }
    const done = await until(() => d.getBlock(b).isAir, 40); p.stopBreakingBlock(); await wait(6);
    check(!!done, "eight half cubes make the whole block vanish", remains(d.getBlock(b))); check(shows(d, b).length === 0, "no display is left behind", shows(d, b).length);
    check(has(p, d, "minecraft:cobblestone") === 1 && !crumbs(p)["minecraft:stone"], "and give exactly one block", [has(p, d, "minecraft:cobblestone"), crumbs(p)]); p.disconnect();
  },
  async orientation(d) { // the hole in the collision is where the voxel was
    for (const [name, ux, uz] of [["north-west", 0, 0], ["south-east", 48, 48], ["north-east", 48, 0], ["south-west", 0, 48]]) {
      const b = d.getBlock({ x: 60, y: Y, z: 4 }); b.setType("stone"); const { carveBlock } = await import("../carve/carve.js"); for (let y = 0; y < 64; y += 16) carveBlock(b, { x: ux, y, z: uz }, 16); await wait(2);
      const probe = d.spawnEntity("minecraft:silverfish", { x: 60 + (ux + 8) / 64, y: Y + 1.3, z: 4 + (uz + 8) / 64 }); probe.triggerEvent(`${NS}:size_4`); probe.addEffect("slowness", 60, { amplifier: 255 }); /* it must fall, not walk */ await wait(16); const inside = probe.location.y - Y; probe.remove();
      const other = d.spawnEntity("minecraft:silverfish", { x: 60 + (56 - ux) / 64, y: Y + 1.3, z: 4 + (56 - uz) / 64 }); other.triggerEvent(`${NS}:size_4`); other.addEffect("slowness", 60, { amplifier: 255 }); await wait(16); const above = other.location.y - Y; other.remove();
      check(inside < 0.9 && above > 0.95, `the ${name} hole is really there`, { inside, above }); remove(d.getBlock(b.location)); await wait(1);
    }
  },
  async others(d) {
    const { p, b } = await tiny(d, 70, 4, "chest", "minecraft:netherite_axe"); p.breakBlock(b); await until(() => d.getBlock(b).isAir, 200); p.stopBreakingBlock(); check(d.getBlock(b).isAir, "a chest still breaks whole", d.getBlock(b).typeId); p.disconnect();
    const c = await tiny(d, 74, 4, "bedrock"); c.p.breakBlock(c.b); await wait(30); c.p.stopBreakingBlock(); check(d.getBlock(c.b).typeId === "minecraft:bedrock", "bedrock resists"); c.p.disconnect();
    const n = await tiny(d, 78, 5); n.p.breakBlock(n.b); await until(() => d.getBlock(n.b).typeId === CARVED, 60); n.p.stopBreakingBlock(); setTier(n.p, 7); await wait(10); const left = remains(d.getBlock(n.b)).volume; n.p.breakBlock(n.b); await until(() => d.getBlock(n.b).isAir, 200); n.p.stopBreakingBlock(); await wait(5);
    check(d.getBlock(n.b).isAir && shows(d, n.b).length === 0, "a normal player breaks what is left", shows(d, n.b).length); check(has(n.p, d, "minecraft:cobblestone") === 1, "and the two parts add up to one block", [left, crumbs(n.p), has(n.p, d, "minecraft:cobblestone")]); n.p.disconnect();
  },
};
