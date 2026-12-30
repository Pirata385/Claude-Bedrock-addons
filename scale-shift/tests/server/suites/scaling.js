import { bot, check, near, note, until, wait, Y } from "./kit.js";
import { SIZES } from "../core.js";
import { changeSize, setTier, stepUp, tierOf } from "../scaling/player.js";
import { mobOffset, setMobOffset } from "../scaling/mobs.js";
import { useLens } from "../scaling/lens.js";
import { ItemStack } from "@minecraft/server";

const height = (e) => e.getAABB().extent.y * 2;
export const cases = {
  async everySize(d) {
    const p = await bot("sizes", 0.5, 0.5);
    for (let i = 0; i < SIZES.length; i++) { setTier(p, i); await wait(3); check(near(height(p), 1.8 * SIZES[i], 0.02 * SIZES[i] + 0.001), `player hitbox at ${SIZES[i]}`, height(p)); }
    setTier(p, 7); await wait(3); check(near(p.getComponent("minecraft:movement").currentValue, 0.1, 0.001), "normal speed is restored", p.getComponent("minecraft:movement").currentValue);
    p.disconnect();
  },
  async lensSteps(d) {
    const p = await bot("lens", 10.5, 10.5); p.lookAtLocation({ x: 10.5, y: Y + 30, z: 12 }); await wait(4);
    const use = async (id) => { useLens(p, new ItemStack(id)); await wait(8); };
    await use("scaleshift:enlarging_lens"); check(tierOf(p) === 8, "one use grows one step", tierOf(p));
    for (let i = 0; i < 9; i++) await use("scaleshift:reducing_lens"); check(tierOf(p) === 0, "shrinks down to 1/100 and stops", tierOf(p));
    for (let i = 0; i < 12; i++) await use("scaleshift:enlarging_lens"); check(tierOf(p) === 11, "grows up to 16 and stops", [tierOf(p), p.location]);
    p.disconnect();
  },
  async noRoom(d) {
    d.runCommand(`fill 28 ${Y} 28 34 ${Y + 6} 34 stone`); d.runCommand(`fill 31 ${Y + 1} 31 31 ${Y + 2} 31 air`);
    const p = await bot("room", 31.5, 31.5, "Survival", Y + 1); changeSize(p, 1); await wait(3);
    check(tierOf(p) === 7, "refuses to grow inside a small room", tierOf(p)); changeSize(p, -1); await wait(3); check(tierOf(p) === 6, "can still shrink there"); p.disconnect();
  },
  async mobs(d) {
    for (const [id, tall] of [["cow", 1.3], ["creeper", 1.8], ["villager_v2", 1.9], ["wither_skeleton", 2.4 * 1.2], ["warden", 2.9], ["cat", 0.56], ["salmon", 0.5], ["rabbit", 0.6], ["pufferfish", 0.96]]) {
      const m = d.spawnEntity(`minecraft:${id}`, { x: -20.5, y: Y, z: -20.5 }); await wait(2); const base = height(m), scales = {};
      for (const o of [-7, -4, -1, 2, 4]) { setMobOffset(m, o); await wait(2); scales[o] = +(height(m) / base).toFixed(4); }
      setMobOffset(m, 0); await wait(2);
      check(near(scales[-4], 1 / 16, 0.02) && near(scales[2], 4, 1.1) && scales[4] > 10 && near(height(m), base, 0.02) && mobOffset(m) === 0, `${id} scales and goes back`, { base: +base.toFixed(2), scales }); m.remove();
    }
    const calf = d.spawnEntity("minecraft:cow", { x: -20.5, y: Y, z: -20.5 }, { spawnEvent: "minecraft:entity_born" }); await wait(2); const b = height(calf); setMobOffset(calf, 1); await wait(2);
    check(near(height(calf) / b, 2, 0.05), "babies keep their proportion", [b, height(calf)]);
    setMobOffset(calf, 4); await wait(2); setMobOffset(calf, 0); await wait(3); check(near(height(calf), b, 0.01) && calf.hasComponent("minecraft:is_baby"), "a baby goes back to baby size", [b, height(calf)]); calf.remove();
  },
  async stepUp(d) {
    d.runCommand(`fill -40 ${Y} 20 -8 ${Y + 2} 40 stone`);
    const p = await bot("steps", -24.5, 6.5); setTier(p, 10); await wait(5); p.lookAtLocation({ x: -24.5, y: Y + 13, z: 60 }); await wait(2);
    p.moveRelative(0, 1, 1); let top = Y; await wait(2); // Simulated players report no input vector, so it is given here.
    for (let i = 0; i < 80; i++) { await wait(1); const y = p.location.y; stepUp(p, 8, { x: 0, y: 1 }); if (p.location.y > y + 0.5) p.moveRelative(0, 1, 1); top = Math.max(top, p.location.y); } p.stopMoving();
    check(near(top, Y + 3, 0.1) && p.location.z > 22, "an 8x giant walks onto a 3 block step", [top - Y, p.location.z]); p.disconnect();
    d.runCommand(`fill -40 ${Y} 20 -8 ${Y + 2} 40 air`);
  },
  async tinyBody(d) {
    d.runCommand(`fill 40 ${Y} 40 46 ${Y + 2} 46 stone`); d.runCommand(`fill 43 ${Y} 38 43 ${Y} 46 air`);
    const p = await bot("tiny", 43.5, 38.5); setTier(p, 3); await wait(3); p.teleport({ x: 43.5, y: Y, z: 43.5 }); const hp = p.getComponent("minecraft:health").currentValue; await wait(45);
    check(p.getComponent("minecraft:health").currentValue === hp, "no suffocation in a one block tall gap", [hp, p.getComponent("minecraft:health").currentValue]); p.disconnect();
  },
};
