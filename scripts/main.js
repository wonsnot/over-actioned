import { MODULE_ID } from "./core/constants.js";

Hooks.once("init", () => console.log(`${MODULE_ID} | init`));
