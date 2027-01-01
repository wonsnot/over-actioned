import { shouldCount, suppressMovementUntil } from "../adapters/pf2e.js";
import { getAdapter } from "../core/adapter-registry.js";
import { MODULE_ID } from "../core/constants.js";
import { extractMove } from "../core/movement.js";
import { autoFillAllowed } from "./settings.js";
import { getState, mutate } from "./store.js";

let suppressMap = new Map();

/**
 * Return the active combatant if combat has started and the current user is the active GM.
 * @returns {{ combat: object, combatant: object } | null}
 */
function activeGMCombatContext() {
  const combat = game.combat;
  if (!combat?.started || !combat.combatant) return null;
  if (game.user !== game.users.activeGM) return null;
  return { combat, combatant: combat.combatant };
}

/**
 * Handle a newly created chat message on the active GM client.
 * @param {object} message
 */
function onCreateChatMessage(message) {
  const ctx = activeGMCombatContext();
  if (!ctx) return;
  const { combatant } = ctx;

  const adapter = getAdapter(game.system?.id);
  if (!adapter) return;

  const desc = adapter.describeMessage(message);
  if (!desc) return;

  const combatantTokenId = combatant.tokenId ?? combatant.token?.id ?? null;
  const combatantActorId = combatant.actorId ?? combatant.actor?.id ?? null;

  if (desc.tokenId) {
    if (desc.tokenId !== combatantTokenId) return;
  } else if (!desc.actorId || desc.actorId !== combatantActorId) {
    return;
  }

  if (!autoFillAllowed(combatant)) return;

  const result = adapter.costFromDescriptor(desc);
  if (!result) return;

  const actorId = desc.actorId ?? combatantActorId;
  const check = shouldCount(result, actorId, Date.now(), suppressMap);
  suppressMap = check.suppress;
  if (!check.count) return;

  void mutate(combatant, {
    kind: "detected",
    add: result.cost,
    messageId: desc.messageId,
  }).catch((err) => {
    console.warn(`${MODULE_ID} | failed to record detected action`, err);
  });
}

/**
 * Handle a Foundry v13 token movement event on the active GM client.
 * Live confirmation of the v13 `moveToken` payload shape is deferred to Task 9's manual checklist.
 * @param {object} tokenDoc
 * @param {object} movement
 */
function onMoveToken(tokenDoc, movement) {
  const ctx = activeGMCombatContext();
  if (!ctx) return;
  const { combat, combatant } = ctx;

  const combatantTokenId = combatant.tokenId ?? combatant.token?.id ?? null;
  if (!tokenDoc?.id || tokenDoc.id !== combatantTokenId) return;

  const combatSceneId = combatant.sceneId ?? combat.scene?.id ?? null;
  const tokenSceneId = tokenDoc.parent?.id ?? null;
  if (combatSceneId && tokenSceneId && combatSceneId !== tokenSceneId) return;

  const adapter = getAdapter(game.system?.id);
  if (!adapter) return;

  const rec = extractMove(movement);
  const combatantActorId = combatant.actorId ?? combatant.actor?.id ?? null;
  if (Date.now() < suppressMovementUntil(combatantActorId, suppressMap)) return;
  if (rec.isTeleport || rec.distance <= 0) return;

  const existingDistances = getState(combatant).distances ?? {};
  const actionKeys = new Set([...Object.keys(existingDistances), rec.action || "walk"]);
  const speeds = {};
  for (const action of actionKeys) {
    const rawSpeed = combatant.actor ? adapter.speedFor(combatant.actor, action) : 0;
    speeds[action] = typeof rawSpeed === "number" && Number.isFinite(rawSpeed) ? rawSpeed : 0;
  }

  void mutate(combatant, {
    kind: "move",
    record: rec,
    speeds,
    autoFill: autoFillAllowed(combatant),
  }).catch((err) => {
    console.warn(`${MODULE_ID} | failed to record token movement`, err);
  });
}

/**
 * Register chat and token movement detection hooks on the active GM client.
 */
export function initDetection() {
  Hooks.on("createChatMessage", onCreateChatMessage);
  Hooks.on("moveToken", onMoveToken);
}
