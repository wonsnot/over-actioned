import { describe, expect, it } from "vitest";
import { addMove, extractMove, movementActions } from "../scripts/core/movement.js";

describe("movement action math", () => {
  it("spec examples with Speed 25", () => {
    const speed25 = () => 25;
    expect(movementActions({}, speed25)).toBe(0);
    expect(movementActions({ walk: 0 }, speed25)).toBe(0);
    expect(movementActions({ walk: 10 }, speed25)).toBe(1);
    expect(movementActions({ walk: 25 }, speed25)).toBe(1);
    expect(movementActions({ walk: 30 }, speed25)).toBe(2);
    expect(movementActions({ walk: 55 }, speed25)).toBe(3);
  });

  it("split drags don't inflate", () => {
    let distances = {};
    distances = addMove(distances, { distance: 10, action: "walk", isUndo: false, isTeleport: false });
    distances = addMove(distances, { distance: 10, action: "walk", isUndo: false, isTeleport: false });
    distances = addMove(distances, { distance: 5, action: "walk", isUndo: false, isTeleport: false });

    expect(distances).toEqual({ walk: 25 });
    expect(movementActions(distances, () => 25)).toBe(1);
  });

  it("mixed types", () => {
    const speeds = { walk: 25, fly: 40 };
    const actions = movementActions({ walk: 15, fly: 20 }, (action) => speeds[action]);
    expect(actions).toBe(2);
  });

  it("undo subtracts distance and does not mutate input", () => {
    const d0 = { walk: 30 };
    const d1 = addMove(d0, { distance: 10, action: "walk", isUndo: true, isTeleport: false });
    expect(d0).toEqual({ walk: 30 });
    expect(d1).toEqual({ walk: 20 });

    const d2 = addMove(d1, { distance: 50, action: "walk", isUndo: true, isTeleport: false });
    expect(d2).toEqual({ walk: 0 });
    expect(movementActions(d2, () => 25)).toBe(0);
  });

  it("teleport ignored and returns new object", () => {
    const d0 = { walk: 10 };
    const d1 = addMove(d0, { distance: 30, action: "blink", isUndo: false, isTeleport: true });
    expect(d1).toEqual({ walk: 10 });
    expect(d1).not.toBe(d0);
  });

  it("zero or missing speed contributes 1 leniently when distance > 0", () => {
    expect(movementActions({ walk: 5 }, () => 0)).toBe(1);
    expect(movementActions({ walk: 5 }, () => undefined)).toBe(1);
    expect(movementActions({ walk: 5 }, () => -10)).toBe(1);
    expect(movementActions({ walk: 5 }, () => Number.NaN)).toBe(1);
    expect(movementActions({ walk: 0 }, () => 0)).toBe(0);
  });

  it("extractMove reads v13 shape", () => {
    expect(
      extractMove({
        method: "dragging",
        passed: { distance: 30, waypoints: [{ action: "walk" }] },
      })
    ).toEqual({
      distance: 30,
      action: "walk",
      isUndo: false,
      isTeleport: false,
    });

    expect(
      extractMove({
        method: "undo",
        passed: { distance: 15, waypoints: [{ action: "walk" }, { action: "fly" }] },
      })
    ).toEqual({
      distance: 15,
      action: "fly",
      isUndo: true,
      isTeleport: false,
    });

    expect(
      extractMove({
        method: "dragging",
        passed: { distance: 30, waypoints: [{ action: "displace" }] },
      }).isTeleport
    ).toBe(true);

    expect(
      extractMove({
        method: "dragging",
        passed: { distance: 30, waypoints: [{ action: "blink" }] },
      }).isTeleport
    ).toBe(true);

    expect(
      extractMove({
        method: "dragging",
        passed: { distance: 30, waypoints: [{ action: "walk", teleport: true }, { action: "walk" }] },
      }).isTeleport
    ).toBe(true);

    expect(extractMove({})).toEqual({
      distance: 0,
      action: "walk",
      isUndo: false,
      isTeleport: false,
    });
  });
});
