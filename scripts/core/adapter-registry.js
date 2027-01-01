/**
 * @typedef {object} ActionCostResult
 * @property {number} cost
 * @property {"strike" | "activity" | "spell" | "action"} kind
 */

/**
 * @typedef {object} MsgDesc
 * @property {string | null} messageId
 * @property {string | null} actorId
 * @property {string | null} tokenId
 * @property {string | null} contextType
 * @property {string | null} originType
 * @property {string | null} actionType
 * @property {number | null} actions
 * @property {string | null} spellTime
 * @property {string[]} actionSlugs
 * @property {(slug: string) => number | null} lookupCost
 */

/**
 * @typedef {object} SystemAdapter
 * @property {(actor: object) => number} budget
 * @property {(message: object) => MsgDesc | null} describeMessage
 * @property {(desc: MsgDesc) => ActionCostResult | null} costFromDescriptor
 * @property {(actor: object, action: string) => number} speedFor
 * @property {() => string[]} suggestions
 */

/** @type {Map<string, SystemAdapter>} */
const adapters = new Map();

/**
 * Register a system adapter by Foundry system ID.
 * @param {string} systemId
 * @param {SystemAdapter} adapter
 */
export function registerAdapter(systemId, adapter) {
  adapters.set(systemId, adapter);
}

/**
 * Retrieve a registered system adapter by Foundry system ID, or null if none exists.
 * @param {string} systemId
 * @returns {SystemAdapter | null}
 */
export function getAdapter(systemId) {
  return adapters.get(systemId) ?? null;
}
