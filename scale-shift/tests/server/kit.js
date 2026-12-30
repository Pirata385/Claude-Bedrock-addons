import { system, world } from "@minecraft/server";
import { spawnSimulatedPlayer } from "@minecraft/server-gametest";
import { eyeOf } from "../scaling/player.js";
export const Y = -60; // surface of the flat test world
export const over = () => world.getDimension("overworld");
export const wait = (n) => system.waitTicks(n);
let bad = 0, good = 0;
export const say = (t) => { for (let i = 0; i < t.length; i += 900) console.warn("T " + t.slice(i, i + 900)); };
export const note = (...a) => say("NOTE " + a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
export const check = (ok, name, info) => { ok ? good++ : bad++; say(`${ok ? "PASS" : "FAIL"} ${name}${info === undefined ? "" : " " + JSON.stringify(info)}`); };
export const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
export async function run(cases) {
  const d = over(); d.runCommand("gamerule domobspawning false"); d.runCommand("gamerule dodaylightcycle false"); d.runCommand("time set noon");
  d.runCommand("tickingarea add circle 0 0 0 4 test true"); await wait(20);
  for (const [name, fn] of Object.entries(cases)) { const t = Date.now(); try { await fn(d); } catch (e) { check(false, `${name} threw`, `${e} ${e?.stack ?? ""}`); } note(`${name}: ${Date.now() - t} ms`); }
  say(`RESULT ${good} passed, ${bad} failed`); say("ALLDONE");
}
export async function bot(name, x, z, mode = "Survival", y = Y) { const p = spawnSimulatedPlayer({ dimension: over(), x, y, z }, name, mode); await wait(6); return p; }
export async function until(fn, ticks = 100) { for (let i = 0; i < ticks; i++) { const v = fn(); if (v) return v; await wait(1); } return undefined; }
/** Points a simulated player of any size at an exact place. */
export async function aim(p, target) { const e = eyeOf(p), h = p.getHeadLocation(), d = { x: target.x - e.x, y: target.y - e.y, z: target.z - e.z }, n = 50 / Math.hypot(d.x, d.y, d.z); p.lookAtLocation({ x: h.x + d.x * n, y: h.y + d.y * n, z: h.z + d.z * n }); await wait(4); }
