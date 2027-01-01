import { describe, expect, it } from "vitest";
import {
  OPT_OUT_NOBODY,
  canClickPips,
  canOptOut,
  canSeeNudge,
  canSeePips,
  shouldGetOverspendPopup,
} from "../scripts/core/permissions.js";

const pc = { hasPlayerOwner: true };
const npc = { hasPlayerOwner: false };

const observer = { isGM: false, role: 1, isOwner: false };
const owner = { isGM: false, role: 1, isOwner: true };
const gm = { isGM: true, role: 4, isOwner: true };
const gmNonOwner = { isGM: true, role: 4, isOwner: false };

describe("permissions", () => {
  it("observer sees PC pips", () => {
    expect(canSeePips(observer, pc, "gm")).toBe(true);
    expect(canSeePips(observer, pc, "all")).toBe(true);
  });

  it("observer does not see NPC pips by default", () => {
    expect(canSeePips(observer, npc, "gm")).toBe(false);
    expect(canSeePips(observer, npc)).toBe(false);
    expect(canSeePips(observer, npc, "all")).toBe(true);
    expect(canSeePips(gm, npc, "gm")).toBe(true);
    expect(canSeePips(gmNonOwner, npc, "gm")).toBe(true);
  });

  it("observer cannot click or get nudge", () => {
    expect(canClickPips(observer)).toBe(false);
    expect(canSeeNudge(observer)).toBe(false);
  });

  it("owner can click", () => {
    expect(canClickPips(owner)).toBe(true);
    expect(canSeeNudge(owner)).toBe(true);
    expect(canClickPips(gmNonOwner)).toBe(true);
    expect(canSeeNudge(gmNonOwner)).toBe(true);
  });

  it("GM gets NPC popup, not PC popup when player owner is active", () => {
    expect(shouldGetOverspendPopup(gm, npc)).toBe(true);
    expect(shouldGetOverspendPopup(gmNonOwner, npc)).toBe(true);
    expect(shouldGetOverspendPopup(gm, pc)).toBe(false);
    expect(shouldGetOverspendPopup(gm, pc, true)).toBe(false);
    expect(shouldGetOverspendPopup(gm, pc, false)).toBe(true);
    expect(shouldGetOverspendPopup(gmNonOwner, pc, false)).toBe(true);
    expect(shouldGetOverspendPopup(observer, npc, false)).toBe(false);
    expect(shouldGetOverspendPopup(observer, pc, false)).toBe(false);
    expect(shouldGetOverspendPopup(observer, npc, true)).toBe(false);
    expect(shouldGetOverspendPopup(observer, pc, true)).toBe(false);
  });

  it("owner gets PC popup", () => {
    expect(shouldGetOverspendPopup(owner, pc)).toBe(true);
    expect(shouldGetOverspendPopup(owner, npc)).toBe(false);
  });

  it("opt-out by role", () => {
    expect(OPT_OUT_NOBODY).toBe(99);
    expect(canOptOut(2, 2)).toBe(true);
    expect(canOptOut(1, 2)).toBe(false);
    expect(canOptOut(4, OPT_OUT_NOBODY)).toBe(false);
  });
});
