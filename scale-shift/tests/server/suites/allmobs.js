import { check, note, wait, Y } from "./kit.js";
import { NS } from "../core.js";
import { MOBS, NATURAL, PUPPETS } from "../generated/blocks.js";
import { dress } from "../dome/view.js";
import { setMobOffset } from "../scaling/mobs.js";
// Old villagers turn into new ones by themselves, and the game never resizes the box of a shulker.
const CHANGES = new Set(["villager", "zombie_villager", "shulker"]);
const height = (e) => e.getAABB().extent.y * 2;
/** Vanilla events that create each special size. */
const BORN = [["armadillo", "minecraft:spawn_baby"], ["axolotl", "minecraft:entity_born"], ["bee", "minecraft:entity_born"], ["camel", "minecraft:entity_born"], ["cat", "minecraft:spawn_wild_baby"], ["cat", "minecraft:spawn_wild_adult"], ["chicken", "minecraft:entity_born"], ["cow", "minecraft:entity_born"], ["dolphin", "minecraft:entity_born"], ["donkey", "minecraft:entity_born"], ["drowned", "minecraft:as_baby_jockey"], ["fox", "minecraft:entity_born"], ["glow_squid", "minecraft:entity_born"], ["goat", "minecraft:entity_born"], ["happy_ghast", "minecraft:spawn_baby"], ["hoglin", "spawn_baby"], ["horse", "minecraft:entity_born"], ["husk", "minecraft:as_baby_jockey"], ["llama", "minecraft:entity_born"], ["mooshroom", "minecraft:entity_born"], ["mule", "minecraft:entity_born"], ["ocelot", "minecraft:entity_born_wild"], ["ocelot", "minecraft:ageable_grow_up"], ["panda", "minecraft:entity_born"], ["pig", "minecraft:entity_born"], ["piglin", "spawn_baby"], ["polar_bear", "minecraft:entity_born"], ["rabbit", "minecraft:entity_spawned"], ["rabbit", "grow_up"], ["salmon", "minecraft:entity_spawned"], ["sheep", "spawn_baby"], ["skeleton_horse", "minecraft:entity_born"], ["sniffer", "minecraft:entity_born"], ["squid", "minecraft:entity_born"], ["strider", "spawn_baby"], ["trader_llama", "minecraft:entity_born"], ["turtle", "minecraft:entity_born"], ["villager_v2", "minecraft:entity_transformed"], ["wolf", "minecraft:spawn_wild_baby"], ["zoglin", "minecraft:as_baby"], ["zombie", "minecraft:as_baby_jockey"], ["zombie_horse", "minecraft:entity_born"], ["zombie_pigman", "minecraft:as_baby"], ["zombie_villager_v2", "minecraft:entity_spawned"]];
export const cases = {
  async every(d) {
    d.runCommand("difficulty normal"); const bad = [], sizes = [];
    for (let i = 0; i < MOBS.length; i += 10) {
      const group = MOBS.slice(i, i + 10).filter((n) => !CHANGES.has(n)).map((name, k) => { try { return { name, e: d.spawnEntity(`minecraft:${name}`, { x: -30.5 + 6 * k, y: Y + 1, z: 20.5 }) }; } catch (e) { bad.push(`${name}: ${e}`); return undefined; } }).filter(Boolean);
      await wait(2);
      for (const g of group) { try { g.base = height(g.e); if (PUPPETS.includes(g.name)) { const doll = d.spawnEntity(`${NS}:mini_${g.name}`, { x: 0, y: Y + 3, z: 30 }); dress(g.e, doll); doll.remove(); } setMobOffset(g.e, -2); } catch (e) { bad.push(`${g.name}: ${e}`); } }
      await wait(2);
      for (const g of group) if (g.e.isValid) { g.small = height(g.e); setMobOffset(g.e, 0); }
      await wait(3);
      for (const g of group) if (g.e.isValid) { const r = g.small / g.base, back = height(g.e) / g.base; if (r < 0.17 || r > 0.37 || Math.abs(back - 1) > 0.05) sizes.push([g.name, +g.base.toFixed(2), +r.toFixed(3), +back.toFixed(3)]); g.e.remove(); } else bad.push(`${g.name}: gone`);
    }
    check(bad.length === 0, "every mob spawns, scales and has a look-alike", bad); check(sizes.length === 0, "every mob shrinks to 1/4 and returns to its own size", sizes);
  },
  async babies(d) { // every vanilla size group, such as babies, survives a round trip
    const bad = [], seen = new Set();
    for (const [name, event] of BORN) {
      const e = d.spawnEntity(`minecraft:${name}`, { x: 0.5, y: Y + 1, z: 20.5 }, { spawnEvent: event }); await wait(1); const scale = e.getComponent("minecraft:scale")?.value ?? 1, base = height(e); setMobOffset(e, 2); await wait(1); const big = height(e); setMobOffset(e, 0); await wait(2);
      const after = e.getComponent("minecraft:scale")?.value ?? 1; if (NATURAL[name].some((v) => Math.abs(v - scale * 1000) < 1)) seen.add(name); if (Math.abs(height(e) / base - 1) > 0.05 || Math.abs(after - scale) > 0.001 || big / base < 2) bad.push([name, event, scale, after, base, big, height(e)]); e.remove();
    }
    check(bad.length === 0, "every special size survives a round trip", bad); note("kinds that appeared with a size of their own", seen.size, "of", Object.keys(NATURAL).length - 2, Object.keys(NATURAL).filter((n) => !seen.has(n)));
  },
};
