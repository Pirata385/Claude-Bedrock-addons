// Every dome of the world: where its content came from, where it lives and where the dome is now.
import { world } from "@minecraft/server";
import { NS, key } from "../core.js";

/** @typedef {{x: number, y: number, z: number}} Pos
 * @typedef {{ id: string, slot: number, depth: number, state: "placed" | "item", from: Pos & { dim: string }, at: Pos & { dim: string } }} Dome */
/** @type {Map<string, Dome>} */
export const domes = new Map();
const PREFIX = `${NS}:dome:`;

world.afterEvents.worldLoad.subscribe(() => {
  for (const name of world.getDynamicPropertyIds()) if (name.startsWith(PREFIX)) { const d = JSON.parse(String(world.getDynamicProperty(name))); domes.set(d.id, d); }
});
export function save(dome) { domes.set(dome.id, dome); world.setDynamicProperty(PREFIX + dome.id, JSON.stringify(dome)); }
export function forget(dome) { domes.delete(dome.id); world.setDynamicProperty(PREFIX + dome.id, undefined); }

const reserved = new Set();
/** Smallest free interior. It stays reserved until `release`. */
export function reserveSlot() {
  const used = new Set([...domes.values()].map((d) => d.slot));
  let slot = 0;
  while (used.has(slot) || reserved.has(slot)) slot++;
  reserved.add(slot);
  return slot;
}
export const release = (slot) => reserved.delete(slot);
export const newId = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;

export const domeAt = (dimension, pos) => { const k = key(pos); for (const d of domes.values()) if (d.state === "placed" && d.at.dim === dimension.id && key(d.at) === k) return d; return undefined; };
export const domeOfSlot = (slot) => { for (const d of domes.values()) if (d.slot === slot) return d; return undefined; };
