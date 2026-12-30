import { NORMAL, NS, SIZES, clamp, guard } from "../core.js";
import { BASE_SCALE, MOBS, NATURAL } from "../generated/blocks.js";

const KNOWN = new Set(MOBS.map((m) => `minecraft:${m}`));
export const canScale = (entity) => KNOWN.has(entity.typeId);
/** How many steps a mob is away from its natural size. */
export const mobOffset = (entity) => Number(entity.getDynamicProperty(`${NS}:offset`) ?? 0);
export const mobFactor = (entity) => SIZES[clamp(NORMAL + mobOffset(entity), 0, SIZES.length - 1)];

/** Sets a mob to `offset` steps from its natural size. Babies and slimes keep their own proportions. */
export function setMobOffset(entity, offset) {
  if (!canScale(entity) || NORMAL + offset < 0 || NORMAL + offset >= SIZES.length) return false;
  let natural = Number(entity.getDynamicProperty(`${NS}:natural`) ?? 0);
  if (!natural) {
    natural = (entity.getComponent("minecraft:scale")?.value || 1) / (BASE_SCALE[entity.typeId.slice(10)] ?? 1);
    entity.setDynamicProperty(`${NS}:natural`, natural);
  }
  if (offset === 0) {
    const own = NATURAL[entity.typeId.slice(10)]?.find((v) => Math.abs(v - natural * 1000) < 1);
    entity.triggerEvent(own ? `${NS}:natural_${own}` : `${NS}:size_reset`); entity.setDynamicProperty(`${NS}:natural`, undefined);
  } else {
    const wanted = Math.log2(SIZES[NORMAL + offset] * natural);
    let best = 0;
    SIZES.forEach((s, i) => { if (Math.abs(Math.log2(s) - wanted) < Math.abs(Math.log2(SIZES[best]) - wanted)) best = i; });
    entity.triggerEvent(`${NS}:size_${best}`);
  }
  entity.setDynamicProperty(`${NS}:offset`, offset || undefined);
  const factor = SIZES[NORMAL + offset];
  guard("mob speed", () => {
    const speed = entity.getComponent("minecraft:movement");
    speed?.setCurrentValue(speed.defaultValue * (factor < 1 ? factor ** 0.75 : factor ** 0.4));
  });
  return true;
}
