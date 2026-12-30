import { EnchantmentType, EquipmentSlot, world } from "@minecraft/server";

// Seconds-to-break constants of vanilla blocks, by name. The first match wins.
/** @type {[RegExp, number][]} */
const HARDNESS = [
  [/obsidian|netherite_block|respawn_anchor/, 50], [/ancient_debris/, 30], [/ender_chest/, 22], [/anvil|_block$(?<=(iron|diamond|emerald|gold|copper|redstone|coal|raw_iron|raw_gold|raw_copper)_block)/, 5],
  [/deepslate.*ore/, 4.5], [/ore$|deepslate|end_stone|end_bricks|observer/, 3], [/furnace|smoker|dispenser|dropper|chest|barrel|crafting|lantern|lodestone/, 3], [/leaves|snow|bamboo_sapling/, 0.2],
  [/glass|glowstone|sea_lantern|redstone_lamp|froglight/, 0.3], [/netherrack|nylium|magma|ice$/, 0.45], [/sand|gravel|dirt|mud$|clay$|soul|farmland|concrete_powder|podzol|mycelium|grass/, 0.55], [/wool|sandstone|moss/, 0.8],
  [/terracotta/, 1.25], [/concrete/, 1.8], [/log|wood|planks|stem|hyphae|bookshelf|brick|cobble|blackstone|bamboo/, 2], [/mushroom|wart|sponge|hay|melon|pumpkin|shroomlight/, 0.7],
];
const TOOLS = { pickaxe: "minecraft:is_pickaxe_item_destructible", axe: "minecraft:is_axe_item_destructible", shovel: "minecraft:is_shovel_item_destructible", hoe: "minecraft:is_hoe_item_destructible" };
const SPEED = { wooden: 2, stone: 4, copper: 5, iron: 6, diamond: 8, netherite: 9, golden: 12 };

export const heldTool = (player) => player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand);

/** Ticks a player needs to break one block of this kind with the tool in hand. */
export function breakTicks(permutation, tool) {
  const name = permutation.type.id, hardness = HARDNESS.find(([r]) => r.test(name))?.[1] ?? 1.5;
  const [, material, kind] = /^minecraft:(\w+?)_(pickaxe|axe|shovel|hoe)$/.exec(tool?.typeId ?? "") ?? [];
  const right = kind !== undefined && permutation.hasTag(TOOLS[kind]);
  let speed = right ? SPEED[material] ?? 1 : 1;
  if (right) { const e = tool.getComponent("minecraft:enchantable")?.getEnchantment(new EnchantmentType("efficiency")); if (e) speed += e.level ** 2 + 1; }
  const slow = !right && permutation.hasTag(TOOLS.pickaxe) ? 5 : 1.5;
  return Math.max(1, Math.ceil((hardness * slow * 20) / speed));
}

export function wearTool(player, amount) {
  const slots = player.getComponent("minecraft:equippable"), tool = slots?.getEquipment(EquipmentSlot.Mainhand), d = tool?.getComponent("minecraft:durability");
  if (!d) return;
  if (d.damage + amount >= d.maxDurability) { slots.setEquipment(EquipmentSlot.Mainhand); player.dimension.playSound("random.break", player.location); return; }
  d.damage += amount; slots.setEquipment(EquipmentSlot.Mainhand, tool);
}

/** Collects drops of many blocks and hands them over as full stacks. */
export class DropPile {
  items = [];
  add(stack) {
    for (const s of this.items) if (s.item.isStackableWith(stack)) { s.amount += stack.amount; return; }
    this.items.push({ item: stack, amount: stack.amount });
  }
  addBlock(block, tool) {
    if (block.permutation.getState("upper_block_bit") === true || block.permutation.getState("head_piece_bit") === true) return;
    for (const s of world.getLootTableManager().generateLootFromBlock(block, tool) ?? []) this.add(s);
  }
  spill(dimension, location) {
    for (const { item, amount } of this.items) for (let left = amount; left > 0; left -= item.maxAmount) {
      const s = item.clone(); s.amount = Math.min(left, item.maxAmount); dimension.spawnItem(s, location);
    }
    this.items = [];
  }
}
