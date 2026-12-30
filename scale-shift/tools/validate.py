"""Checks that everything the packs refer to exists. Usage: python3 tools/validate.py <bedrock-samples folder> [file.mcaddon]"""
import glob, json, os, re, sys, uuid, zipfile
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); SAMPLES = sys.argv[1]
BP, RP, VR = f"{ROOT}/BP", f"{ROOT}/RP", f"{SAMPLES}/resource_pack"; sys.path.insert(0, HERE)
from generate import load  # tolerant reader for vanilla files
problems = []
def need(ok, *what):
    if not ok: problems.append(" ".join(map(str, what)))
def files(base, pattern): return sorted(glob.glob(f"{base}/{pattern}", recursive=True))
def walk(o, key=None):
    if isinstance(o, dict):
        for k, v in o.items(): yield from walk(v, k)
    elif isinstance(o, list):
        for v in o: yield from walk(v, key)
    else: yield key, o

ours = {}
for f in files(BP, "**/*.json") + files(RP, "**/*.json"):
    try: ours[os.path.relpath(f, ROOT)] = json.load(open(f))
    except ValueError as e: need(False, "invalid JSON", f, e)
get = lambda prefix: {k: v for k, v in ours.items() if k.startswith(prefix)}

# manifests
bm, rm = ours["BP/manifest.json"], ours["RP/manifest.json"]; ids = [m["header"]["uuid"] for m in (bm, rm)] + [x["uuid"] for m in (bm, rm) for x in m["modules"]]
need(len(set(ids)) == len(ids) and all(str(uuid.UUID(i)) == i for i in ids), "UUIDs must be valid and unique", ids)
for a, b in ((bm, rm), (rm, bm)): need(any(d.get("uuid") == b["header"]["uuid"] and d["version"] == b["header"]["version"] for d in a["dependencies"]), "manifest dependency does not match", a["header"]["name"])
need(bm["header"]["version"] == rm["header"]["version"], "versions differ"); need(os.path.exists(f"{BP}/{next(m['entry'] for m in bm['modules'] if m['type'] == 'script')}"), "script entry missing")
for p in (BP, RP): need(os.path.exists(f"{p}/pack_icon.png"), "pack_icon missing", p)

# what vanilla and we define
def names(pattern, key, own):
    out = set()
    for f in files(VR, pattern): out |= set((load(f).get(key) or {}))
    for d in get(own).values(): out |= set(d.get(key) or {})
    return out
def geometries():
    out = set()
    for f in files(VR, "models/**/*.json"):
        d = load(f); out |= {k.split(":")[0] for k in d if k.startswith("geometry.")} | {g["description"]["identifier"] for g in d.get("minecraft:geometry", [])}
    return out | {g["description"]["identifier"] for d in get("RP/models/").values() for g in d["minecraft:geometry"]}
textures = {os.path.relpath(f, b).rsplit(".", 1)[0] for b in (VR, RP) for f in files(b, "textures/**/*.*") if f.endswith((".png", ".tga"))}
geos, anims = geometries(), names("animations/**/*.json", "animations", "RP/animations/") | names("animation_controllers/**/*.json", "animation_controllers", "RP/animation_controllers/")
# Vanilla files name a few things that only exist in older layers of the game's own packs.
vanilla_text = "".join(open(f).read() for f in files(VR, "entity/*.json")); layered = lambda n: f'"{n}"' in vanilla_text
controllers = {}
for f in files(VR, "render_controllers/**/*.json"): controllers.update(load(f).get("render_controllers", {}))
for d in get("RP/render_controllers/").values(): controllers.update(d["render_controllers"])
own_anims = {k: v for p in ("RP/animations/", "RP/animation_controllers/") for d in get(p).values() for k, v in {**d.get("animations", {}), **d.get("animation_controllers", {})}.items()}

# entities
server = {d["minecraft:entity"]["description"]["identifier"]: d["minecraft:entity"] for d in get("BP/entities/").values()}
client = {d["minecraft:client_entity"]["description"]["identifier"]: d["minecraft:client_entity"]["description"] for d in get("RP/entity/").values()}
for i in server:
    if i.startswith("scaleshift:"): need(i in client, "no client entity for", i)
for i, e in server.items():
    for ev, body in (e.get("events") or {}).items():
        for k, v in walk(body):
            if k == "component_groups": need(v in e["component_groups"] or not v.startswith("scaleshift:"), i, ev, "uses unknown group", v)
for i, d in client.items():
    need(i in server, "client entity without server entity", i); props = server.get(i, {}).get("description", {}).get("properties", {})
    for t in d.get("textures", {}).values(): need(t in textures, i, "texture missing:", t)
    for g in d.get("geometry", {}).values(): need(g in geos, i, "geometry missing:", g)
    for a in d.get("animations", {}).values(): need(a in anims or layered(a), i, "animation missing:", a)
    for a in d.get("animation_controllers", []): a = next(iter(a.values())) if isinstance(a, dict) else a; need(a in anims or layered(a), i, "animation controller missing:", a)
    for a in d.get("scripts", {}).get("animate", []): a = next(iter(a)) if isinstance(a, dict) else a; need(a in d.get("animations", {}), i, "animates unknown", a)
    used = [d]
    for r in d["render_controllers"]:
        r = next(iter(r)) if isinstance(r, dict) else r; need(r in controllers or layered(r), i, "render controller missing:", r)
        if r not in controllers: continue
        used.append(controllers[r])
        for m in re.finditer(r"\b(Texture|Geometry|Material)\.(\w+)", json.dumps(controllers[r]), re.I):
            have = {k.lower() for k in d.get({"texture": "textures", "geometry": "geometry", "material": "materials"}[m[1].lower()], {})}
            need(m[2].lower() in have, i, r, "uses undefined", m[0])
    used += [own_anims[a] for a in d.get("animations", {}).values() if a in own_anims]
    for name in set(re.findall(r"property\('([^']+)'\)", json.dumps(used))): need(name in props and props[name].get("client_sync"), i, "reads unknown property", name)

# blocks and items
items = {d["minecraft:item"]["description"]["identifier"]: d["minecraft:item"] for d in get("BP/items/").values()}; blocks = {d["minecraft:block"]["description"]["identifier"]: d["minecraft:block"] for d in get("BP/blocks/").values()}
it, tt = ours["RP/textures/item_texture.json"]["texture_data"], ours["RP/textures/terrain_texture.json"]["texture_data"]
for t in [*it.values(), *tt.values()]: need(t["textures"] in textures, "texture missing:", t["textures"])
scripts = "\n".join(open(f).read() for f in files(BP, "scripts/**/*.js")); lang = dict(l.rstrip("\n").split("=", 1) for l in open(f"{RP}/texts/en_US.lang") if "=" in l)
for i, d in items.items():
    need(d["components"]["minecraft:icon"] in it, i, "icon missing"); need(f"item.{i}.name" in lang, "name missing for", i)
cull = {d["minecraft:block_culling_rules"]["description"]["identifier"] for d in get("RP/block_culling/").values()}
for i, d in blocks.items():
    need(f"tile.{i}.name" in lang, "name missing for", i); g = d["components"]["minecraft:geometry"]; g = {"identifier": g} if isinstance(g, str) else g
    need(g["identifier"].startswith("minecraft:") or g["identifier"] in geos, i, "geometry missing"); need(g.get("culling") is None or g["culling"] in cull, i, "culling missing")
    for m in d["components"]["minecraft:material_instances"].values(): need(m["texture"] in tt, i, "terrain texture missing", m["texture"])
for i, d in [*items.items(), *blocks.items()]:
    for c in d["components"]:
        if c.startswith("scaleshift:"): need("${NS}:" + c.split(":")[1] + "`," in scripts, "component not registered", c)
known = set(items) | set(blocks); vanilla_items = set(re.findall(r'"name"\s*:\s*"(minecraft:[a-z0-9_.]+)"', open(f"{SAMPLES}/metadata/vanilladata_modules/mojang-items.json").read()))
for f, d in get("BP/recipes/").items():
    r = d["minecraft:recipe_shaped"]; rows = r["pattern"]
    need(len({len(x) for x in rows}) == 1 and set("".join(rows)) - {" "} == set(r["key"]), f, "pattern and key differ")
    for k, v in walk(r):
        if k == "item": need(v in known or v in vanilla_items, f, "unknown item", v)

# particles, fogs, cameras, sounds and texts used by the scripts
particles = {d["particle_effect"]["description"]["identifier"]: d["particle_effect"] for d in get("RP/particles/").values()}
for i, d in particles.items(): need(d["description"]["basic_render_parameters"]["texture"] in textures, i, "texture missing")
for n in set(re.findall(r'show\("(\w+)"', scripts)) | set(re.findall(r"(?:spawnParticle|)\(`\$\{NS\}:(outline|puff|halo|infall|warp|shockwave|flash)`", scripts)): need(f"scaleshift:{n}" in particles, "particle missing", n)
sounds = load(f"{VR}/sounds/sound_definitions.json"); sounds = sounds.get("sound_definitions", sounds)
for n in set(re.findall(r'playSound\("([\w.]+)"', scripts)): need(n in sounds, "sound missing", n)
for n in re.findall(r"\$\{NS\}:event_horizon", scripts)[:1]: need(any(d["minecraft:fog_settings"]["description"]["identifier"] == "scaleshift:event_horizon" for d in get("RP/fogs/").values()), "fog missing")
said = {f"scaleshift.{k}" for k in re.findall(r'tell\(\w+, "([\w.]+)"', scripts)} | {f"scaleshift.dome.{k}" for k in re.findall(r'say\(\w+, "(\w+)"', scripts)} | {f"scaleshift.dome.{k}" for k in re.findall(r'problem: "(\w+)"', scripts)} | {f"scaleshift.{k}" for k in re.findall(r"translate: `\$\{NS\}\.([\w.]+)`", scripts)}
for k in said: need(k in lang, "text missing", k)
cams = {d["minecraft:camera_preset"]["identifier"] for d in get("BP/cameras/").values()}
need(cams == {f"scaleshift:{v}_{t}{a}" for v in ("third", "eye") for t in range(12) if t != 7 for a in ("", "_feet")}, "camera presets differ from what the scripts use")

# the package
if len(sys.argv) > 2:
    with zipfile.ZipFile(sys.argv[2]) as z:
        inside = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
    source = {os.path.relpath(f, ROOT): open(f, "rb").read() for p in (BP, RP) for f in files(p, "**/*.*") if os.path.isfile(f)}
    need(inside == source, "package differs from the source:", sorted(set(inside) ^ set(source))[:10]); need(all(n.startswith(("BP/", "RP/")) for n in inside), "package has other files")
print("\n".join(problems[:60]) or f"OK: {len(ours)} JSON files, {len(server)} entities, {len(blocks)} blocks, {len(items)} items, {len(textures)} textures known"); sys.exit(bool(problems))
