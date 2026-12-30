import { BlockVolume, GameMode, system, world } from "@minecraft/server";

export const NS = "scaleshift";
export const POCKET = `${NS}:pocket`;
export const SIZES = [0.01, 1 / 64, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16];
export const LABELS = ["1/100", "1/64", "1/32", "1/16", "1/8", "1/4", "1/2", "1", "2", "4", "8", "16"];
export const NORMAL = 7;
/** Largest size that fits through the glass of a dome. */
export const DOME_TIER = 3;

/** Blocks that belong to the addon's own machinery: nothing may break, eat or capture them. */
export const PROTECTED = new Set(["miniaturizer", "dome", "dome_glass", "dome_floor", "exit_pad"].map((n) => `${NS}:${n}`));
const UNBREAKABLE = /^minecraft:(bedrock|barrier|border_block|allow|deny|.*command_block|structure_block|structure_void|jigsaw|end_portal.*|end_gateway|portal|light_block.*|invisible_bedrock|reinforced_deepslate|moving_block)$/;
export const unbreakable = (typeId) => PROTECTED.has(typeId) || UNBREAKABLE.test(typeId);

const PASSABLE = /(^|_|:)(air|sapling|flower|tulip|orchid|allium|bluet|daisy|lily_of_the_valley|dandelion|poppy|rose|fern|short_grass|tall_grass|seagrass|kelp|bush|deadbush|vine|vines|roots|sprouts|fungus|mushroom|torch|button|lever|sign|banner|rail|redstone_wire|tripwire|tripwire_hook|trip_wire|petals|litter|eyeblossom|lichen|vein|clump|pressure_plate|fire|web|reeds|wheat|carrots|potatoes|beetroot|stem|wart|propagule|lilac|peony|sunflower|cornflower|fan|coral|structure_void|light_block.*|snow_layer|carpet|portal)$/;
const passableCache = new Map();
/** True for blocks that entities walk through (approximation based on the block name). */
export function passableType(typeId) {
  let v = passableCache.get(typeId);
  if (v === undefined) {
    v = PASSABLE.test(typeId) && !/(_stem|_block|mushroom_stem)$/.test(typeId.replace(/(melon|pumpkin)_stem/, "")) && !/crimson_stem|warped_stem/.test(typeId);
    passableCache.set(typeId, v);
  }
  return v;
}
export const isOpen = (block) => block.isAir || block.isLiquid || passableType(block.typeId);

export const key = (p) => `${p.x},${p.y},${p.z}`;
export const centre = (p) => ({ x: p.x + 0.5, y: p.y + 0.5, z: p.z + 0.5 });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const times = (a, n) => ({ x: a.x * n, y: a.y * n, z: a.z * n });
export const length = (a) => Math.hypot(a.x, a.y, a.z);
export const floor = (p) => ({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) });
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const isCreative = (player) => player.getGameMode() === GameMode.Creative;
export const canBuild = (player) => { const m = player.getGameMode(); return m === GameMode.Creative || m === GameMode.Survival; };
export const inPocket = (entity) => entity.dimension.id === POCKET;

export const tell = (player, message, ...args) => player.onScreenDisplay.setActionBar({ translate: `${NS}.${message}`, with: args.map(String) });

/** Runs an action and reports, instead of losing, any error. */
export function guard(name, action) {
  try { return action(); } catch (e) { console.error(`[Scale Shift] ${name}: ${e}\n${e?.stack ?? ""}`); return undefined; }
}
/** Runs a generator spread over several ticks. Resolves with its return value, rejects with its error. */
export const runJob = (generator) => new Promise((resolve, reject) => {
  system.runJob((function* () { try { resolve(yield* generator); } catch (e) { reject(e); } })());
});

export function getBlock(dimension, pos) {
  try { return dimension.getBlock(pos); } catch { return undefined; } // outside the world
}
/** True when nothing solid touches the box. Unloaded blocks count as solid. */
export function boxFree(dimension, min, max) {
  const from = floor(min), to = { x: Math.ceil(max.x) - 1, y: Math.ceil(max.y) - 1, z: Math.ceil(max.z) - 1 }, { min: low, max: high } = dimension.heightRange;
  if (from.y < low || from.y >= high) return false;
  to.y = Math.min(to.y, high - 1);
  try {
    if ((to.x - from.x + 1) * (to.y - from.y + 1) * (to.z - from.z + 1) > 64) {
      const found = dimension.getBlocks(new BlockVolume(from, to), { excludeTypes: ["minecraft:air", "minecraft:water", "minecraft:flowing_water", "minecraft:short_grass", "minecraft:tall_grass"] });
      for (const p of found.getBlockLocationIterator()) if (!isOpen(dimension.getBlock(p))) return false;
      return true;
    }
    for (let y = from.y; y <= to.y; y++) for (let z = from.z; z <= to.z; z++) for (let x = from.x; x <= to.x; x++) {
      const b = dimension.getBlock({ x, y, z });
      if (!b || !isOpen(b)) return false;
    }
    return true;
  } catch { return false; }
}
export const everyPlayer = () => world.getAllPlayers().filter((p) => p.isValid);
