import { system } from "@minecraft/server";
import { NS } from "./core.js";
import { cannonComponent } from "./blackhole/blackhole.js";
import { carvedComponent } from "./carve/carve.js";
import { benchComponent, domeComponent, packedComponent } from "./dome/dome.js";
import "./dome/view.js";
import "./mining/mining.js";
import { lensComponent } from "./scaling/lens.js";

system.beforeEvents.startup.subscribe(({ blockComponentRegistry: blocks, itemComponentRegistry: items }) => {
  blocks.registerCustomComponent(`${NS}:carved`, carvedComponent);
  blocks.registerCustomComponent(`${NS}:miniaturizer`, benchComponent);
  blocks.registerCustomComponent(`${NS}:dome`, domeComponent);
  items.registerCustomComponent(`${NS}:lens`, lensComponent);
  items.registerCustomComponent(`${NS}:cannon`, cannonComponent);
  items.registerCustomComponent(`${NS}:packed_dome`, packedComponent);
});
