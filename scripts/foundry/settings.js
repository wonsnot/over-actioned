import { MODULE_ID } from "../core/constants.js";
import { OPT_OUT_NOBODY, canOptOut } from "../core/permissions.js";

const SETTING_NPC_VISIBILITY = "npcVisibility";
const SETTING_OPT_OUT_ROLE = "optOutRole";
const SETTING_AUTO_FILL = "autoFill";
const FLAG_AUTO_FILL_OFF = "autoFillOff";

/**
 * Mirror the client auto-fill setting onto the current user's flags so the GM can read it.
 * @param {boolean} enabled
 * @returns {Promise<unknown> | undefined}
 */
function syncAutoFillFlag(enabled) {
  if (!game.user) return undefined;
  return game.user.setFlag(MODULE_ID, FLAG_AUTO_FILL_OFF, !enabled);
}

/**
 * Register world and client settings for Over-Actioned.
 */
export function registerSettings() {
  game.settings.register(MODULE_ID, SETTING_NPC_VISIBILITY, {
    name: "OVERACTIONED.Settings.NpcVisibility.Name",
    hint: "OVERACTIONED.Settings.NpcVisibility.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      gm: "OVERACTIONED.Settings.NpcVisibility.GM",
      all: "OVERACTIONED.Settings.NpcVisibility.All",
    },
    default: "gm",
    onChange: () => globalThis.ui?.combat?.render?.(),
  });

  game.settings.register(MODULE_ID, SETTING_OPT_OUT_ROLE, {
    name: "OVERACTIONED.Settings.OptOutRole.Name",
    hint: "OVERACTIONED.Settings.OptOutRole.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      1: "OVERACTIONED.Settings.OptOutRole.Player",
      2: "OVERACTIONED.Settings.OptOutRole.Trusted",
      3: "OVERACTIONED.Settings.OptOutRole.Assistant",
      [String(OPT_OUT_NOBODY)]: "OVERACTIONED.Settings.OptOutRole.Nobody",
    },
    default: String(OPT_OUT_NOBODY),
  });

  game.settings.register(MODULE_ID, SETTING_AUTO_FILL, {
    name: "OVERACTIONED.Settings.AutoFill.Name",
    hint: "OVERACTIONED.Settings.AutoFill.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: (value) => {
      void syncAutoFillFlag(Boolean(value));
    },
  });
}

/**
 * Sync the current client's auto-fill preference to its user flag once Foundry is ready.
 * @returns {Promise<unknown> | undefined}
 */
export function initSettings() {
  return syncAutoFillFlag(Boolean(game.settings.get(MODULE_ID, SETTING_AUTO_FILL)));
}

/**
 * Return the configured NPC pip visibility setting.
 * @returns {"gm" | "all"}
 */
export function getNpcVisibility() {
  return game.settings.get(MODULE_ID, SETTING_NPC_VISIBILITY);
}

/**
 * Return the configured minimum role allowed to opt out of auto-fill.
 * @returns {number}
 */
export function getOptOutRole() {
  return Number(game.settings.get(MODULE_ID, SETTING_OPT_OUT_ROLE));
}

/**
 * Determine whether automatic action filling (chat cards and token movement) is allowed for a combatant.
 * @param {{ hasPlayerOwner?: boolean, actor?: { testUserPermission?: (user: object, level: string) => boolean } | null }} combatant
 * @returns {boolean}
 */
export function autoFillAllowed(combatant) {
  const optOutRole = getOptOutRole();
  const users = Array.from(game.users ?? []);
  const relevant = combatant?.hasPlayerOwner
    ? users.filter((u) => !u.isGM && combatant.actor?.testUserPermission?.(u, "OWNER"))
    : users.filter((u) => u.active && u.isGM);

  for (const user of relevant) {
    if (canOptOut(user.role, optOutRole) && user.getFlag(MODULE_ID, FLAG_AUTO_FILL_OFF)) {
      return false;
    }
  }
  return true;
}
