import { describe, expect, it } from "vitest";
import { clickPip, freshState } from "../scripts/core/state.js";
import { applyOp, relayTarget } from "../scripts/foundry/store.js";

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
});
