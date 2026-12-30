"""Generates every bulk file of Scale Shift from Mojang's bedrock-samples.

    git clone --depth 1 https://github.com/Mojang/bedrock-samples
    python3 tools/generate.py path/to/bedrock-samples

Hand written files (manifests, items, recipes, scripts...) are not touched."""
import copy, glob, itertools, json, math, os, re, shutil, sys
import numpy as np
from PIL import Image
from catalog import Catalog, load

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BP, RP = f"{ROOT}/BP", f"{ROOT}/RP"
SAMPLES = sys.argv[1]
NS = "scaleshift"
SIZES = [0.01, 1/64, 1/32, 1/16, 1/8, 1/4, 1/2, 1, 2, 4, 8, 16]
NORMAL = 7

def write(path, data, compact=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        if isinstance(data, str): f.write(data)
        elif compact: json.dump(data, f, separators=(",", ":"))
        else: json.dump(data, f, indent=2); f.write("\n")

def clean(*dirs):
    for d in dirs: shutil.rmtree(d, ignore_errors=True)

# --------------------------------------------------------------------------- sizes
def speed(size):
    return size ** 0.75 if size < 1 else size ** 0.6

def size_events(prefix="size"):
    names = [f"{NS}:{prefix}_{i}" for i in range(len(SIZES))]
    ev = {n: {"remove": {"component_groups": [m for m in names if m != n]}, "add": {"component_groups": [n]}} for n in names}
    ev[f"{NS}:{prefix}_reset"] = {"remove": {"component_groups": names}}
    return ev

def player():
    d = load(f"{SAMPLES}/behavior_pack/entities/player.json"); e = d["minecraft:entity"]
    for i, s in enumerate(SIZES):
        g = {"minecraft:scale": {"value": s}, "minecraft:movement": {"value": round(0.1 * speed(s), 6)}}
        if i != NORMAL:
            triggers = [{"cause": "suffocation", "deals_damage": "no"}]
            if i < NORMAL: triggers.append({"cause": "fall", "deals_damage": "no"})
            g["minecraft:damage_sensor"] = {"triggers": triggers}
        e.setdefault("component_groups", {})[f"{NS}:size_{i}"] = g
    e.setdefault("events", {}).update(size_events())
    write(f"{BP}/entities/player.json", d)

SKIP_MOBS = {"player", "npc", "ender_dragon", "tripod_camera", "agent"}

def mobs():
    """Vanilla mobs that get size groups: id -> parsed server file."""
    out = {}
    for f in sorted(glob.glob(f"{SAMPLES}/behavior_pack/entities/*.json")):
        d = load(f); e = d["minecraft:entity"]; c = e["components"]
        name = e["description"]["identifier"].split(":")[1]
        family = c.get("minecraft:type_family", {}).get("family", [])
        if name in SKIP_MOBS or "inanimate" in family or "projectile" in family: continue
        parts = [c, *(e.get("component_groups") or {}).values()]
        if "minecraft:projectile" in c or not any("minecraft:health" in p for p in parts) or not any("minecraft:movement" in p for p in parts):
            print("  not a mob:", name); continue
        out[name] = d
    return out

def base_scale(d): return d["minecraft:entity"]["components"].get("minecraft:scale", {}).get("value", 1)

def natural_groups(d):
    """Vanilla component groups with a size of their own, such as babies: size in thousandths -> group name."""
    return {round(c["minecraft:scale"]["value"] * 1000): n for n, c in (d["minecraft:entity"].get("component_groups") or {}).items() if "minecraft:scale" in c}

def mob_sizes(all_mobs):
    clean(f"{BP}/entities/vanilla")
    for name, d in all_mobs.items():
        d = copy.deepcopy(d); e = d["minecraft:entity"]
        for k in ("component_groups", "events"): e[k] = e.get(k) or {}
        for i, s in enumerate(SIZES):
            e["component_groups"][f"{NS}:size_{i}"] = {"minecraft:scale": {"value": round(s * base_scale(d), 6)}}
        own, ev = natural_groups(d), size_events()
        # Removing a size does not bring the previous one back, so the group it came from is applied again.
        e["component_groups"][f"{NS}:natural"] = {"minecraft:scale": {"value": base_scale(d)}}
        for n in range(len(SIZES)): ev[f"{NS}:size_{n}"]["remove"]["component_groups"].append(f"{NS}:natural")
        ev[f"{NS}:size_reset"]["add"] = {"component_groups": [f"{NS}:natural"]}
        for value, group in own.items():
            ev[f"{NS}:natural_{value}"] = {"sequence": [ev[f"{NS}:size_reset"], {"remove": {"component_groups": [group]}}, {"add": {"component_groups": [group]}}]}
        e["events"].update(ev)
        write(f"{BP}/entities/vanilla/{name}.json", d, compact=True)

# --------------------------------------------------------------------------- voxels
def cell(i): return i % 4, i // 16, i // 4 % 4  # x, y, z

def cube_origin(x, y, z):
    # Entities at yaw 0 look towards +Z, so model Z is mirrored in the world.
    return [-8 + 4 * x, 4 * y, 4 - 4 * z]

def faces(kind, uv, size):
    return {f: {"uv": uv, "uv_size": size} for f in {"t": ["up"], "s": ["north", "south", "east", "west"], "d": ["down"]}[kind]}

def geometry(ident, bones, tex=16, bounds=(3, 3, [0, 1, 0])):
    return {"format_version": "1.12.0", "minecraft:geometry": [{"description": {"identifier": ident, "texture_width": tex, "texture_height": tex,
            "visible_bounds_width": bounds[0], "visible_bounds_height": bounds[1], "visible_bounds_offset": bounds[2]}, "bones": bones}]}

def block_texture_controllers(prefix, bones_for, names):
    out = {}
    for f, (kind, word) in enumerate((("t", "top"), ("s", "side"), ("d", "bottom"))):
        out[f"controller.render.{NS}_{prefix}_{word}"] = {
            "arrays": {"textures": {"Array.tex": [f"Texture.t{names[p[f]]}" for p in CARVE.values()]}},
            "geometry": "Geometry.default", "materials": [{"*": "Material.default"}],
            "textures": [f"Array.tex[q.property('{NS}:tex')]"], "part_visibility": [{"*": False}] + bones_for(kind)}
    return {"format_version": "1.8.0", "render_controllers": out}

def display_entity(ident, props, extra=None, box=0.01):
    comps = {"minecraft:type_family": {"family": [f"{NS}_display", "inanimate"]}, "minecraft:collision_box": {"width": box, "height": box},
             "minecraft:physics": {"has_gravity": False, "has_collision": False}, "minecraft:health": {"value": 1, "max": 1},
             "minecraft:damage_sensor": {"triggers": [{"cause": "all", "deals_damage": "no"}]},
             "minecraft:body_rotation_blocked": {}, "minecraft:fire_immune": {}, "minecraft:persistent": {}, "minecraft:knockback_resistance": {"value": 1},
             "minecraft:breathable": {"breathes_water": True, "breathes_air": True, "breathes_lava": True, "breathes_solids": True}}
    comps.update(extra or {})
    return {"format_version": "1.26.70", "minecraft:entity": {"description": {"identifier": ident, "is_summonable": True, "is_spawnable": False, "properties": props}, "components": comps}}

def prop_int(top): return {"type": "int", "range": [0, top], "default": 0, "client_sync": True}

def client_entity(ident, desc):
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": {"identifier": ident, **desc}}}

def voxels():
    paths = sorted({p for f in CARVE.values() for p in f}); index = {p: i for i, p in enumerate(paths)}
    textures = {f"t{i}": p for p, i in index.items()}
    bones = [{"name": f"{k}{i}", "pivot": [0, 0, 0], "cubes": [{"origin": cube_origin(*cell(i)), "size": [4, 4, 4], "uv": faces(k, [0, 0], [16, 16])}]} for i in range(64) for k in "tsd"]
    write(f"{RP}/models/entity/voxels.geo.json", geometry(f"geometry.{NS}.voxels", bones), True)
    vis = lambda k: [{f"{k}{i}": f"math.mod(math.floor(v.m{i >> 4} / {1 << (i & 15)}), 2)"} for i in range(64)]
    write(f"{RP}/render_controllers/voxels.rc.json", block_texture_controllers("voxels", vis, index), True)
    write(f"{RP}/entity/voxels.entity.json", client_entity(f"{NS}:voxels", {"materials": {"default": "entity_alphatest"}, "textures": textures,
        "geometry": {"default": f"geometry.{NS}.voxels"}, "scripts": {"scale": f"math.pow(0.25, q.property('{NS}:level'))",
        "pre_animation": [f"v.m{i} = q.property('{NS}:m{i}');" for i in range(4)]},
        "render_controllers": [f"controller.render.{NS}_voxels_{w}" for w in ("top", "side", "bottom")]}), True)
    props = {f"{NS}:m{i}": prop_int(65535) for i in range(4)}
    props[f"{NS}:tex"] = prop_int(len(CARVE) - 1); props[f"{NS}:level"] = prop_int(2)
    write(f"{BP}/entities/voxels.json", display_entity(f"{NS}:voxels", props))
    # One spinning cube for blocks flying into the black hole.
    write(f"{RP}/models/entity/debris.geo.json", geometry(f"geometry.{NS}.debris", [{"name": k, "pivot": [0, 8, 0], "cubes": [{"origin": [-8, 0, -8], "size": [16, 16, 16], "uv": faces(k, [0, 0], [16, 16])}]} for k in "tsd"]))
    write(f"{RP}/render_controllers/debris.rc.json", block_texture_controllers("debris", lambda k: [{k: True}], index), True)
    write(f"{RP}/entity/debris.entity.json", client_entity(f"{NS}:debris", {"materials": {"default": "entity_alphatest"}, "textures": textures,
        "geometry": {"default": f"geometry.{NS}.debris"}, "animations": {"tumble": f"animation.{NS}.debris.tumble"}, "scripts": {"scale": f"q.property('{NS}:size')", "animate": ["tumble"]},
        "render_controllers": [f"controller.render.{NS}_debris_{w}" for w in ("top", "side", "bottom")]}), True)
    write(f"{BP}/entities/debris.json", display_entity(f"{NS}:debris", {f"{NS}:tex": prop_int(len(CARVE) - 1), f"{NS}:size": {"type": "float", "range": [0.0, 1.0], "default": 1.0, "client_sync": True}}))

def shapes():
    """Collision shapes on a 4x4x4 grid: 1000 'full block minus a box' plus tunnel junctions, as masks of removed cells."""
    ranges = [(a, b) for a in range(4) for b in range(a + 1, 5)]
    def mask(x, y, z): return sum(1 << (i + 4 * k + 16 * j) for i in range(*x) for j in range(*y) for k in range(*z))
    boxes = {mask(x, y, z): (x, y, z) for x, y, z in itertools.product(ranges, ranges, ranges)}
    singles = sorted(boxes, key=lambda m: (m.bit_count(), m))
    seen = {0, *singles}; pairs = []
    # Junctions: two 1 or 2 wide, 2 tall tunnels (or a shaft) that touch each other.
    thin = [m for m, (x, y, z) in boxes.items() if y in ((0, 2), (0, 4), (2, 4), (1, 3)) and min(x[1] - x[0], z[1] - z[0]) == 1 and max(x[1] - x[0], z[1] - z[0]) >= 2]
    for a, b in itertools.combinations(thin, 2):
        m = a | b
        if a & b and m not in seen: seen.add(m); pairs.append(m)
    pairs.sort(key=lambda m: (-(m.bit_count() <= 24), m.bit_count(), m))
    step = max(1, len(pairs) // (2047 - len(singles)))
    picked = [0] + singles + pairs[::step][:2047 - len(singles)]
    for m in pairs:
        if len(picked) >= 2048: break
        if m not in set(picked): picked.append(m)
    return picked[:2048]

def solid_boxes(removed):
    """Greedy split of the remaining cells into as few boxes as possible (block pixel units)."""
    left = {i for i in range(64) if not removed >> i & 1}; out = []
    ident = lambda x, y, z: x + 4 * z + 16 * y
    while left:
        i = min(left); x, y, z = cell(i); best = None
        for dx, dy, dz in itertools.product(range(1, 5 - x), range(1, 5 - y), range(1, 5 - z)):
            if best and dx * dy * dz <= best[0]: continue
            if all(ident(a, b, c) in left for a in range(x, x + dx) for b in range(y, y + dy) for c in range(z, z + dz)): best = (dx * dy * dz, dx, dy, dz)
        _, dx, dy, dz = best
        left -= {ident(a, b, c) for a in range(x, x + dx) for b in range(y, y + dy) for c in range(z, z + dz)}
        out.append({"min": [x * 4, y * 4, z * 4], "max": [(x + dx) * 4, (y + dy) * 4, (z + dz) * 4]})
    return out

def carved_block(masks):
    perms = []
    for i, m in enumerate(masks):
        perms.append({"condition": f"q.block_state('{NS}:a')=={i & 15}&&q.block_state('{NS}:b')=={i >> 4 & 15}&&q.block_state('{NS}:c')=={i >> 8}",
                      "components": {"minecraft:collision_box": solid_boxes(m) or False}})
    write(f"{BP}/blocks/carved.json", {"format_version": "1.26.70", "minecraft:block": {
        "description": {"identifier": f"{NS}:carved", "menu_category": {"category": "none", "is_hidden_in_commands": True},
                        "states": {f"{NS}:a": list(range(16)), f"{NS}:b": list(range(16)), f"{NS}:c": list(range(8))}},
        "components": {"minecraft:display_name": "tile.scaleshift:carved.name", "minecraft:block_entity": {"dynamic_properties": True},
            "minecraft:geometry": f"geometry.{NS}.nothing", "minecraft:material_instances": {"*": {"texture": f"{NS}_nothing", "render_method": "alpha_test"}},
            "minecraft:light_dampening": 0, "minecraft:selection_box": True, "minecraft:collision_box": True, "minecraft:destructible_by_mining": {"base_time_to_destroy": 1.0},
            "minecraft:destructible_by_explosion": {"explosion_resistance": 3}, "minecraft:loot": "loot_tables/empty.json", f"{NS}:carved": {}},
        "permutations": perms}}, True)
    write(f"{RP}/models/blocks/nothing.geo.json", geometry(f"geometry.{NS}.nothing", [{"name": "nothing", "pivot": [0, 0, 0], "cubes": [{"origin": [0, 0, 0], "size": [0.01, 0.01, 0.01], "uv": [0, 0]}]}]))

# --------------------------------------------------------------------------- miniature
def kmeans(points, k, rounds=30):
    rng = np.random.default_rng(7); centers = points[rng.choice(len(points), k, replace=False)].copy()
    for _ in range(rounds):
        near = ((points[:, None] - centers[None]) ** 2).sum(-1).argmin(1)
        for j in range(k):
            if (near == j).any(): centers[j] = points[near == j].mean(0)
    return centers, ((points[:, None] - centers[None]) ** 2).sum(-1).argmin(1)

LOOKS = 160
def miniature():
    colours = CAT.colours(); names = list(colours)
    pts = np.array([sum((list(c) for c in colours[n]), []) for n in names], float)
    centers, near = kmeans(pts, LOOKS)
    clean(f"{RP}/textures/{NS}/looks"); os.makedirs(f"{RP}/textures/{NS}/looks")
    rng = np.random.default_rng(3)
    for j, c in enumerate(centers):  # top | side over bottom | side, each 8x8 with four 4x4 variants
        img = np.zeros((16, 16, 4), np.uint8); img[..., 3] = 255
        for (px, py), rgb, light in (((0, 0), c[0:3], 1.0), ((8, 0), c[3:6], 0.94), ((0, 8), c[6:9], 0.8)):
            noise = 1 + rng.normal(0, 0.055, (8, 8, 1))
            img[py:py + 8, px:px + 8, :3] = np.clip(rgb * light * noise, 0, 255)
        Image.fromarray(img).save(f"{RP}/textures/{NS}/looks/{j}.png", optimize=True)
    bones = []
    for i in range(64):
        x, y, z = cell(i); u, w = 4 * ((x + y) % 2), 4 * (z % 2)
        uv = {**faces("t", [u, w], [4, 4]), **faces("s", [8 + u, w], [4, 4]), **faces("d", [u, 8 + w], [4, 4])}
        bones.append({"name": f"v{i}", "pivot": [0, 0, 0], "cubes": [{"origin": cube_origin(x, y, z), "size": [4, 4, 4], "uv": uv}]})
    write(f"{RP}/models/entity/mini.geo.json", geometry(f"geometry.{NS}.mini", bones), True)
    rcs = {}
    for s in range(7):
        rcs[f"controller.render.{NS}_mini_{s}"] = {"arrays": {"textures": {"Array.looks": [f"Texture.l{j}" for j in range(LOOKS)]}}, "geometry": "Geometry.default",
            "materials": [{"*": "Material.default"}], "textures": [f"Array.looks[q.property('{NS}:l{s}')]"],
            "part_visibility": [{"*": False}] + [{f"v{i}": f"math.mod(math.floor(v.p{i // 5} / {8 ** (i % 5)}), 8) == {s + 1}"} for i in range(64)]}
    write(f"{RP}/render_controllers/mini.rc.json", {"format_version": "1.8.0", "render_controllers": rcs}, True)
    write(f"{RP}/entity/mini.entity.json", client_entity(f"{NS}:mini", {"materials": {"default": "entity_alphatest"}, "textures": {f"l{j}": f"textures/{NS}/looks/{j}" for j in range(LOOKS)},
        "geometry": {"default": f"geometry.{NS}.mini"}, "scripts": {"scale": str(MINI * 4), "pre_animation": [f"v.p{i} = q.property('{NS}:p{i}');" for i in range(13)]},
        "render_controllers": [{f"controller.render.{NS}_mini_{s}": f"q.property('{NS}:used') > {s}"} for s in range(7)]}), True)
    props = {f"{NS}:p{i}": prop_int(32767) for i in range(13)}
    props.update({f"{NS}:l{s}": prop_int(LOOKS - 1) for s in range(7)}); props[f"{NS}:used"] = prop_int(7)
    write(f"{BP}/entities/mini.json", display_entity(f"{NS}:mini", props))
    return {n: int(near[i]) for i, n in enumerate(names)}

MINI = 0.0508  # world size of one block inside the dome

def client_file(name):
    best = None
    for f in glob.glob(f"{SAMPLES}/resource_pack/entity/*.json"):
        d = load(f)["minecraft:client_entity"]["description"]
        if d["identifier"] != f"minecraft:{name}": continue
        v = tuple(int(x) for x in str(d.get("min_engine_version", "0.0.0")).split("."))
        if best is None or v > best[0]: best = (v, d)
    return best and best[1]

def named_index(folder, key):
    out = {}
    for f in glob.glob(f"{SAMPLES}/resource_pack/{folder}/**/*.json", recursive=True):
        for n, v in load(f).get(key, {}).items(): out[n] = v
    return out

def values(server, comp):
    e = server["minecraft:entity"]; got = set()
    for g in [e["components"], *(e.get("component_groups") or {}).values()]:
        v = g.get(comp, {}).get("value") if isinstance(g.get(comp), dict) else None
        if isinstance(v, (int, float)): got.add(int(v))
    return sorted(got)

def puppets(all_mobs):
    """AI-less look-alikes that mirror, in tiny, the mobs living inside a dome."""
    clean(f"{BP}/entities/mini", f"{RP}/entity/mini")
    rc, ac = named_index("render_controllers", "render_controllers"), named_index("animation_controllers", "animation_controllers")
    new_rc, new_ac, made = {}, {}, []
    rename = lambda o: json.loads(re.sub(r"((?:query|q)\.property\(')minecraft:", rf"\1{NS}:", json.dumps(o)))
    has_prop = lambda o: re.search(r"(query|q)\.property\('minecraft:", json.dumps(o)) is not None
    def fix_name(name, table, new):
        if name in table and has_prop(table[name]):
            fresh = f"{name}.{NS}"; new[fresh] = rename(table[name]); return fresh
        return name
    for name, server in all_mobs.items():
        d = client_file(name)
        if not d: continue
        d = rename(copy.deepcopy(d))
        for k in ("identifier", "min_engine_version", "spawn_egg"): d.pop(k, None)
        d["render_controllers"] = [fix_name(r, rc, new_rc) if isinstance(r, str) else {fix_name(k, rc, new_rc): v for k, v in r.items()} for r in d["render_controllers"]]
        if "animations" in d: d["animations"] = {k: fix_name(v, ac, new_ac) for k, v in d["animations"].items()}
        if "animation_controllers" in d: d["animation_controllers"] = [{k: fix_name(v, ac, new_ac) for k, v in a.items()} if isinstance(a, dict) else fix_name(a, ac, new_ac) for a in d["animation_controllers"]]
        scripts = d.setdefault("scripts", {}); size = f"q.property('{NS}:size')"
        old = scripts.get("scale"); scripts["scale"] = f"({old}) * {size}" if old else size
        write(f"{RP}/entity/mini/{name}.json", client_entity(f"{NS}:mini_{name}", d), True)
        props = {f"{NS}:size": {"type": "float", "range": [0.0, 4.0], "default": MINI, "client_sync": True}}
        for k, v in server["minecraft:entity"]["description"].get("properties", {}).items():
            start = v.get("default")
            if isinstance(start, str) and start not in v.get("values", []): start = {"bool": False, "enum": (v.get("values") or [None])[0]}.get(v["type"], (v.get("range") or [0])[0])
            props[k.replace("minecraft:", f"{NS}:")] = {**v, "default": start, "client_sync": True}
        ent = display_entity(f"{NS}:mini_{name}", props); e = ent["minecraft:entity"]
        e["components"].pop("minecraft:body_rotation_blocked")
        groups = {f"{NS}:baby": {"minecraft:is_baby": {}}}
        for comp, short in (("minecraft:variant", "variant"), ("minecraft:mark_variant", "mark"), ("minecraft:skin_id", "skin"), ("minecraft:color", "color")):
            for v in values(server, comp): groups[f"{NS}:{short}_{v}"] = {comp: {"value": v}}
        e["component_groups"] = groups
        e["events"] = {g: {"add": {"component_groups": [g]}} for g in groups}
        write(f"{BP}/entities/mini/{name}.json", ent, True); made.append(name)
    write(f"{RP}/render_controllers/puppets.rc.json", {"format_version": "1.10.0", "render_controllers": new_rc}, True)
    write(f"{RP}/animation_controllers/puppets.ac.json", {"format_version": "1.10.0", "animation_controllers": new_ac}, True)
    return made

# --------------------------------------------------------------------------- camera
def cameras():
    clean(f"{BP}/cameras")
    for i, s in enumerate(SIZES):
        if i == NORMAL: continue
        for view, radius in (("third", max(0.35, 3.2 * s) if s < 1 else 3.2 * s), ("eye", max(0.1, 0.12 * s))):
            write(f"{BP}/cameras/presets/{view}_{i}.json", {"format_version": "1.26.50", "minecraft:camera_preset": {"identifier": f"{NS}:{view}_{i}", "inherit_from": "minecraft:follow_orbit",
                "view_offset": [0.0, 0.0], "entity_offset": [0.0, round(1.62 * (s - 1), 4), 0.0], "radius": round(radius, 3), "player_effects": True}})
            write(f"{BP}/cameras/presets/{view}_{i}_feet.json", {"format_version": "1.26.50", "minecraft:camera_preset": {"identifier": f"{NS}:{view}_{i}_feet", "inherit_from": f"{NS}:{view}_{i}",
                "entity_offset": [0.0, round(1.62 * s, 4), 0.0]}})

# --------------------------------------------------------------------------- run
CAT = Catalog(SAMPLES)
CARVE = CAT.carveable()

if __name__ == "__main__":
    player(); all_mobs = mobs(); mob_sizes(all_mobs); cameras(); voxels()
    masks = shapes(); carved_block(masks); looks = miniature(); made = puppets(all_mobs)
    js = "// Generated by tools/generate.py. Do not edit.\n"
    write(f"{BP}/scripts/generated/blocks.js", js + f"export const CARVE = {json.dumps(list(CARVE))};\nexport const LOOKS = {json.dumps(looks, separators=(',', ':'))};\nexport const MOBS = {json.dumps(list(all_mobs))};\nexport const BASE_SCALE = {json.dumps({n: base_scale(d) for n, d in all_mobs.items() if base_scale(d) != 1})};\nexport const NATURAL = {json.dumps({n: list(natural_groups(d)) for n, d in all_mobs.items() if natural_groups(d)})};\nexport const PROPERTIES = {json.dumps({n: list(d["minecraft:entity"]["description"]["properties"]) for n, d in all_mobs.items() if d["minecraft:entity"]["description"].get("properties")})};\nexport const PUPPETS = {json.dumps(made)};\nexport const MINI = {MINI};\n")
    write(f"{BP}/scripts/generated/shapes.js", js + "// Pairs of 32-bit halves: cells removed from the block by each collision shape.\nexport const SHAPES = " + json.dumps([v for m in masks for v in (m & 0xFFFFFFFF, m >> 32)], separators=(",", ":")) + ";\n")
    print(len(all_mobs), "mobs,", len(made), "puppets,", len(CARVE), "carveable,", len(masks), "shapes, max boxes", max(len(solid_boxes(m)) for m in masks))
    from art import run; run(RP, BP)
