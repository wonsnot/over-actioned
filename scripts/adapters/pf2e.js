import { registerAdapter } from "../core/adapter-registry.js";

const IGNORED_CONTEXT_TYPES = new Set([
  "damage-roll",
  "saving-throw",
  "flat-check",
  "initiative",
]);

const SPECIAL_SPEED_ACTIONS = new Set(["fly", "swim", "climb", "burrow"]);

const STRIKE_SUPPRESSION_MS = 30000;

const SUGGESTION_KEYS = [
  "OVERACTIONED.Suggest.Strike",
  "OVERACTIONED.Suggest.Stride",
  "OVERACTIONED.Suggest.RaiseShield",
  "OVERACTIONED.Suggest.Seek",
  "OVERACTIONED.Suggest.TakeCover",
];

/**
 * Compute an actor's PF2e action budget from condition summary values.
 * @param {{ quickened?: boolean, slowed?: number, stunned?: number }} [conditions]
 * @returns {number}
 */
export function budgetFromConditions({ quickened = false, slowed = 0, stunned = 0 } = {}) {
  return Math.max(0, 3 + (quickened ? 1 : 0) - slowed - stunned);
}

/**
 * Read PF2e conditions from an actor and compute its turn action budget.
 * @param {object} actor
 * @returns {number}
 */
function budget(actor) {
  const conditions = Array.isArray(actor?.itemTypes?.condition) ? actor.itemTypes.condition : [];
  let quickened = false;
  let slowed = 0;
  let stunned = 0;

  for (const condition of conditions) {
    const slug = condition?.slug;
    const value = Number(condition?.system?.value?.value ?? 0);
    if (slug === "quickened") {
      quickened = true;
    } else if (slug === "slowed" && Number.isFinite(value)) {
      slowed = Math.max(slowed, value);
    } else if (slug === "stunned" && Number.isFinite(value)) {
      stunned = Math.max(stunned, value);
    }
  }

  return budgetFromConditions({ quickened, slowed, stunned });
}

/**
 * Extract a plain message descriptor from a PF2e ChatMessage.
 * @param {object} message
 * @returns {import("../core/adapter-registry.js").MsgDesc | null}
 */
function describeMessage(message) {
  const pf2e = message?.flags?.pf2e ?? message?.flags?.system;
  if (!pf2e) return null;

  const context = pf2e.context ?? null;
  const origin = pf2e.origin ?? null;
  const item =
    message.item ??
    (origin?.uuid && typeof fromUuidSync === "function" ? fromUuidSync(origin.uuid) : null);

  const options = Array.isArray(context?.options) ? context.options : [];
  const actionSlugs = [];
  for (const option of options) {
    if (typeof option === "string" && option.startsWith("action:")) {
      actionSlugs.push(option.slice("action:".length));
    }
  }

  return {
    messageId: message.id ?? null,
    actorId: message.actor?.id ?? message.speaker?.actor ?? null,
    tokenId: message.speaker?.token ?? null,
    contextType: context?.type ?? null,
    originType: origin?.type ?? item?.type ?? null,
    actionType: item?.system?.actionType?.value ?? null,
    actions: item?.system?.actions?.value ?? null,
    spellTime: item?.system?.time?.value ?? null,
    actionSlugs,
    lookupCost: (slug) =>
      typeof game !== "undefined" ? game.pf2e?.actions?.get?.(slug)?.cost ?? null : null,
  };
}

/**
 * Determine the action cost and kind from a normalized PF2e message descriptor.
 * @param {import("../core/adapter-registry.js").MsgDesc | null} desc
 * @returns {import("../core/adapter-registry.js").ActionCostResult | null}
 */
export function costFromDescriptor(desc) {
  if (!desc) return null;

  const { contextType, originType, actionType, actions, spellTime, actionSlugs, lookupCost } = desc;

  if (contextType && IGNORED_CONTEXT_TYPES.has(contextType)) {
    return null;
  }

  if (contextType === "attack-roll") {
    if (originType === "weapon" || originType === "melee") {
      return { cost: 1, kind: "strike" };
    }
    return null;
  }

  if (originType === "spell" && (contextType == null || contextType === "spell-cast")) {
    if (spellTime === 1 || spellTime === 2 || spellTime === 3) {
      return { cost: spellTime, kind: "spell" };
    }
    const time = typeof spellTime === "string" ? spellTime.trim() : "";
    const singleMatch = time.match(/^([123])(?:\s*actions?)?$/i);
    if (singleMatch) {
      return { cost: Number(singleMatch[1]), kind: "spell" };
    }
    const rangeMatch = time.match(/^([123])\s*(?:to|or|-|–)\s*\d+(?:\s*actions?)?$/i);
    if (rangeMatch) {
      return { cost: Number(rangeMatch[1]), kind: "spell" };
    }
    return null;
  }

  if ((originType === "action" || originType === "feat") && contextType == null) {
    if (actionType === "action") {
      return { cost: actions ?? 1, kind: "activity" };
    }
    return null;
  }

  if (contextType === "skill-check" && Array.isArray(actionSlugs) && typeof lookupCost === "function") {
    for (const slug of actionSlugs) {
      const cost = lookupCost(slug);
      if (typeof cost === "number" && Number.isFinite(cost) && cost >= 1 && cost <= 3) {
        return { cost, kind: "action" };
      }
    }
    return null;
  }

  return null;
}

/**
 * Decide whether a detected action result should be counted, suppressing follow-up strikes
 * after a 2+ action activity within a 30-second window. Does not mutate `suppress`.
 * @param {import("../core/adapter-registry.js").ActionCostResult | null} result
 * @param {string} actorId
 * @param {number} now
 * @param {Map<string, number>} [suppress]
 * @returns {{ count: boolean, suppress: Map<string, number> }}
 */
export function shouldCount(result, actorId, now, suppress = new Map()) {
  const next = new Map(suppress);
  if (!result) return { count: false, suppress: next };

  if (result.kind === "activity" && result.cost >= 2) {
    next.set(actorId, now + STRIKE_SUPPRESSION_MS);
    return { count: true, suppress: next };
  }

  if (result.kind === "strike") {
    const until = next.get(actorId) ?? 0;
    return { count: !(now < until), suppress: next };
  }

  return { count: true, suppress: next };
}

/**
 * Return the timestamp until which movement should be suppressed for an actor, or 0.
 * @param {string} actorId
 * @param {Map<string, number>} suppress
 * @returns {number}
 */
export function suppressMovementUntil(actorId, suppress) {
  return suppress?.get?.(actorId) ?? 0;
}

function positiveFinite(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Read the PF2e movement speed in feet for a given Foundry movement action.
 * Supports PF2e v7+ (`system.movement.speeds`) with fallback to legacy `system.attributes.speed`.
 * @param {object} actor
 * @param {string} action
 * @returns {number}
 */
export function speedFor(actor, action) {
  const isLand = action === "walk" || action === "land" || action === "stride";
  const key = isLand ? "land" : SPECIAL_SPEED_ACTIONS.has(action) ? action : null;
  if (!key) return 0;

  const modernEntry = actor?.system?.movement?.speeds?.[key];
  const modernValue = positiveFinite(modernEntry?.value ?? modernEntry?.total);
  if (modernValue > 0) return modernValue;

  const legacySpeed = actor?.system?.attributes?.speed;
  if (!legacySpeed) return 0;

  if (isLand) {
    return positiveFinite(legacySpeed.total ?? legacySpeed.value);
  }

  const otherSpeeds = Array.isArray(legacySpeed.otherSpeeds) ? legacySpeed.otherSpeeds : [];
  const entry = otherSpeeds.find((s) => s?.type === key);
  return positiveFinite(entry?.total ?? entry?.value);
}

/**
 * Return PF2e suggestion i18n keys.
 * @returns {string[]}
 */
function suggestions() {
  return [...SUGGESTION_KEYS];
}

/** @type {import("../core/adapter-registry.js").SystemAdapter} */
export const pf2eAdapter = {
  budget,
  describeMessage,
  costFromDescriptor,
  speedFor,
  suggestions,
};

registerAdapter("pf2e", pf2eAdapter);
