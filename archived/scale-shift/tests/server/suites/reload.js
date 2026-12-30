import { bot, check, note, say, wait, Y } from "./kit.js";
import { ItemStack, world } from "@minecraft/server";
import { NS, POCKET } from "../core.js";
import { carveBlock, remains } from "../carve/carve.js";
import { areaOf, capture, open } from "../dome/dome.js";
import { domes } from "../dome/registry.js";
const at = (d, x, y, z) => d.getBlock({ x, y, z }), bag = (b) => b.getComponent("minecraft:inventory").container;
export const cases = {
  async phase(d) {
    if (!world.getDynamicProperty("phase")) {
      world.setDynamicProperty("phase", 1); const p = await bot("a", 0.5, -2.5), b = at(d, 0, Y, 0); b.setType(`${NS}:miniaturizer`); b.setPermutation(b.permutation.withState("minecraft:cardinal_direction", "south"));
      at(d, 2, Y, 5).setType("barrel"); bag(at(d, 2, Y, 5)).setItem(1, new ItemStack("minecraft:gold_ingot", 11)); at(d, 4, Y, 5).setType("oak_planks"); d.spawnEntity("minecraft:cow", { x: 3.5, y: Y, z: 8.5 }).nameTag = "Mimosa"; at(d, -20, Y, 0).setType("stone"); carveBlock(at(d, -20, Y, 0), { x: 0, y: 0, z: 0 }, 32);
      const dome = await capture(p, b, 3); await wait(70); check(!!dome && d.getEntities({ type: `${NS}:mini` }).length > 0, "a dome with its miniature exists before the restart"); say("AGAIN"); return;
    }
    await wait(40); check(domes.size === 1, "the dome is remembered", domes.size); check(world.tickingAreaManager.getAllTickingAreas().filter((a) => a.identifier.startsWith(NS)).length === 0, "no loading area is left over");
    check(d.getEntities({ type: `${NS}:mini` }).length === 0 && d.getEntities({ type: `${NS}:mini_cow` }).length === 0, "old miniature pieces are gone", d.getEntities().map((e) => e.typeId)); check(d.getEntities({ type: `${NS}:voxels` }).length === 1 && remains(at(d, -20, Y, 0))?.volume === 64 ** 3 - 32 ** 3, "carved blocks stay", d.getEntities({ type: `${NS}:voxels` }).length);
    const p = await bot("b", 0.5, -2.5); await wait(60); check(d.getEntities({ type: `${NS}:mini` }).length > 0, "the miniature is drawn again"); await open(p, [...domes.values()][0]); await wait(3); const b = at(d, 2, Y, 5);
    check(b.typeId === "minecraft:barrel" && bag(b).getItem(1)?.amount === 11 && d.getEntities({ type: "minecraft:cow" }).some((e) => e.nameTag === "Mimosa") && domes.size === 0, "and it still opens", [b.typeId, world.getDimension(POCKET).getEntities().length]);
  },
};
