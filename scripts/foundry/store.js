import { getAdapter } from "../core/adapter-registry.js";
import { FLAG_KEY, MODULE_ID } from "../core/constants.js";
import { addMove, movementActions } from "../core/movement.js";
import { applyOverspend, clickPip, readState } from "../core/state.js";

const SOCKET_CHANNEL = `module.${MODULE_ID}`;
const MAX_PROCESSED = 50;
const DEFAULT_BUDGET = 3;
const writeQueues = new Map();

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Build a Foundry `Document#update` flag payload that removes stale distance keys.
 * Uses Foundry v14 `ForcedDeletion` operator when available, falling back to `-=<key>: null` for v13.
 * Never mutates `rawFlag` or `nextState`.
 * @param {object | undefined} rawFlag
 * @param {ReturnType<import("../core/state.js").freshState>} nextState
 * @param {(() => any) | null} [createForcedDeletion]
 * @returns {Record<string, any>}
 */
export function buildFlagUpdate(
  rawFlag,
  nextState,
  createForcedDeletion = typeof globalThis.foundry?.data?.operators?.ForcedDeletion === "function"
    ? () => new globalThis.foundry.data.operators.ForcedDeletion()
    : null
) {
  const nextDistances = isPlainObject(nextState?.distances) ? { ...nextState.distances } : {};
  const distances = { ...nextDistances };
  if (isPlainObject(rawFlag?.distances)) {
    for (const oldKey of Object.keys(rawFlag.distances)) {
      if (!Object.prototype.hasOwnProperty.call(nextDistances, oldKey)) {
        if (typeof createForcedDeletion === "function") {
          distances[oldKey] = createForcedDeletion();
        } else {
          distances[`-=${oldKey}`] = null;
        }
      }
    }
  }
  return {
    ...nextState,
    processed: Array.isArray(nextState?.processed) ? [...nextState.processed] : [],
    distances,
  };
}

/**
 * Check whether a relayed socket op is authorized and matches the allowed client-initiated shape.
 * @param {{ isGM?: boolean } | null | undefined} sender
 * @param {boolean} hasOwnerPermission
 * @param {unknown} op
 * @returns {boolean}
 */
export function isAuthorizedRelayOp(sender, hasOwnerPermission, op) {
  if (!sender) return false;
  if (!sender.isGM && !hasOwnerPermission) return false;
  if (!isPlainObject(op)) return false;
  return op.kind === "click" && Number.isInteger(op.index) && op.index >= 0;
}

/**
 * Serialize async mutations per combatant ID so concurrent updates do not drop writes.
 * @template T
 * @param {string | null | undefined} id
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
function enqueueWrite(id, run) {
  if (id == null) return run();
  const prev = writeQueues.get(id) ?? Promise.resolve();
  const queued = prev.catch(() => {}).then(run);
  const tracked = queued.finally(() => {
    if (writeQueues.get(id) === tracked) {
      writeQueues.delete(id);
    }
  });
  writeQueues.set(id, tracked);
  return tracked;
}

/**
 * Apply a serializable state operation to a turn state without mutating it.
 * @param {ReturnType<import("../core/state.js").freshState>} state
 * @param {{ kind: string, [key: string]: any }} op
 * @returns {ReturnType<import("../core/state.js").freshState>}
 */
export function applyOp(state, op) {
  switch (op?.kind) {
    case "click":
      return clickPip(state, op.index);
    case "movement":
      return {
        ...state,
        movementActions: op.value,
        processed: Array.isArray(state.processed) ? [...state.processed] : [],
        distances:
          state.distances && typeof state.distances === "object"
            ? { ...state.distances }
            : {},
      };
    case "move": {
      const nextDistances = addMove(state.distances, op.record);
      const speeds = op.speeds && typeof op.speeds === "object" ? op.speeds : {};
      const nextMovementActions = op.autoFill
        ? movementActions(nextDistances, (action) => speeds[action] ?? 0)
        : state.movementActions;
      return {
        ...state,
        distances: nextDistances,
        movementActions: nextMovementActions,
        processed: Array.isArray(state.processed) ? [...state.processed] : [],
      };
    }
    case "detected": {
      if (!Number.isFinite(op.add)) return state;
      const processed = Array.isArray(state.processed) ? state.processed : [];
      if (op.messageId != null && processed.includes(op.messageId)) {
        return state;
      }
      const nextProcessed =
        op.messageId != null ? [...processed, op.messageId].slice(-MAX_PROCESSED) : [...processed];
      return {
        ...state,
        detectedActions: state.detectedActions + op.add,
        processed: nextProcessed,
        distances:
          state.distances && typeof state.distances === "object"
            ? { ...state.distances }
            : {},
      };
    }
    default:
      return state;
  }
}

/**
 * Return the ID of an active GM user to relay writes to, or null if none is active.
 * @param {Array<{ id: string, active?: boolean, isGM?: boolean }>} users
 * @returns {string | null}
 */
export function relayTarget(users) {
  const gm = (users ?? []).find((u) => u?.active && u?.isGM);
  return gm?.id ?? null;
}

/**
 * Read the combatant's turn state for its active combat round and turn.
 * @param {object} combatant
 * @returns {ReturnType<import("../core/state.js").freshState>}
 */
export function getState(combatant) {
  const combat = combatant?.combat ?? combatant?.parent ?? game.combat;
  return readState(
    combatant.getFlag(MODULE_ID, FLAG_KEY),
    combat?.round ?? 0,
    combat?.turn ?? 0
  );
}

/**
 * Persist a serializable op on a combatant directly if permitted, or relay to the active GM.
 * @param {object} combatant
 * @param {{ kind: string, [key: string]: any }} op
 * @returns {Promise<"ok" | "relayed" | "no-gm">}
 */
export async function mutate(combatant, op) {
  if (combatant.canUserModify(game.user, "update")) {
    await enqueueWrite(combatant.id, async () => {
      const adapter = getAdapter(game.system?.id);
      const budget = adapter ? adapter.budget(combatant.actor) : DEFAULT_BUDGET;
      const rawFlag =
        typeof combatant.getFlag === "function"
          ? combatant.getFlag(MODULE_ID, FLAG_KEY)
          : undefined;
      const combat = combatant?.combat ?? combatant?.parent ?? game.combat;
      const current = readState(rawFlag, combat?.round ?? 0, combat?.turn ?? 0);
      const next = applyOp(current, op);
      const result = applyOverspend(next, budget);
      await combatant.update({
        [`flags.${MODULE_ID}.${FLAG_KEY}`]: buildFlagUpdate(rawFlag, result.state),
      });
    });
    return "ok";
  }

  const gmId = relayTarget(Array.from(game.users ?? []));
  if (gmId) {
    game.socket.emit(SOCKET_CHANNEL, {
      type: "mutate",
      combatId: combatant.parent?.id ?? combatant.combat?.id ?? null,
      combatantId: combatant.id,
      op,
    });
    return "relayed";
  }

  ui.notifications.warn(game.i18n.localize("OVERACTIONED.NoGM"));
  return "no-gm";
}

/**
 * Register the module socket listener so the active GM executes relayed mutations.
 */
export function initStore() {
  game.socket.on(SOCKET_CHANNEL, async (payload, userId) => {
    if (game.user !== game.users.activeGM) return;
    if (!payload || payload.type !== "mutate" || !payload.op) return;
    const combat = game.combats?.get(payload.combatId);
    const combatant = combat?.combatants?.get(payload.combatantId);
    if (!combatant) return;
    const sender = game.users?.get?.(userId);
    const hasOwnerPermission = Boolean(
      sender && combatant.actor?.testUserPermission?.(sender, "OWNER")
    );
    if (!isAuthorizedRelayOp(sender, hasOwnerPermission, payload.op)) {
      console.warn(`${MODULE_ID} | rejected unauthorized or invalid relayed op`, {
        userId,
        op: payload.op,
      });
      return;
    }
    await mutate(combatant, payload.op);
  });
}
