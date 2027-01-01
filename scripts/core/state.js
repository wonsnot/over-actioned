/**
 * Create a zeroed turn state for the given combat round and turn index.
 * @param {number} round
 * @param {number} turn
 * @returns {{
 *   round: number,
 *   turn: number,
 *   movementActions: number,
 *   detectedActions: number,
 *   manualAdjust: number,
 *   overspent: boolean,
 *   overspendSeq: number,
 *   processed: string[],
 *   distances: Record<string, number>
 * }}
 */
export function freshState(round, turn) {
  return {
    round,
    turn,
    movementActions: 0,
    detectedActions: 0,
    manualAdjust: 0,
    overspent: false,
    overspendSeq: 0,
    processed: [],
    distances: {},
  };
}

function cloneState(state, overrides = {}) {
  return {
    ...state,
    ...overrides,
    processed: Array.isArray(state.processed) ? [...state.processed] : [],
    distances:
      state.distances && typeof state.distances === "object"
        ? { ...state.distances }
        : {},
  };
}

/**
 * Read persisted turn state if it matches the active round/turn; otherwise return a fresh state.
 * @param {object | undefined} raw
 * @param {number} round
 * @param {number} turn
 */
export function readState(raw, round, turn) {
  if (!raw || typeof raw !== "object" || raw.round !== round || raw.turn !== turn) {
    return freshState(round, turn);
  }
  return cloneState({ ...freshState(round, turn), ...raw, round, turn });
}

/**
 * Total spent actions for the turn, clamped at 0.
 * @param {ReturnType<typeof freshState>} state
 * @returns {number}
 */
export function spent(state) {
  return Math.max(0, state.movementActions + state.detectedActions + state.manualAdjust);
}

/**
 * Number of pips to display for the given action budget.
 * @param {ReturnType<typeof freshState>} state
 * @param {number} budget
 * @returns {number}
 */
export function pipCount(state, budget) {
  return Math.max(budget, spent(state));
}

/**
 * Toggle a pip by 0-based index, adjusting only manualAdjust so automated deltas still compose.
 * @param {ReturnType<typeof freshState>} state
 * @param {number} index
 */
export function clickPip(state, index) {
  const target = index < spent(state) ? index : index + 1;
  const manualAdjust = target - (state.movementActions + state.detectedActions);
  return cloneState(state, { manualAdjust });
}

/**
 * Track overspend state and emit `crossed: true` once per upward crossing past budget.
 * @param {ReturnType<typeof freshState>} state
 * @param {number} budget
 * @returns {{ state: ReturnType<typeof freshState>, crossed: boolean }}
 */
export function applyOverspend(state, budget) {
  const total = spent(state);
  if (total > budget && !state.overspent) {
    return {
      state: cloneState(state, {
        overspent: true,
        overspendSeq: state.overspendSeq + 1,
      }),
      crossed: true,
    };
  }
  if (total <= budget) {
    return {
      state: cloneState(state, { overspent: false }),
      crossed: false,
    };
  }
  return {
    state: cloneState(state),
    crossed: false,
  };
}
