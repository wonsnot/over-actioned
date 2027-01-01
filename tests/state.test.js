import { describe, expect, it } from "vitest";
import {
  applyOverspend,
  clickPip,
  freshState,
  pipCount,
  readState,
  spent,
} from "../scripts/core/state.js";

describe("turn state math", () => {
  it("fresh state is zero", () => {
    const s = freshState(1, 0);
    expect(s).toEqual({
      round: 1,
      turn: 0,
      movementActions: 0,
      detectedActions: 0,
      manualAdjust: 0,
      overspent: false,
      overspendSeq: 0,
      processed: [],
      distances: {},
    });
    expect(spent(s)).toBe(0);
    expect(s.distances).toEqual({});
  });

  it("stale turn key reads as fresh", () => {
    const raw = {
      round: 1,
      turn: 2,
      movementActions: 2,
      detectedActions: 1,
      manualAdjust: -1,
      overspent: true,
      overspendSeq: 3,
      processed: ["item-1"],
      distances: { "tok-1": 30 },
    };

    const stale = readState(raw, 2, 2);
    expect(stale.movementActions).toBe(0);
    expect(stale).toEqual(freshState(2, 2));

    const missing = readState(undefined, 3, 1);
    expect(missing).toEqual(freshState(3, 1));

    const current = readState(raw, 1, 2);
    expect(current).toEqual(raw);
    expect(current).not.toBe(raw);
    expect(current.processed).not.toBe(raw.processed);
    expect(current.distances).not.toBe(raw.distances);
  });

  it("spec example — corrections stick", () => {
    const s0 = { ...freshState(1, 0), movementActions: 2 };
    const s1 = clickPip(s0, 1);
    expect(spent(s1)).toBe(1);
    expect(s1.manualAdjust).toBe(-1);
    expect(s0.manualAdjust).toBe(0);

    const recalcSame = { ...s1, movementActions: 2 };
    expect(spent(recalcSame)).toBe(1);

    const recalcMore = { ...s1, movementActions: 3 };
    expect(spent(recalcMore)).toBe(2);
  });

  it("click empty pip fills up to it", () => {
    const s0 = { ...freshState(1, 0), detectedActions: 1 };
    const s1 = clickPip(s0, 2);
    expect(spent(s1)).toBe(3);
    expect(s1.manualAdjust).toBe(2);
    expect(s0.manualAdjust).toBe(0);
  });

  it("spent never negative", () => {
    const s = { ...freshState(1, 0), manualAdjust: -5 };
    expect(spent(s)).toBe(0);
  });

  it("pipCount shows extra pips when over", () => {
    const over = { ...freshState(1, 0), detectedActions: 4 };
    expect(pipCount(over, 3)).toBe(4);

    const under = { ...freshState(1, 0), detectedActions: 1 };
    expect(pipCount(under, 3)).toBe(3);
  });

  it("overspend fires once per crossing", () => {
    const sOver4 = { ...freshState(1, 0), detectedActions: 4 };
    const r1 = applyOverspend(sOver4, 3);
    expect(r1.crossed).toBe(true);
    expect(r1.state.overspent).toBe(true);
    expect(r1.state.overspendSeq).toBe(1);
    expect(sOver4.overspent).toBe(false);

    const sOver5 = { ...r1.state, detectedActions: 5 };
    const r2 = applyOverspend(sOver5, 3);
    expect(r2.crossed).toBe(false);
    expect(r2.state.overspent).toBe(true);
    expect(r2.state.overspendSeq).toBe(1);

    const sBackAt3 = { ...r2.state, detectedActions: 3 };
    const r3 = applyOverspend(sBackAt3, 3);
    expect(r3.crossed).toBe(false);
    expect(r3.state.overspent).toBe(false);
    expect(r3.state.overspendSeq).toBe(1);

    const sOverAgain = { ...r3.state, detectedActions: 4 };
    const r4 = applyOverspend(sOverAgain, 3);
    expect(r4.crossed).toBe(true);
    expect(r4.state.overspent).toBe(true);
    expect(r4.state.overspendSeq).toBe(2);
  });
});
