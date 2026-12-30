// Bedrock keeps the first person camera at normal height, so every other size uses its own orbit camera.
import { EasingType, system } from "@minecraft/server";
import { FormRejectError, ModalFormData } from "@minecraft/server-ui";
import { NORMAL, NS, SIZES, everyPlayer, guard } from "../core.js";

const VIEWS = ["third", "eye", "free"], ANCHORS = ["head", "feet"];
/** @returns {string} */
const pref = (player, name, values) => { const v = player.getDynamicProperty(`${NS}:${name}`); return values.includes(v) ? v : values[0]; };
const free = new Map(), custom = new Set();

export function applyCamera(player, tier) {
  free.delete(player.id);
  if (tier === NORMAL) { if (custom.delete(player.id)) player.camera.clear(); return; }
  custom.add(player.id);
  const view = pref(player, "view", VIEWS);
  if (view === "free") free.set(player.id, tier);
  else player.camera.setCamera(`${NS}:${view}_${tier}${pref(player, "anchor", ANCHORS) === "feet" ? "_feet" : ""}`);
}

/** A player who leaves with a menu open is not an error. */
export const menuFailed = (e) => { if (!(e instanceof FormRejectError)) console.error(`[Scale Shift] menu: ${e}`); };

export async function cameraMenu(player, tier) {
  const t = (k) => ({ translate: `${NS}.camera.${k}` });
  const form = new ModalFormData().title(t("title"))
    .dropdown(t("view"), [t("third"), t("eye"), t("smooth")], { defaultValueIndex: VIEWS.indexOf(pref(player, "view", VIEWS)) })
    .dropdown(t("anchor"), ANCHORS.map(t), { defaultValueIndex: ANCHORS.indexOf(pref(player, "anchor", ANCHORS)) });
  const { canceled, formValues } = await form.show(player);
  if (canceled || !player.isValid) return;
  player.setDynamicProperty(`${NS}:view`, VIEWS[formValues[0]]);
  player.setDynamicProperty(`${NS}:anchor`, ANCHORS[formValues[1]]);
  applyCamera(player, tier());
}

// The free camera follows by script: slower, but always at the exact eye height.
system.runInterval(() => {
  if (!free.size) return;
  for (const p of everyPlayer()) {
    const tier = free.get(p.id);
    if (tier === undefined) continue;
    guard("camera", () => {
      const s = SIZES[tier], back = s < 1 ? Math.max(0.3, 2.5 * s) : 2.5 * s, d = p.getViewDirection(), l = p.location;
      p.camera.setCamera("minecraft:free", { location: { x: l.x - d.x * back, y: l.y + 1.62 * s - d.y * back, z: l.z - d.z * back }, rotation: p.getRotation(), easeOptions: { easeTime: 0.1, easeType: EasingType.Linear } });
    });
  }
});
export const forgetCamera = (id) => { free.delete(id); custom.delete(id); };
