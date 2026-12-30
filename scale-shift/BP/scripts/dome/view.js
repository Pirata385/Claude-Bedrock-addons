// Live miniature: shows the blocks, mobs and players of a dome inside its glass while somebody is around.
import { system, world } from "@minecraft/server";
import { NS, add, everyPlayer, guard, inPocket, runJob } from "../core.js";
import { LOOKS, MINI, PROPERTIES, PUPPETS } from "../generated/blocks.js";
import { CARVED, read } from "../carve/carve.js";
import { buildClusters, clusterCorner } from "../lib/cluster.js";
import { AREA, cellOrigin, slotAt, toMini } from "../lib/space.js";
import { localScale } from "../scaling/player.js";
import { put, take } from "../displays.js";
import { closeCell, openCell, pocket } from "./interior.js";
import { domes } from "./registry.js";
import { cells } from "./transfer.js";

const RANGE = 24, MOST = 4, CROWD = 24, HAS_PUPPET = new Set(PUPPETS), REASON = "view";
const views = new Map();
const short = (typeId) => typeId.slice(typeId.indexOf(":") + 1);

function lookOf(block) {
  if (block.isAir) return -1;
  return LOOKS[short(block.typeId === CARVED ? read(block)?.type ?? "minecraft:stone" : block.typeId)] ?? -1;
}
function* scan(slot) {
  const d = pocket(), o = cellOrigin(slot), grid = new Int16Array(AREA ** 3).fill(-1);
  for (const c of cells()) { const b = d.getBlock(add(o, c)); if (b) grid[c.x + 16 * c.z + 256 * c.y] = lookOf(b); if (c.x === 15 && c.z % 4 === 3) yield; }
  return buildClusters(grid);
}

class View {
  clusters = new Map(); puppets = new Map(); next = 0; working = false; closed = false;
  constructor(dome) { this.dome = dome; this.dimension = world.getDimension(dome.at.dim); this.base = add(dome.at, { x: 0.5, y: 0, z: 0.5 }); this.origin = cellOrigin(dome.slot); this.ready = false; openCell(dome.slot, REASON).then(() => { this.ready = true; }, (e) => console.warn(`[Scale Shift] miniature: ${e}`)); }
  async refresh() {
    this.working = true;
    try {
      const fresh = await runJob(scan(this.dome.slot));
      if (this.closed) return;
      for (const [c, old] of this.clusters) if (!fresh.has(c) || !old.entity.isValid) { take(old.entity); this.clusters.delete(c); }
      let made = 0;
      for (const [c, want] of fresh) {
        const stamp = `${want.p}|${want.looks}`, old = this.clusters.get(c);
        if (old?.stamp === stamp) continue;
        const corner = add(this.origin, clusterCorner(c)), e = old?.entity ?? put(this.dimension, `${NS}:mini`, add(this.base, toMini(this.origin, { x: corner.x + 2, y: corner.y, z: corner.z + 2 }, MINI)));
        want.p.forEach((v, i) => e.setProperty(`${NS}:p${i}`, v)); want.looks.forEach((v, i) => e.setProperty(`${NS}:l${i}`, v)); e.setProperty(`${NS}:used`, want.looks.length);
        this.clusters.set(c, { entity: e, stamp });
        if (++made % 16 === 0) { await system.waitTicks(1); if (this.closed) return; }
      }
    } finally { this.working = false; }
  }
  follow(slow) {
    const seen = new Set(), volume = { x: AREA, y: AREA, z: AREA }, box = { location: this.origin, volume };
    const real = [...pocket().getPlayers().filter((p) => slotAt(p.location) === this.dome.slot), ...pocket().getEntities({ ...box, excludeTypes: ["minecraft:player"] }).filter((e) => HAS_PUPPET.has(short(e.typeId)))];
    for (const e of real) {
      if (seen.size >= CROWD) break;
      const l = e.location, x = l.x - this.origin.x, z = l.z - this.origin.z, y = l.y - this.origin.y;
      if (x < 0 || z < 0 || y < 0 || x > AREA || z > AREA || y > AREA) continue;
      seen.add(e.id);
      const at = add(this.base, toMini(this.origin, l, MINI)), rotation = { x: 0, y: e.getRotation().y };
      let doll = this.puppets.get(e.id);
      if (!doll?.isValid) { doll = put(this.dimension, e.typeId === "minecraft:player" ? `${NS}:mini_player` : `${NS}:mini_${short(e.typeId)}`, at); this.puppets.set(e.id, doll); dress(e, doll); }
      else if (slow) dress(e, doll);
      doll.teleport(at, { rotation });
    }
    for (const [id, doll] of this.puppets) if (!seen.has(id)) { take(doll); this.puppets.delete(id); }
  }
  close() {
    this.closed = true;
    for (const { entity } of this.clusters.values()) take(entity);
    for (const doll of this.puppets.values()) take(doll);
    closeCell(this.dome.slot, REASON);
  }
}
/** Copies the looks of a mob: size, age, colours and other visible properties. */
export function dress(real, doll) {
  const scale = real.typeId === "minecraft:player" ? localScale(real) : real.getComponent("minecraft:scale")?.value ?? 1;
  const set = (name, value) => { if (doll.getProperty(name) !== value) doll.setProperty(name, value); };
  set(`${NS}:size`, Math.min(4, MINI * scale));
  if (real.typeId === "minecraft:player") return;
  const wear = (event) => { try { doll.triggerEvent(`${NS}:${event}`); } catch { /* this kind has no such look */ } };
  if (real.hasComponent("minecraft:is_baby") && !doll.hasComponent("minecraft:is_baby")) wear("baby");
  /** @type {[any, string][]} */
  const kinds = [["minecraft:variant", "variant"], ["minecraft:mark_variant", "mark"], ["minecraft:skin_id", "skin"], ["minecraft:color", "color"]];
  for (const [component, name] of kinds) {
    const v = real.getComponent(component)?.value;
    if (v !== undefined && doll.getComponent(component)?.value !== v) wear(`${name}_${v}`);
  }
  for (const name of PROPERTIES[short(real.typeId)] ?? []) set(name.replace("minecraft:", `${NS}:`), real.getProperty(name));
}
let clock = 0;
system.runInterval(() => {
  clock += 2;
  if (clock % 20 === 0) guard("views", () => {
    const people = everyPlayer(), near = [];
    for (const dome of domes.values()) {
      if (dome.state !== "placed") continue;
      const distance = Math.min(...people.map((p) => (inPocket(p) ? (slotAt(p.location) === dome.slot ? RANGE : Infinity) : p.dimension.id === dome.at.dim ? Math.hypot(p.location.x - dome.at.x, p.location.y - dome.at.y, p.location.z - dome.at.z) : Infinity)));
      if (distance <= RANGE) near.push({ dome, distance });
    }
    const wanted = new Map(near.sort((a, b) => a.distance - b.distance).slice(0, MOST).map(({ dome }) => [dome.id, dome]));
    for (const [id, view] of views) if (wanted.get(id) !== view.dome) { view.close(); views.delete(id); }
    for (const [id, dome] of wanted) if (!views.has(id) && world.getDimension(dome.at.dim).isChunkLoaded(dome.at)) views.set(id, new View(dome));
  });
  for (const view of views.values()) guard("miniature", () => {
    if (!view.ready) return;
    if (!view.working && clock >= view.next) { view.next = clock + 50; view.refresh().catch((e) => console.warn(`[Scale Shift] miniature: ${e}`)); }
    view.follow(clock % 40 === 0);
  });
}, 2);
