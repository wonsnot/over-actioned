/**
 * Sentinel role value indicating no user role can opt out of tracking.
 */
export const OPT_OUT_NOBODY = 99;

/**
 * Whether a user can view action pips for a combatant.
 * @param {{ isGM: boolean, role?: number, isOwner: boolean }} user
 * @param {{ hasPlayerOwner: boolean }} combatant
 * @param {"gm" | "all"} [npcVisibility="gm"]
 * @returns {boolean}
 */
export function canSeePips(user, combatant, npcVisibility = "gm") {
  if (user.isGM || combatant.hasPlayerOwner) {
    return true;
  }
  return npcVisibility === "all";
}

/**
 * Whether a user can click action pips to manually adjust spent actions.
 * @param {{ isGM: boolean, role?: number, isOwner: boolean }} user
 * @returns {boolean}
 */
export function canClickPips(user) {
  return Boolean(user.isGM || user.isOwner);
}

/**
 * Whether a user should see the subtle overspend nudge (observers excluded).
 * @param {{ isGM: boolean, role?: number, isOwner: boolean }} user
 * @returns {boolean}
 */
export function canSeeNudge(user) {
  return canClickPips(user);
}

/**
 * Whether a user should receive the overspend popup for a combatant.
 * @param {{ isGM: boolean, role?: number, isOwner: boolean }} user
 * @param {{ hasPlayerOwner: boolean }} combatant
 * @returns {boolean}
 */
export function shouldGetOverspendPopup(user, combatant) {
  if (combatant.hasPlayerOwner) {
    return Boolean(!user.isGM && user.isOwner);
  }
  return Boolean(user.isGM);
}

/**
 * Whether a user with the given Foundry role can opt out under the configured minimum role.
 * @param {number} role
 * @param {number} optOutRole
 * @returns {boolean}
 */
export function canOptOut(role, optOutRole) {
  return role >= optOutRole;
}
