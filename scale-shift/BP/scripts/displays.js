// Entities that only show something. They are tracked while in use, so any left behind by a crash or a closed world is removed when it loads.
import { world } from "@minecraft/server";
import { NS, getBlock, guard } from "./core.js";

const live = new Set();
export function put(dimension, type, at) { const e = dimension.spawnEntity(type, at); live.add(e.id); return e; }
export function take(entity) { if (!entity) return; live.delete(entity.id); if (entity.isValid) entity.remove(); }

world.afterEvents.entityLoad.subscribe(({ entity }) => guard("leftovers", () => {
  if (!entity.isValid || !entity.typeId.startsWith(`${NS}:`) || live.has(entity.id)) return;
  if (entity.typeId !== `${NS}:voxels`) { entity.remove(); return; }
  const [x, y, z] = String(entity.getDynamicProperty(`${NS}:block`)).split(",").map(Number), block = getBlock(entity.dimension, { x, y, z });
  if (block && block.typeId !== `${NS}:carved`) entity.remove();
}));
