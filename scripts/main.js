import "./adapters/pf2e.js";
import { getAdapter } from "./core/adapter-registry.js";
import { MODULE_ID } from "./core/constants.js";
import { initDetection } from "./foundry/detect.js";
import { initSettings, registerSettings } from "./foundry/settings.js";
import { initStore } from "./foundry/store.js";

Hooks.once("init", () => {
  if (!getAdapter(game.system?.id)) return;
  console.log(`${MODULE_ID} | init`);
  registerSettings();
});

Hooks.once("ready", async () => {
  if (!getAdapter(game.system?.id)) return;
  initStore();
  initDetection();
  try {
    await initSettings();
  } catch (err) {
    console.warn(`${MODULE_ID} | failed to sync auto-fill setting`, err);
  }
});
