import { describe, expect, it } from "vitest";
import { clickPip, freshState } from "../scripts/core/state.js";
import { applyOp, buildFlagUpdate, isAuthorizedRelayOp, relayTarget } from "../scripts/foundry/store.js";

describe("store pure helpers", () => {
  it("applyOp click delegates to clickPip", () => {
    const s0 = { ...freshState(1, 0), movementActions: 2 };
    expect(applyOp(s0, { kind: "click", index: 1 })).toEqual(clickPip(s0, 1));
    expect(applyOp(s0, { kind: "click", index: 2 })).toEqual(clickPip(s0, 2));
  });

  it("applyOp detected is idempotent by messageId", () => {
    const s0 = freshState(1, 0);
    const s1 = applyOp(s0, { kind: "detected", add: 1, messageId: "msg-1" });
    expect(s1.detectedActions).toBe(1);
    expect(s1.processed).toEqual(["msg-1"]);
    expect(s0.detectedActions).toBe(0);
    expect(s0.processed).toEqual([]);

    const s2 = applyOp(s1, { kind: "detected", add: 2, messageId: "msg-1" });
    expect(s2.detectedActions).toBe(1);
    expect(s2.processed).toEqual(["msg-1"]);

    let cur = s0;
    for (let i = 1; i <= 55; i += 1) {
      cur = applyOp(cur, { kind: "detected", add: 1, messageId: `m-${i}` });
    }
    expect(cur.detectedActions).toBe(55);
    expect(cur.processed).toHaveLength(50);
    expect(cur.processed[0]).toBe("m-6");
    expect(cur.processed[49]).toBe("m-55");
  });

  it("applyOp movement sets movementActions", () => {
    const s0 = { ...freshState(2, 1), detectedActions: 1, manualAdjust: -1 };
    const s1 = applyOp(s0, { kind: "movement", value: 2 });
    expect(s1.movementActions).toBe(2);
    expect(s1.detectedActions).toBe(1);
    expect(s1.manualAdjust).toBe(-1);
    expect(s0.movementActions).toBe(0);
  });

  it("applyOp move recomputes from total distance", () => {
    const s0 = freshState(1, 0);
    const speeds = { walk: 25 };
    const walk10 = { distance: 10, action: "walk", isUndo: false, isTeleport: false };

    const s1 = applyOp(s0, { kind: "move", record: walk10, speeds, autoFill: true });
    expect(s1.distances).toEqual({ walk: 10 });
    expect(s1.movementActions).toBe(1);
    expect(s0.distances).toEqual({});

    const s2 = applyOp(s1, { kind: "move", record: walk10, speeds, autoFill: true });
    expect(s2.distances).toEqual({ walk: 20 });
    expect(s2.movementActions).toBe(1);

    const s3 = applyOp(s2, { kind: "move", record: walk10, speeds, autoFill: true });
    expect(s3.distances).toEqual({ walk: 30 });
    expect(s3.movementActions).toBe(2);

    const s4 = applyOp(s3, { kind: "move", record: walk10, speeds, autoFill: false });
    expect(s4.distances).toEqual({ walk: 40 });
    expect(s4.movementActions).toBe(2);
    expect(s3.distances).toEqual({ walk: 30 });
  });

  it("relay without GM returns no-gm", () => {
    expect(relayTarget([{ id: "p1", active: true, isGM: false }])).toBeNull();
    expect(relayTarget([{ id: "gm1", active: false, isGM: true }])).toBeNull();
    expect(relayTarget([])).toBeNull();
    expect(
      relayTarget([
        { id: "p1", active: true, isGM: false },
        { id: "gm1", active: false, isGM: true },
        { id: "gm2", active: true, isGM: true },
      ])
    ).toBe("gm2");
  });

  it("buildFlagUpdate removes stale distance keys and keeps current ones without mutating", () => {
    const rawFlag = {
      ...freshState(1, 0),
      distances: { walk: 15, fly: 20 },
      processed: ["old-msg"],
    };
    const nextState = {
      ...freshState(1, 1),
      distances: { walk: 10 },
      processed: ["new-msg"],
    };

    const update = buildFlagUpdate(rawFlag, nextState);
    expect(update.distances).toEqual({ walk: 10, "-=fly": null });
    expect(update.processed).toEqual(["new-msg"]);
    expect(rawFlag.distances).toEqual({ walk: 15, fly: 20 });
    expect(nextState.distances).toEqual({ walk: 10 });
    expect(update).not.toBe(nextState);
    expect(update.processed).not.toBe(nextState.processed);

    // Turn rollover with empty distances removes all previous keys
    const rollover = buildFlagUpdate(rawFlag, freshState(2, 0));
    expect(rollover.distances).toEqual({ "-=walk": null, "-=fly": null });

    // Undefined / missing / non-plain rawFlag distances emit no spurious deletions
    expect(buildFlagUpdate(undefined, nextState).distances).toEqual({ walk: 10 });
    expect(buildFlagUpdate({ distances: ["bad"] }, nextState).distances).toEqual({ walk: 10 });
    expect(buildFlagUpdate({ distances: null }, nextState).distances).toEqual({ walk: 10 });

    // Foundry v14 ForcedDeletion operator used when provided (no legacy -=key syntax)
    const sentinel = { __forcedDeletion: true };
    const v14Update = buildFlagUpdate(rawFlag, nextState, () => sentinel);
    expect(v14Update.distances).toEqual({ walk: 10, fly: sentinel });
    expect("-=fly" in v14Update.distances).toBe(false);
  });

  it("isAuthorizedRelayOp allows only GM or owner click ops with non-negative integer index", () => {
    const gm = { id: "gm1", isGM: true };
    const player = { id: "p1", isGM: false };

    // Valid clicks
    expect(isAuthorizedRelayOp(gm, false, { kind: "click", index: 0 })).toBe(true);
    expect(isAuthorizedRelayOp(player, true, { kind: "click", index: 2 })).toBe(true);

    // Unauthorized senders
    expect(isAuthorizedRelayOp(player, false, { kind: "click", index: 0 })).toBe(false);
    expect(isAuthorizedRelayOp(null, true, { kind: "click", index: 0 })).toBe(false);
    expect(isAuthorizedRelayOp(undefined, false, { kind: "click", index: 0 })).toBe(false);

    // Disallowed op kinds
    expect(isAuthorizedRelayOp(gm, true, { kind: "detected", add: 1 })).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, { kind: "move", record: {} })).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, { kind: "movement", value: 1 })).toBe(false);
    expect(isAuthorizedRelayOp(player, true, { kind: "detected", add: 1 })).toBe(false);

    // Invalid op shapes / indices
    expect(isAuthorizedRelayOp(gm, true, null)).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, [])).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, { kind: "click", index: -1 })).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, { kind: "click", index: 1.5 })).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, { kind: "click", index: "0" })).toBe(false);
    expect(isAuthorizedRelayOp(gm, true, { kind: "click", index: NaN })).toBe(false);
  });

  it("applyOp detected ignores non-finite add values", () => {
    const s0 = freshState(1, 0);
    expect(applyOp(s0, { kind: "detected", add: NaN, messageId: "m1" })).toBe(s0);
    expect(applyOp(s0, { kind: "detected", add: undefined, messageId: "m2" })).toBe(s0);
    expect(applyOp(s0, { kind: "detected", add: Infinity, messageId: "m3" })).toBe(s0);
  });
});
