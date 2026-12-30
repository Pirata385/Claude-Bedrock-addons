import { EquipmentSlot, system, world } from "@minecraft/server";
import { LABELS, NORMAL, NS, add, guard, tell, times } from "../core.js";
import { cameraMenu, menuFailed } from "./camera.js";
import { canScale, mobFactor, mobOffset, setMobOffset } from "./mobs.js";
import { changeSize, eyeOf, localScale, localTier, sizeEffect } from "./player.js";

const DIRECTION = { [`${NS}:enlarging_lens`]: 1, [`${NS}:reducing_lens`]: -1 };
const last = new Map();
const ready = (player) => {
  if (system.currentTick - (last.get(player.id) ?? -10) < 6) return false;
  last.set(player.id, system.currentTick); return true;
};

function scaleMob(player, mob, direction) {
  const offset = mobOffset(mob) + direction;
  if (!setMobOffset(mob, offset)) return tell(player, direction > 0 ? "lens.max" : "lens.min");
  sizeEffect(mob, mobFactor(mob), direction);
  player.onScreenDisplay.setActionBar({ translate: `${NS}.lens.mob`, with: { rawtext: [{ translate: mob.localizationKey }, { text: LABELS[NORMAL + offset] }] } });
}

/** The mob a player points at, from their real eye height. */
function aimedMob(player) {
  const scale = localScale(player), reach = Math.max(0.6, 5 * scale), eye = eyeOf(player), dir = player.getViewDirection();
  const wall = player.dimension.getBlockFromRay(eye, dir, { maxDistance: reach, includePassableBlocks: false });
  const limit = wall ? Math.hypot(wall.block.x + wall.faceLocation.x - eye.x, wall.block.y + wall.faceLocation.y - eye.y, wall.block.z + wall.faceLocation.z - eye.z) : reach;
  return player.dimension.getEntitiesFromRay(add(eye, times(dir, 0.31 * scale)), dir, { maxDistance: limit }).map((h) => h.entity).find((e) => e.id !== player.id && canScale(e));
}

export function useLens(player, item) {
  const direction = DIRECTION[item?.typeId];
  if (!direction || !ready(player)) return;
  if (player.isSneaking) return void cameraMenu(player, () => localTier(player)).catch(menuFailed);
  guard("lens", () => {
    const mob = aimedMob(player);
    if (mob) scaleMob(player, mob, direction); else changeSize(player, direction);
  });
}

/** @type {import("@minecraft/server").ItemCustomComponent} */
export const lensComponent = {
  onUse: ({ source, itemStack }) => useLens(source, itemStack),
  onUseOn: ({ source, itemStack }) => useLens(/** @type {import("@minecraft/server").Player} */ (source), itemStack), // `ready` ignores the second of both
};
// Mobs that already do something when used (villagers, cows...) and direct hits also count.
world.beforeEvents.playerInteractWithEntity.subscribe((e) => {
  const direction = DIRECTION[e.itemStack?.typeId], { player, target } = e;
  if (!direction || !canScale(target)) return;
  e.cancel = true;
  system.run(() => { if (target.isValid && ready(player)) guard("lens", () => scaleMob(player, target, direction)); });
});
world.beforeEvents.entityHurt.subscribe((e) => {
  const player = e.damageSource.damagingEntity;
  if (player?.typeId !== "minecraft:player" || !canScale(e.hurtEntity) || e.damageSource.damagingProjectile) return;
  const direction = DIRECTION[player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand)?.typeId], mob = e.hurtEntity;
  if (!direction) return;
  e.cancel = true;
  system.run(() => { if (mob.isValid && ready(player)) guard("lens", () => scaleMob(player, mob, direction)); });
});
