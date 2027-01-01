import { getAdapter } from "../core/adapter-registry.js";
import { FLAG_KEY, MODULE_ID } from "../core/constants.js";
import { shouldGetOverspendPopup } from "../core/permissions.js";
import { spent } from "../core/state.js";
import { getState } from "./store.js";

const lastSeq = new Map();

/**
 * Escape a string for safe insertion into HTML markup.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  if (typeof foundry?.utils?.escapeHTML === "function") {
    return foundry.utils.escapeHTML(String(value ?? ""));
  }
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Seed last-seen overspend sequence numbers for all combatants without popping.
 * @param {object | null | undefined} combat
 */
function seedCombat(combat) {
  if (!combat?.combatants) return;
  for (const combatant of combat.combatants) {
    if (!combatant?.id) continue;
    const seq = Number(getState(combatant).overspendSeq ?? 0);
    if (seq === 0) {
      lastSeq.delete(combatant.id);
    } else {
      lastSeq.set(combatant.id, seq);
    }
  }
}

/**
 * Show a non-blocking single-OK DialogV2 prompt when a combatant overspends their turn budget.
 * @param {number} used
 * @param {number} budget
 */
function showOverspendPopup(used, budget) {
  const DialogV2 = foundry?.applications?.api?.DialogV2;
  if (typeof DialogV2?.prompt !== "function") return;

  const title = game.i18n.localize("OVERACTIONED.Overspend.Title");
  const body = game.i18n.format("OVERACTIONED.Overspend.Body", { used, budget });
  const label = game.i18n.localize("OVERACTIONED.Overspend.Ok");

  try {
    void Promise.resolve(
      DialogV2.prompt({
        window: { title },
        content: `<p>${escapeHtml(body)}</p>`,
        ok: { label },
        rejectClose: false,
      })
    ).catch((err) => {
      console.warn(`${MODULE_ID} | overspend popup closed with error`, err);
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | failed to open overspend popup`, err);
  }
}

/**
 * Handle combatant updates and show the overspend popup once per upward crossing.
 * @param {object} combatant
 * @param {object} change
 */
function onUpdateCombatant(combatant, change) {
  if (!combatant?.id) return;
  if (!combatant.parent?.started || combatant.parent.id !== game.combat?.id) return;
  const flatKey = `flags.${MODULE_ID}.${FLAG_KEY}`;
  const flagChange = change?.flags?.[MODULE_ID]?.[FLAG_KEY] ?? change?.[flatKey];
  if (flagChange === undefined) return;

  const state = getState(combatant);
  const newSeq = Number(state.overspendSeq ?? 0);
  if (newSeq === 0) {
    lastSeq.delete(combatant.id);
    return;
  }

  const prev = lastSeq.get(combatant.id) ?? 0;
  lastSeq.set(combatant.id, newSeq);

  if (newSeq <= prev) return;

  const u = {
    isGM: Boolean(game.user?.isGM),
    role: game.user?.role,
    isOwner: Boolean(combatant.isOwner),
  };
  const c = { hasPlayerOwner: Boolean(combatant.hasPlayerOwner) };
  const hasActivePlayerOwner = Array.from(game.users ?? []).some(
    (user) =>
      user?.active &&
      !user.isGM &&
      Boolean(combatant.actor?.testUserPermission?.(user, "OWNER"))
  );
  if (!shouldGetOverspendPopup(u, c, hasActivePlayerOwner)) return;

  const adapter = getAdapter(game.system?.id);
  if (!adapter) return;

  const budget = adapter.budget(combatant.actor);
  const used = spent(state);
  showOverspendPopup(used, budget);
}

/**
 * Seed sequence tracking on turn/round changes so a fresh turn can emit a new popup.
 * @param {object} combat
 * @param {object} change
 */
function onUpdateCombat(combat, change) {
  if (change?.turn !== undefined || change?.round !== undefined) {
    seedCombat(combat);
  }
}

/**
 * Initialize per-client overspend popup tracking. Call inside `ready`.
 */
export function initOverspend() {
  seedCombat(game.combat);
  Hooks.on("combatStart", seedCombat);
  Hooks.on("updateCombat", onUpdateCombat);
  Hooks.on("updateCombatant", onUpdateCombatant);
}
