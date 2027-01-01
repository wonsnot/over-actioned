import { getAdapter } from "../core/adapter-registry.js";
import { MODULE_ID } from "../core/constants.js";
import { canClickPips, canSeeNudge, canSeePips } from "../core/permissions.js";
import { pipCount, spent } from "../core/state.js";
import { getNpcVisibility } from "./settings.js";
import { getState, mutate } from "./store.js";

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
 * Build localized, HTML-escaped tooltip content for the End Turn / Next Turn button.
 * @param {import("../core/adapter-registry.js").SystemAdapter} adapter
 * @param {number} budget
 * @param {number} used
 * @returns {string}
 */
function buildTooltipHtml(adapter, budget, used) {
  const remaining = Math.max(0, budget - used);
  if (remaining === 0) {
    return escapeHtml(game.i18n.localize("OVERACTIONED.NoneLeft"));
  }

  const heading = escapeHtml(
    remaining === 1
      ? game.i18n.localize("OVERACTIONED.RemainingOne")
      : game.i18n.format("OVERACTIONED.Remaining", { n: remaining })
  );

  const keys = typeof adapter.suggestions === "function" ? adapter.suggestions() : [];
  const items = keys
    .map((key) => `<li>${escapeHtml(game.i18n.localize(key))}</li>`)
    .join("");

  return items
    ? `<div>${heading}</div><ul class="oa-tooltip-list">${items}</ul>`
    : `<div>${heading}</div>`;
}

/**
 * Escape a combatant ID for safe use inside a CSS attribute selector.
 * @param {string} id
 * @returns {string}
 */
function escapeSelector(id) {
  return typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(id) : id;
}

/**
 * Inject action pips and end-turn tooltip nudges into the Foundry v13 combat tracker.
 * @param {object} _app
 * @param {unknown} element
 */
function onRenderCombatTracker(_app, element) {
  if (!(element instanceof HTMLElement)) return;

  element.querySelectorAll(".oa-pips").forEach((el) => el.remove());
  for (const btn of element.querySelectorAll('[data-action="nextTurn"]')) {
    btn.removeAttribute("data-tooltip-html");
  }

  const adapter = getAdapter(game.system?.id);
  const combat = game.combat;
  const combatant = combat?.combatant;
  if (!adapter || !combat?.started || !combatant) return;

  const u = {
    isGM: Boolean(game.user?.isGM),
    role: game.user?.role,
    isOwner: Boolean(combatant.isOwner),
  };
  const c = { hasPlayerOwner: Boolean(combatant.hasPlayerOwner) };

  const budget = adapter.budget(combatant.actor);
  const state = getState(combatant);
  const used = spent(state);
  const totalPips = pipCount(state, budget);

  const row = element.querySelector(`li.combatant[data-combatant-id="${escapeSelector(combatant.id)}"]`);
  if (row && combatant.visible !== false && canSeePips(u, c, getNpcVisibility())) {
    const container = document.createElement("div");
    container.className = "oa-pips";
    container.setAttribute("role", "group");

    const clickable = canClickPips(u);
    for (let i = 0; i < totalPips; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "oa-pip";

      const isFilled = i < used;
      const isOver = i >= budget;
      if (isFilled) btn.classList.add("oa-filled");
      if (isOver) btn.classList.add("oa-over");

      btn.textContent = isFilled ? "◆" : "◇";
      btn.setAttribute(
        "aria-label",
        game.i18n.format("OVERACTIONED.PipLabel", { n: i + 1, total: totalPips })
      );
      btn.disabled = !clickable;

      if (clickable) {
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          event.preventDefault();
          void mutate(combatant, { kind: "click", index: i }).catch((err) => {
            console.warn(`${MODULE_ID} | failed to update action pip`, err);
          });
        });
      }

      container.appendChild(btn);
    }

    row.appendChild(container);
  }

  const showNudge = canSeeNudge(u);
  const tooltipHtml = showNudge ? buildTooltipHtml(adapter, budget, used) : null;
  if (showNudge && tooltipHtml !== null) {
    for (const btn of element.querySelectorAll('[data-action="nextTurn"]')) {
      btn.setAttribute("data-tooltip-html", tooltipHtml);
    }
  }
}

/**
 * Re-render the combat tracker when the active combatant changes.
 * @param {object} combatant
 */
function onUpdateCombatant(combatant) {
  if (!game.combat?.started || !combatant?.id) return;
  if (combatant.id !== game.combat.combatant?.id) return;
  ui?.combat?.render?.();
}

/**
 * Re-render the combat tracker when the active combatant's actor updates.
 * @param {object} actor
 */
function onUpdateActor(actor) {
  if (!game.combat?.started || !actor?.id) return;
  const activeActorId = game.combat.combatant?.actorId ?? game.combat.combatant?.actor?.id;
  if (actor.id !== activeActorId) return;
  ui?.combat?.render?.();
}

/**
 * Register combat tracker UI hooks for action pips and end-turn tooltip nudges.
 */
export function initTrackerUI() {
  Hooks.on("renderCombatTracker", onRenderCombatTracker);
  Hooks.on("updateCombatant", onUpdateCombatant);
  Hooks.on("updateActor", onUpdateActor);
  if (ui?.combat?.rendered) {
    ui.combat.render();
  }
}
