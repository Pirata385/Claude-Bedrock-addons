import { aim, bot, check, near, note, until, wait, Y } from "./kit.js";
import { ItemStack } from "@minecraft/server";
import { NS } from "../core.js";
import { LIFE, fire, holes, openHole, reload } from "../blackhole/blackhole.js";
import { mobOffset } from "../scaling/mobs.js";
import { domes } from "../dome/registry.js";
import { carveBlock } from "../carve/carve.js";

const solid = (d, c, r) => { let n = 0; for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) { const b = d.getBlock({ x: c.x + x, y: c.y + y, z: c.z + z }); if (b && !b.isAir && b.typeId !== "minecraft:bedrock") n++; } return n; };
const ours = (d) => d.getEntities({ families: [`${NS}_display`] }).map((e) => e.typeId);
export const cases = {
  async cycle(d) {
    const c = { x: 0, y: Y + 8, z: 0 }, at = { x: 0.5, y: Y + 8.5, z: 0.5 }; d.runCommand(`fill -9 ${Y} -9 9 ${Y + 14} 9 stone`); d.runCommand(`fill -2 ${Y + 6} -2 2 ${Y + 10} 2 air`);
    d.getBlock({ x: 3, y: Y + 8, z: 0 }).setType("bedrock"); d.getBlock({ x: 0, y: Y + 8, z: 4 }).setType("chest"); d.getBlock({ x: 0, y: Y + 8, z: 4 }).getComponent("minecraft:inventory").container.setItem(0, new ItemStack("minecraft:diamond", 64)); d.getBlock({ x: -4, y: Y + 8, z: 0 }).setType(`${NS}:miniaturizer`); carveBlock(d.getBlock({ x: 0, y: Y + 8, z: -4 }), { x: 0, y: 0, z: 0 }, 32); await wait(3);
    const full = solid(d, c, 7), h = openHole(d, at), track = []; let most = 0, slow = 0, last = Date.now();
    for (let t = 0; t < LIFE + 20; t++) { await wait(1); const now = Date.now(); slow = Math.max(slow, now - last); last = now; most = Math.max(most, h.debris.length); if (t % 50 === 49) track.push(full - solid(d, c, 7)); last = Date.now(); }
    check(track[1] > 0 && track.every((v, i) => !i || v > track[i - 1] || v === track[track.length - 1]), "blocks go gradually", track); check(track[3] > 700, "leaving a crater", { eaten: h.eaten, left: solid(d, c, 7), full }); note("largest gap between ticks, ms", slow, "debris", most);
    check(d.getBlock({ x: 3, y: Y + 8, z: 0 }).typeId === "minecraft:bedrock" && d.getBlock({ x: -4, y: Y + 8, z: 0 }).typeId === `${NS}:miniaturizer`, "bedrock and benches survive"); check(d.getEntities({ type: "minecraft:item" }).length === 0, "nothing was dropped", d.getEntities({ type: "minecraft:item" }).length); check(ours(d).length === 0 && holes.length === 0, "nothing is left after the implosion", [ours(d), holes.length]); check(solid(d, { x: 0, y: Y + 8, z: 0 }, 2) === 0, "the centre is empty");
    d.runCommand(`fill -9 ${Y} -9 9 ${Y + 14} 9 air`);
  },
  async creatures(d) {
    const at = { x: 40.5, y: Y + 3, z: 0.5 }, cows = [3, 6, 9].map((r) => d.spawnEntity("minecraft:cow", { x: 40.5 + r, y: Y, z: 0.5 })), far = d.spawnEntity("minecraft:cow", { x: 40.5 - 26, y: Y, z: 0.5 }); for (let i = 0; i < 5; i++) d.spawnItem(new ItemStack("minecraft:apple", 3), { x: 36.5, y: Y + 0.5, z: i });
    const dome = d.spawnItem(new ItemStack(`${NS}:packed_dome`), { x: 40.5, y: Y + 0.5, z: 4 }), p = await bot("victim", 48.5, 5.5), hp = p.getComponent("minecraft:health"), calm = await bot("maker", 45.5, -4.5, "Creative"); await wait(5);
    cows[2].addEffect("slowness", 100, { amplifier: 255 }); /* or it may stroll out of reach before the pull gets there */ const start = p.location, h = openHole(d, at); let small = 0, closest = 99, hurt = 20; const order = [];
    for (let t = 0; t < LIFE + 20; t++) { await wait(1); cows.forEach((c, i) => { if (c.isValid) small = Math.min(small, mobOffset(c)); else if (!order.includes(i)) { order.push(i); } }); if (p.isValid) { const l = p.location; closest = Math.min(closest, Math.hypot(l.x - at.x, l.y + 0.9 - at.y, l.z - at.z)); hurt = Math.min(hurt, hp.currentValue); } if (t === LIFE - 1) note("cows left", cows.filter((c) => c.isValid).map((c) => [c.location, mobOffset(c)])); }
    check(cows.every((c) => !c.isValid), "every cow is swallowed", [order, cows.map((c) => c.isValid && [c.location, mobOffset(c)])]); check(small < 0, "and shrinks on the way in", small); check(far.isValid && Math.abs(far.location.x - 14.5) < 9, "far away mobs are left alone", far.isValid && far.location); check(d.getEntities({ type: "minecraft:item" }).filter((e) => e.id !== dome.id).length === 0, "items are swallowed", d.getEntities({ type: "minecraft:item" }).length);
    check(dome.isValid, "packed domes are immune"); check(closest < 3, "players are pulled in", { from: start, closest }); check(hurt < 20, "and get hurt", hurt); check(calm.isValid && calm.getComponent("minecraft:health").currentValue === 20, "creative players are not hurt"); p.disconnect(); calm.disconnect(); far.remove(); dome.remove(); for (const c of cows) if (c.isValid) c.remove();
  },
  async cannon(d) {
    const p = await bot("gunner", -40.5, 0.5), item = new ItemStack(`${NS}:black_hole_cannon`); d.runCommand(`fill -48 ${Y} 14 -32 ${Y + 6} 15 stone`); p.getComponent("minecraft:inventory").container.setItem(0, item); p.selectedSlotIndex = 0; await wait(3); await aim(p, { x: -40.5, y: Y + 3, z: 14 });
    p.useItemInSlot(0); await wait(1); check(p.getItemCooldown(`${NS}_cannon`) > 300, "firing starts the cooldown", p.getItemCooldown(`${NS}_cannon`)); const seen = [], h = await until(() => { const s = d.getEntities({ type: `${NS}:singularity` })[0]; if (s) seen.push(+s.location.z.toFixed(1)); return holes[0]; }, 60); check(!!h && near(h.at.z, 13, 1), "the shot opens a black hole where it lands", [h?.at, seen]); p.stopUsingItem?.(); check(fire(p) === undefined, "no second shot while it cools down");
    if (h) { h.age = LIFE; await wait(20); } await aim(p, { x: -40.5, y: Y + 60, z: 20 }); reload(p); await wait(2); fire(p); const sky = await until(() => holes[0], 70); check(!!sky && sky.at.y > Y + 10, "a shot at the sky opens in mid-air", sky?.at); if (sky) { sky.age = LIFE; await wait(20); } check(ours(d).length === 0 && d.getEntities({ type: `${NS}:singularity` }).length === 0, "clean afterwards", ours(d)); p.disconnect();
  },
};
