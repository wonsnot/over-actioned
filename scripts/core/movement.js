/**
 * Extract a normalized movement record from a Foundry v13 `moveToken` hook movement payload.
 * @param {object | undefined} movement
 * @returns {{ distance: number, action: string, isUndo: boolean, isTeleport: boolean }}
 */
export function extractMove(movement) {
  const passed = movement?.passed;
  const waypoints = Array.isArray(passed?.waypoints) ? passed.waypoints : [];
  const rawDistance = passed?.distance ?? 0;
  const distance = typeof rawDistance === "number" && Number.isFinite(rawDistance) ? rawDistance : 0;
  const lastWaypoint = waypoints.length > 0 ? waypoints[waypoints.length - 1] : undefined;
  const action = lastWaypoint?.action ?? "walk";
  const isUndo = movement?.method === "undo";
  const isTeleport =
    action === "displace" ||
    action === "blink" ||
    waypoints.some((waypoint) => waypoint?.teleport === true);

  return { distance, action, isUndo, isTeleport };
}

/**
 * Accumulate or undo a movement record onto a distance-by-action map without mutating the input.
 * @param {Record<string, number>} distances
 * @param {{ distance: number, action: string, isUndo: boolean, isTeleport: boolean }} rec
 * @returns {Record<string, number>}
 */
export function addMove(distances, rec) {
  const next = distances && typeof distances === "object" ? { ...distances } : {};
  if (!rec || rec.isTeleport) return next;

  const action = rec.action || "walk";
  const current = typeof next[action] === "number" && Number.isFinite(next[action]) ? next[action] : 0;
  const delta = typeof rec.distance === "number" && Number.isFinite(rec.distance) ? rec.distance : 0;

  next[action] = rec.isUndo ? Math.max(0, current - delta) : Math.max(0, current + delta);
  return next;
}

/**
 * Compute total movement actions consumed across all movement types.
 * @param {Record<string, number>} distances
 * @param {(action: string) => number | undefined} speedFor
 * @returns {number}
 */
export function movementActions(distances, speedFor) {
  if (!distances || typeof distances !== "object") return 0;

  let total = 0;
  let hasDistance = false;

  for (const [action, distance] of Object.entries(distances)) {
    if (typeof distance !== "number" || !Number.isFinite(distance) || distance <= 0) continue;
    hasDistance = true;

    const speed = typeof speedFor === "function" ? speedFor(action) : undefined;
    if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0) {
      total += 1;
    } else {
      total += distance / speed;
    }
  }

  if (!hasDistance) return 0;
  return Math.max(1, Math.ceil(total - 1e-9));
}
