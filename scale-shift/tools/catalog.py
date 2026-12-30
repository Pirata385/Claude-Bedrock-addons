"""Reads Mojang's bedrock-samples and classifies every vanilla block.

Result per block: is it a solid full cube (can be carved), which vanilla textures
its top/side/bottom use, and the average colour of each face (dome miniature)."""
import json, os, re
from PIL import Image
import numpy as np

ALIASES = {"grass_block": "grass", "lit_deepslate_redstone_ore": "lit_deepslate_redstone_ore"}

# Not solid full cubes. Everything that survives this list is treated as carveable.
NON_CUBE = re.compile("|".join([
    r"slab", r"stairs", r"fence", r"_wall$", r"wall_", r"door", r"button", r"pressure_plate", r"sign", r"torch", r"rail$",
    r"_rail", r"carpet", r"pane", r"^iron_bars$", r"_bars$", r"chain", r"lantern$(?<!sea_lantern)(?<!jack_o_lantern)", r"candle",
    r"sapling", r"flower", r"tulip", r"orchid", r"allium", r"bluet", r"daisy", r"cornflower", r"lily", r"dandelion", r"poppy", r"rose$",
    r"rose_bush", r"peony", r"lilac", r"sunflower", r"fern", r"grass$(?<!^grass)", r"^deadbush$", r"bush", r"seagrass", r"kelp$", r"vine", r"roots$",
    r"sprouts", r"fungus$", r"^(red|brown)_mushroom$", r"coral(?!_block)", r"pickle", r"dripleaf", r"dripstone$", r"^pointed", r"amethyst_bud",
    r"amethyst_cluster", r"lichen", r"sculk_vein", r"sculk_shrieker", r"sculk_sensor", r"moss_carpet", r"hanging", r"petals", r"litter", r"eyeblossom",
    r"head$", r"skull", r"^bed$", r"_bed$", r"banner", r"chest", r"shulker_box", r"anvil", r"cauldron", r"hopper", r"brewing", r"enchanting", r"beacon",
    r"conduit", r"bell$", r"lectern", r"grindstone", r"stonecutter", r"campfire", r"composter", r"scaffolding", r"ladder", r"lever", r"redstone_wire",
    r"repeater", r"comparator", r"tripwire", r"daylight", r"^cake$", r"_cake$", r"cocoa", r"wheat$", r"carrots", r"potatoes", r"beetroot$", r"melon_stem",
    r"pumpkin_stem", r"nether_wart$", r"sweet_berry", r"reeds", r"sugar_cane", r"bamboo$", r"bamboo_sapling", r"cactus", r"chorus", r"dragon_egg", r"turtle_egg",
    r"sniffer_egg", r"frog_spawn", r"frogspawn", r"snow_layer", r"^web$", r"fire$", r"portal", r"end_rod", r"lightning_rod", r"heavy_core", r"vault", r"spawner",
    r"trial_spawner", r"flower_pot", r"^pot", r"decorated_pot", r"frame$", r"piston", r"sticky", r"moving_block", r"water", r"lava", r"air$", r"void", r"barrier",
    r"light_block", r"command", r"structure_block", r"jigsaw", r"bedrock", r"border_block", r"^allow$", r"^deny$", r"farmland", r"grass_path", r"dirt_path",
    r"honey_block", r"slime$", r"soul_sand$", r"mud$", r"powder_snow", r"^bubble", r"pitcher", r"torchflower", r"mangrove_propagule", r"crafter", r"test_",
    r"chemistry", r"compound_creator", r"material_reducer", r"element", r"lab_table", r"chemical_heat", r"underwater", r"colored_torch", r"camera", r"invisible",
    r"info_update", r"reserved6", r"netherreactor", r"glowingobsidian", r"hard_.*glass", r"bee_nest", r"beehive", r"jukebox", r"noteblock", r"furnace", r"smoker",
    r"dispenser", r"dropper", r"barrel", r"observer", r"redstone_block", r"target", r"tnt", r"shelf$(?<!^bookshelf)", r"dried_ghast", r"copper_golem", r"statue", r"creaking_heart",
    r"respawn_anchor", r"lodestone", r"crafting_table", r"cartography", r"fletching", r"smithing", r"loom", r"end_gateway", r"unknown", r"client_request", r"cushion", r"azalea$",
    r"flowering_azalea$", r"spore_blossom", r"big_drip", r"small_drip", r"resin_clump", r"firefly", r"leaf", r"^golden_dandelion", r"_rod$", r"sulfur_spike", r"spike",
    r"double_plant", r"^suspicious", r"brushable", r"budding_amethyst", r"reinforced_deepslate", r"mangrove_roots", r"^frosted_ice$", r"^monster_egg", r"infested",
]))
# Skipped in the dome miniature: thin things that would look like full cubes.
THIN = re.compile("|".join([
    r"button", r"pressure_plate", r"torch", r"rail$", r"carpet", r"sapling", r"flower", r"tulip", r"orchid", r"allium", r"bluet", r"daisy", r"lily", r"dandelion", r"poppy",
    r"fern$", r"short_grass", r"tall_grass", r"seagrass", r"bush$", r"vine", r"roots$", r"sprouts", r"fungus$", r"^(red|brown)_mushroom$", r"lever", r"redstone_wire", r"repeater",
    r"comparator", r"tripwire", r"ladder", r"frame$", r"petals", r"litter", r"lichen", r"sculk_vein", r"air$", r"void", r"light_block", r"barrier", r"_sign$", r"wall_sign", r"candle$",
    r"web$", r"bubble", r"moving_block", r"structure_void", r"portal", r"snow_layer", r"eyeblossom", r"resin_clump", r"firefly", r"cornflower", r"peony", r"lilac", r"rose", r"chain",
]))

def load(path):
    text = open(path, encoding="utf-8-sig").read()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
        text = re.sub(r"(?m)(^|\s)//.*$", "", text)
        return json.loads(re.sub(r",(\s*[}\]])", r"\1", text))

class Catalog:
    def __init__(self, samples):
        self.rp = os.path.join(samples, "resource_pack")
        self.blocks = load(f"{self.rp}/blocks.json")
        self.terrain = load(f"{self.rp}/textures/terrain_texture.json")["texture_data"]
        self.names = sorted({i["name"].split(":")[1] for i in load(f"{samples}/metadata/vanilladata_modules/mojang-blocks.json")["data_items"]})
        self._avg = {}

    def _path(self, short):
        t = self.terrain.get(short, {}).get("textures")
        while isinstance(t, list): t = t[0]
        if isinstance(t, dict):
            t = t.get("path") or t.get("variations", [{}])[0].get("path")
        return t

    def file(self, path):
        for ext in (".png", ".tga"):
            if os.path.exists(f"{self.rp}/{path}{ext}"): return f"{self.rp}/{path}{ext}"

    def faces(self, name):
        entry = self.blocks.get(name) or self.blocks.get(ALIASES.get(name, "")) or {}
        t = entry.get("carried_textures") or entry.get("textures")
        if t is None: return None
        if isinstance(t, str): t = {"up": t, "side": t, "down": t}
        side = t.get("side") or t.get("south") or t.get("north") or t.get("up")
        out = [self._path(t.get("up", side)), self._path(side), self._path(t.get("down", side))]
        return out if all(p and self.file(p) for p in out) else None

    def average(self, path):
        if path not in self._avg:
            a = np.asarray(Image.open(self.file(path)).convert("RGBA"), float)
            a = a[: a.shape[1]].reshape(-1, 4)
            solid = a[a[:, 3] > 60]
            self._avg[path] = tuple((solid if len(solid) else a)[:, :3].mean(0))
        return self._avg[path]

    def is_square(self, path):
        w, h = Image.open(self.file(path)).size
        return w == h

    def carveable(self):
        """name -> [top, side, bottom] vanilla texture paths, for solid full cubes."""
        out = {}
        for n in self.names:
            if NON_CUBE.search(n): continue
            f = self.faces(n)
            if f and all(self.is_square(p) for p in f): out[n] = f
        return out

    def colours(self):
        """name -> [top, side, bottom] average RGB, for everything worth showing in a miniature."""
        out = {}
        for n in self.names:
            if THIN.search(n) and n not in ("cherry_leaves",): continue
            f = self.faces(n)
            if f: out[n] = [self.average(p) for p in f]
        out["water"] = out["flowing_water"] = [(52, 95, 218)] * 3
        out["lava"] = out["flowing_lava"] = [(230, 110, 25)] * 3
        return out

if __name__ == "__main__":
    import sys
    c = Catalog(sys.argv[1]); k = c.carveable()
    print(len(c.names), "blocks,", len(k), "carveable,", len(c.colours()), "coloured")
    print(" ".join(k))
    print("NO FACES:", " ".join(n for n in c.names if not c.faces(n) and not NON_CUBE.search(n)))
    print("NOT SQUARE:", " ".join(n for n in c.names if not NON_CUBE.search(n) and c.faces(n) and n not in k))
