// Black Hole Cannon: ten seconds of growing pull that swallows blocks, items and mobs, then an implosion.
import { EasingType, EntityDamageCause, GameMode, system, world } from "@minecraft/server";
import { NORMAL, NS, SIZES, add, clamp, everyPlayer, floor, getBlock, guard, isCreative, length, sub, times, unbreakable } from "../core.js";
import { CARVED, canCarve, read, remove, textureOf } from "../carve/carve.js";
import { put, take } from "../displays.js";
import { canScale, mobOffset, setMobOffset } from "../scaling/mobs.js";
import { eyeOf, localScale, particleVars } from "../scaling/player.js";

export const LIFE = 200;
const COLLAPSE = 14, PULL = 14, EAT = 6.5, HORIZON = 1.4, QUAD = 1 / 0.165, PER_TICK = 16, DEBRIS = 24, MOST = 4, VIEW = 40, FOG = 22;
const SHOT = `${NS}:singularity`, HOLE = `${NS}:black_hole`, COOLDOWN = `${NS}_cannon`, FOG_NAME = `${NS}_hole`;
const BOSS = new Set(["minecraft:wither", "minecraft:ender_dragon", "minecraft:warden", "minecraft:elder_guardian"]), IMMUNE = new Set([`${NS}:packed_dome`]);

/** Blocks around the centre, from near to far, with a ragged edge. */
const ORDER = [];
for (let x = -7; x <= 7; x++) for (let y = -7; y <= 7; y++) for (let z = -7; z <= 7; z++) {
  const reach = Math.hypot(x, y, z) + (Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1) * 1.3 - 0.4;
  if (reach <= EAT) ORDER.push({ x, y, z, reach });
}
ORDER.sort((a, b) => a.reach - b.reach);
const ease = (t) => 1 - (1 - t) ** 2;
/** @type {Hole[]} */
export const holes = [];

export class Hole {
  age = 0; next = 0; debris = []; shrunk = new Map(); eaten = { blocks: 0, entities: 0 };
  constructor(dimension, at) { this.dimension = dimension; this.at = at; this.block = floor(at); this.body = put(dimension, HOLE, at); this.body.setProperty(`${NS}:size`, 0.05); }
  /** Radius of the black sphere, how far it pulls, and how hard, all growing with time. */
  get closing() { return clamp((this.age - LIFE) / COLLAPSE, 0, 1); }
  get horizon() { return (0.25 + (HORIZON - 0.25) * ease(Math.min(1, this.age / 150))) * (1 - this.closing) * (1 + 0.04 * Math.sin(this.age * 0.6)); }
  get pull() { return 6 + (PULL - 6) * Math.min(1, this.age / 90); }
  get power() { return 0.45 + 0.55 * Math.min(1, this.age / LIFE) + this.closing * 1.2; }

  tick() {
    this.age++;
    if (this.age > LIFE + COLLAPSE) return this.implode();
    this.body.setProperty(`${NS}:size`, clamp(this.horizon * QUAD, 0, 16));
    this.eat(); this.fly();
    if (this.age % 2 === 0) this.attract();
    this.effects();
    return undefined;
  }
  eat() {
    const reach = EAT * clamp(this.age / LIFE, 0, 1) ** 0.8;
    for (let work = 0, looked = 0; this.next < ORDER.length && ORDER[this.next].reach <= reach && work < PER_TICK && looked < 80; this.next++, looked++) {
      const block = getBlock(this.dimension, add(this.block, ORDER[this.next]));
      if (!block || block.isAir || unbreakable(block.typeId)) continue;
      this.swallow(block); work++;
    }
  }
  swallow(block) {
    const type = block.typeId === CARVED ? read(block)?.type : block.typeId, centre = add(block.location, { x: 0.5, y: 0.5, z: 0.5 });
    block.getComponent("minecraft:inventory")?.container?.clearAll();
    if (block.typeId === CARVED) remove(block); else block.setType("minecraft:air");
    this.eaten.blocks++;
    if (this.debris.length >= DEBRIS || !canCarve(type)) return;
    const from = sub(centre, this.at), entity = put(this.dimension, `${NS}:debris`, { x: centre.x, y: centre.y - 0.5, z: centre.z });
    entity.setProperty(`${NS}:tex`, textureOf(type));
    this.debris.push({ entity, radius: Math.hypot(from.x, from.z), height: from.y, angle: Math.atan2(from.z, from.x), age: 0, life: 14 + 3 * length(from) });
  }
  /** Torn blocks spiral into the centre. */
  fly() {
    this.debris = this.debris.filter((d) => {
      const u = ++d.age / d.life, left = 1 - u ** 1.7;
      if (u >= 1 || !d.entity.isValid) { take(d.entity); return false; }
      const angle = d.angle + 3.6 * u ** 1.5, r = d.radius * left, size = clamp(left * 1.05, 0.05, 1);
      d.entity.setProperty(`${NS}:size`, size);
      d.entity.teleport({ x: this.at.x + Math.cos(angle) * r, y: this.at.y + d.height * left - size / 2, z: this.at.z + Math.sin(angle) * r }, { rotation: { x: 0, y: (angle * 180) / Math.PI } });
      return true;
    });
  }
  attract() {
    const { pull, power, horizon } = this;
    for (const e of this.dimension.getEntities({ location: this.at, maxDistance: pull + 1, excludeFamilies: [`${NS}_display`] })) guard("pull", () => {
      const player = /** @type {import("@minecraft/server").Player} */ (e.typeId === "minecraft:player" ? e : undefined), box = e.getAABB(), to = sub(this.at, box.center), distance = Math.max(0.05, length(to));
      if (distance > pull || player?.getGameMode() === GameMode.Spectator) return;
      const bag = e.getComponent("minecraft:item"), boss = BOSS.has(e.typeId);
      if (bag && IMMUNE.has(bag.itemStack.typeId)) return;
      const closest = distance - Math.min(2, box.extent.x), touch = horizon + 0.35;
      if (closest < touch) {
        if (player || boss) { if (this.age % 10 === 0 && !(player && isCreative(player))) e.applyDamage(boss ? 6 : 4, { cause: EntityDamageCause.magic }); } else { this.shrunk.delete(e.id); this.eaten.entities++; e.remove(); return; }
      } else if (!player && !boss && canScale(e)) this.stretch(e, closest - touch);
      if (!player && !bag && this.age % 10 === 0) e.addEffect("slowness", 15, { amplifier: 4, showParticles: false }); // nothing walks away from it
      const near = 1 - distance / pull, speed = (0.2 + 0.7 * near ** 1.3) * power, inward = times(to, speed / distance), side = { x: -to.z, y: 0, z: to.x }, around = length(side) || 1;
      const v = e.getVelocity(), wish = { x: inward.x + (side.x / around) * speed * 0.7, y: inward.y + 0.1 * near, z: inward.z + (side.z / around) * speed * 0.7 }, grip = player ? 0.22 : 0.4;
      const push = { x: (wish.x - v.x) * grip, y: (wish.y - v.y) * grip + 0.05 + (e.isOnGround ? 0.1 * near : 0), z: (wish.z - v.z) * grip };
      if (!player?.isSneaking || near > 0.5) e.applyImpulse(push); // sneaking holds your ground while you are far
    });
  }
  /** Mobs shrink as they approach the horizon. */
  stretch(mob, gap) {
    if (gap > 2.6) return;
    if (!this.shrunk.has(mob.id)) this.shrunk.set(mob.id, { mob, offset: mobOffset(mob) });
    const { offset } = this.shrunk.get(mob.id), wanted = Math.max(-NORMAL, offset - Math.ceil((1 - gap / 2.6) * 4));
    if (wanted < mobOffset(mob)) setMobOffset(mob, wanted);
  }
  effects() {
    const { age, at, dimension, horizon, pull, power } = this, show = (name, radius) => dimension.spawnParticle(`${NS}:${name}`, at, particleVars({ radius }));
    if (age % 3 === 0) show("infall", pull * 0.8);
    if (age % 6 === 0) show("halo", horizon * 3.4);
    if (age % 9 === 0) show("warp", horizon * 5.5);
    if (age === 1) dimension.playSound("respawn_anchor.deplete", at, { volume: 4, pitch: 0.5 });
    if (age % 30 === 1) dimension.playSound("portal.portal", at, { volume: 2 + power, pitch: 0.5 + 0.3 * power });
    if (age % 20 === 10) dimension.playSound("beacon.ambient", at, { volume: 3, pitch: 0.5 });
    if (age === LIFE) dimension.playSound("mob.warden.sonic_charge", at, { volume: 4, pitch: 0.7 });
  }
  implode() {
    const { at, dimension } = this, show = (name, radius) => dimension.spawnParticle(`${NS}:${name}`, at, particleVars({ radius }));
    show("flash", 9); show("shockwave", PULL * 1.3); show("halo", 8);
    dimension.playSound("random.explode", at, { volume: 6, pitch: 0.5 }); dimension.playSound("mob.warden.sonic_boom", at, { volume: 5, pitch: 0.7 });
    this.close();
    for (const e of dimension.getEntities({ location: at, maxDistance: PULL, excludeFamilies: [`${NS}_display`] })) guard("shockwave", () => {
      const away = sub(e.getAABB().center, at), distance = Math.max(0.3, length(away)), force = 1 - distance / (PULL + 2), flat = Math.hypot(away.x, away.z) || 1, player = e.typeId === "minecraft:player";
      if (e.hasComponent("minecraft:item")) { e.applyImpulse(times(away, (0.5 * force) / distance)); return; }
      if (e.hasComponent("minecraft:health") && !(player && isCreative(/** @type {any} */ (e)))) e.applyDamage(Math.ceil(12 * force), { cause: EntityDamageCause.blockExplosion });
      if (e.isValid) e.applyKnockback({ x: (away.x / flat) * 2.6 * force, z: (away.z / flat) * 2.6 * force }, 0.55 * force);
    });
  }
  /** Removes everything the black hole created and gives back the size of whoever escaped. */
  close() {
    this.closed = true; take(this.body);
    for (const d of this.debris) take(d.entity);
    this.debris = [];
    for (const { mob, offset } of this.shrunk.values()) if (mob.isValid) guard("size back", () => setMobOffset(mob, offset));
    this.shrunk.clear();
  }
}

export function openHole(dimension, at) {
  while (holes.length >= MOST) holes.shift().close();
  const hole = new Hole(dimension, at); holes.push(hole);
  return hole;
}

// ------------------------------------------------------------------ what players see
const bent = new Set(), misty = new Set();
function mist(player, on) {
  if (on === misty.has(player.id)) return;
  player.runCommand(on ? `fog @s push ${NS}:event_horizon ${FOG_NAME}` : `fog @s remove ${FOG_NAME}`);
  if (on) misty.add(player.id); else misty.delete(player.id);
}
function distort(player) {
  let best = 0, hole;
  for (const h of holes) if (h.dimension.id === player.dimension.id) { const s = 1 - length(sub(player.location, h.at)) / VIEW; if (s > best) { best = s; hole = h; } }
  if (hole && best > 1 - FOG / VIEW) mist(player, true); else if (!hole || best < 1 - (FOG + 4) / VIEW) mist(player, false);
  if (!hole) { if (bent.delete(player.id)) player.camera.setFov({ easeOptions: { easeTime: 0.6, easeType: EasingType.OutBack } }); return; }
  bent.add(player.id);
  const strength = best * hole.power, wave = Math.sin(hole.age * 0.21) * 7 * strength, fov = 70 + 34 * strength + wave - hole.closing * 60 * best;
  player.camera.setFov({ fov: clamp(fov, 30, 110), easeOptions: { easeTime: 0.25, easeType: EasingType.InOutSine } });
  player.runCommand(`camerashake add @s ${(0.05 + 0.22 * strength * best).toFixed(3)} 0.3 positional`);
}
system.runInterval(() => {
  for (let i = holes.length - 1; i >= 0; i--) {
    const h = holes[i];
    try { if (!h.body.isValid) throw new Error("the black hole left the loaded world"); h.tick(); } catch (e) { console.warn(`[Scale Shift] black hole: ${e}`); guard("black hole", () => h.close()); }
    if (h.closed) holes.splice(i, 1);
  }
  if (system.currentTick % 4 === 0 && (holes.length || bent.size || misty.size)) for (const p of everyPlayer()) guard("distortion", () => distort(p));
});
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => { if (initialSpawn) guard("fog", () => { player.runCommand(`fog @s remove ${FOG_NAME}`); }); });
world.afterEvents.playerLeave.subscribe(({ playerId }) => { bent.delete(playerId); misty.delete(playerId); ready.delete(playerId); });

// ------------------------------------------------------------------ cannon
const shots = new Map(), ready = new Map(), RELOAD = 400;
export const reload = (player) => { ready.delete(player.id); player.startItemCooldown(COOLDOWN, 0); };
export function fire(player) {
  // The game already starts the item cooldown before this runs, so it cannot tell whether the cannon is loaded.
  if (system.currentTick < (ready.get(player.id) ?? 0)) return undefined;
  const wait = isCreative(player) ? 20 : RELOAD;
  ready.set(player.id, system.currentTick + wait); player.startItemCooldown(COOLDOWN, wait);
  const dir = player.getViewDirection(), scale = SIZES.includes(localScale(player)) ? localScale(player) : 1, from = add(eyeOf(player), times(dir, 0.5 * scale + 0.3));
  const shot = player.dimension.spawnEntity(SHOT, from), body = shot.getComponent("minecraft:projectile");
  body.owner = player; body.shoot(times(dir, 1.6));
  player.dimension.playSound("wind_charge.burst", from, { volume: 1.5, pitch: 0.5 }); player.dimension.playSound("beacon.power", from, { pitch: 0.6 });
  shots.set(shot.id, { shot, dir, until: system.currentTick + 40, at: from, dimension: player.dimension, lost: 0 });
  return shot;
}
function land(id, dimension, at) {
  const s = shots.get(id);
  if (!s) return;
  shots.delete(id);
  if (s.shot.isValid) s.shot.remove();
  system.run(() => guard("open black hole", () => openHole(dimension, sub(at, times(s.dir, 0.9)))));
}
world.afterEvents.projectileHitBlock.subscribe(({ projectile, dimension, location }) => { if (projectile) land(projectile.id, dimension, location); });
world.afterEvents.projectileHitEntity.subscribe(({ projectile, dimension, location }) => { if (projectile) land(projectile.id, dimension, location); });
system.runInterval(() => {
  for (const [id, s] of shots) guard("shot", () => {
    if (!s.shot.isValid) { if (++s.lost > 2) land(id, s.dimension, add(s.at, times(s.dir, 0.9))); return; } // the hit event normally comes first
    s.at = s.shot.location;
    if (system.currentTick % 2 === 0) s.shot.dimension.spawnParticle(`${NS}:halo`, s.at, particleVars({ radius: 0.7 }));
    if (system.currentTick >= s.until) land(id, s.shot.dimension, s.at);
  });
});
/** @type {import("@minecraft/server").ItemCustomComponent} */
export const cannonComponent = {
  onUse: ({ source }) => { guard("cannon", () => fire(source)); },
  onUseOn: ({ source }) => { guard("cannon", () => fire(/** @type {import("@minecraft/server").Player} */ (source))); },
};
