import "./adapters/pf2e.js";
import { MODULE_ID } from "./core/constants.js";
import { initSettings, registerSettings } from "./foundry/settings.js";
import { initStore } from "./foundry/store.js";

Hooks.once("init", () => {
  console.log(`${MODULE_ID} | init`);
  registerSettings();
});

Hooks.once("ready", async () => {
  await initSettings();
  initStore();
});
