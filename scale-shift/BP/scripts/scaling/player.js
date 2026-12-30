import { EntityDamageCause, InputPermissionCategory, MolangVariableMap, system, world } from "@minecraft/server";
import { DOME_TIER, LABELS, NORMAL, NS, SIZES, boxFree, clamp, everyPlayer, guard, inPocket, tell } from "../core.js";
import { applyCamera, forgetCamera } from "./camera.js";

const JUMP = { 8: 1, 9: 4, 10: 8, 11: 12 }; // jump boost level of each giant size
const state = new Map();
const hooks = { leaveDome: undefined };
export const setLeaveDome = (action) => { hooks.leaveDome = action; };

/** Real size of a player, as an index of SIZES. */
export const tierOf = (player) => clamp(Number(player.getDynamicProperty(`${NS}:tier`) ?? NORMAL), 0, SIZES.length - 1);
/** Size relative to the blocks around: everything inside a dome is 16 times smaller. */
export const localTier = (player) => (inPocket(player) ? Math.min(NORMAL, tierOf(player) + 4) : tierOf(player));
export const localScale = (player) => SIZES[localTier(player)];
export const eyeOf = (player) => { const l = player.location; return { x: l.x, y: l.y + (player.isSneaking ? 1.4 : 1.62) * localScale(player), z: l.z }; };

/** Puts the current size into effect: hitbox, speed and camera. */
export function refresh(player) {
  const tier = localTier(player), old = state.get(player.id);
  if (tier !== NORMAL || (old ?? NORMAL) !== NORMAL || player.getDynamicProperty(`${NS}:tier`) !== undefined) player.triggerEvent(`${NS}:size_${tier}`);
  state.set(player.id, tier);
  if (tier <= NORMAL && old > NORMAL) player.removeEffect("jump_boost");
  applyCamera(player, tier);
}
export function setTier(player, tier) { player.setDynamicProperty(`${NS}:tier`, tier); refresh(player); }

/** Finds where a player of that size fits, close to where they are. */
export function findRoom(player, scale) {
  const { x, y, z } = player.location, w = 0.3 * scale, h = 1.8 * scale, e = 0.001, lift = [0];
  for (let i = 1; i <= Math.max(1, Math.floor(scale * 0.6)); i++) lift.push(Math.floor(y) + i - y);
  for (const up of lift) for (const [dx, dz] of [[0, 0], [w, 0], [-w, 0], [0, w], [0, -w], [w, w], [-w, w], [w, -w], [-w, -w]]) {
    const p = { x: x + dx, y: y + up, z: z + dz };
    if (boxFree(player.dimension, { x: p.x - w + e, y: p.y + e, z: p.z - w + e }, { x: p.x + w - e, y: p.y + h - e, z: p.z + w - e })) return p;
  }
  return undefined;
}

export function changeSize(player, direction) {
  const from = tierOf(player), tier = from + direction;
  if (tier < 0 || tier >= SIZES.length) return tell(player, tier < 0 ? "lens.min" : "lens.max");
  if (inPocket(player) && tier > DOME_TIER) {
    if (!hooks.leaveDome?.(player)) return tell(player, "lens.no_room");
  } else if (direction > 0) {
    const scale = SIZES[inPocket(player) ? tier + 4 : tier], room = findRoom(player, scale);
    if (!room) return tell(player, "lens.no_room");
    if (Math.hypot(room.x - player.location.x, room.y - player.location.y, room.z - player.location.z) > 0.01) player.teleport(room);
  }
  setTier(player, tier);
  tell(player, "lens.size", LABELS[tier]);
  sizeEffect(player, localScale(player), direction);
}

export function sizeEffect(entity, scale, direction, particle = "puff") {
  const l = entity.location, vars = particleVars({ size: Math.max(0.15, scale), way: direction });
  entity.dimension.spawnParticle(`${NS}:${particle}`, { x: l.x, y: l.y + 0.9 * scale, z: l.z }, vars);
  entity.dimension.playSound(direction > 0 ? "beacon.power" : "beacon.deactivate", l, { pitch: clamp(1.6 - Math.log2(scale) * 0.12, 0.6, 2), volume: 0.7 });
}
/** Shows outline dots to one player, leaving out those beyond the world. */
export function drawOutline(player, points, values) {
  const vars = particleVars(values), { min, max } = player.dimension.heightRange;
  for (const p of points) if (p.y >= min && p.y < max && player.dimension.isChunkLoaded(p)) player.spawnParticle(`${NS}:outline`, p, vars);
}
export function particleVars(values) {
  const v = new MolangVariableMap();
  for (const [k, n] of Object.entries(values)) v.setFloat(`variable.${k}`, n);
  return v;
}

world.afterEvents.playerSpawn.subscribe(({ player }) => system.run(() => player.isValid && guard("spawn", () => refresh(player))));
world.afterEvents.playerDimensionChange.subscribe(({ player }) => system.run(() => player.isValid && guard("dimension", () => refresh(player))));
world.afterEvents.playerLeave.subscribe(({ playerId }) => { state.delete(playerId); forgetCamera(playerId); moved.delete(playerId); });

// Giants take fall damage in proportion to their height.
world.beforeEvents.entityHurt.subscribe((e) => {
  if (e.damageSource.cause !== EntityDamageCause.fall || e.hurtEntity.typeId !== "minecraft:player") return;
  const tier = localTier(e.hurtEntity);
  if (tier <= NORMAL) return;
  const scale = SIZES[tier], distance = e.damage + 3 + JUMP[tier] + 1, damage = Math.floor((distance - 3 * scale) / scale);
  if (damage <= 0) e.cancel = true; else e.damage = damage;
});

// Giants step over whatever is lower than their knees. Bedrock only climbs half blocks by itself.
const moved = new Map();
export function stepUp(player, scale, input = player.inputInfo.getMovementVector()) {
  const last = moved.get(player.id), l = player.location;
  moved.set(player.id, l);
  const push = Math.hypot(input.x, input.y);
  if (push < 0.2 || !last || Math.hypot(l.x - last.x, l.z - last.z) > 0.03 * Math.sqrt(scale) || !player.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement)) return;
  const yaw = (player.getRotation().y * Math.PI) / 180, ix = input.x / push, iy = input.y / push;
  const dir = { x: ix * Math.cos(yaw) - iy * Math.sin(yaw), z: ix * Math.sin(yaw) + iy * Math.cos(yaw) }, w = 0.3 * scale - 0.01, h = 1.8 * scale;
  const fits = (p) => boxFree(player.dimension, { x: p.x - w, y: p.y + 0.001, z: p.z - w }, { x: p.x + w, y: p.y + h, z: p.z + w }), x = l.x + dir.x * 0.35, z = l.z + dir.z * 0.35;
  if (!player.isOnGround || fits({ x, y: l.y, z })) return;
  for (let i = 1; i <= Math.floor(scale * 0.6); i++) {
    const p = { x, y: Math.floor(l.y + 0.001) + i, z };
    if (!fits(p)) continue;
    player.teleport(p); moved.set(player.id, p);
    return;
  }
}
let clock = 0;
system.runInterval(() => {
  clock++;
  for (const p of everyPlayer()) {
    const tier = state.get(p.id) ?? NORMAL;
    if (tier <= NORMAL) continue;
    guard("giant", () => {
      if (clock % 2 === 0) stepUp(p, SIZES[tier]);
      if (clock % 100 === 0 || !p.getEffect("jump_boost")) p.addEffect("jump_boost", 260, { amplifier: JUMP[tier], showParticles: false });
    });
  }
});
