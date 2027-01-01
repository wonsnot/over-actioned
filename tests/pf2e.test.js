import { describe, expect, it, vi } from "vitest";
import { getAdapter, registerAdapter } from "../scripts/core/adapter-registry.js";
import {
  budgetFromConditions,
  costFromDescriptor,
  pf2eAdapter,
  shouldCount,
  speedFor,
  suppressMovementUntil,
} from "../scripts/adapters/pf2e.js";

function makeDesc(overrides = {}) {
  return {
    messageId: "msg-1",
    actorId: "actor-1",
    tokenId: "token-1",
    contextType: null,
    originType: null,
    actionType: null,
    actions: null,
    spellTime: null,
    actionSlugs: [],
    lookupCost: () => null,
    ...overrides,
  };
}

describe("adapter registry", () => {
  it("returns null for unknown system", () => {
    expect(getAdapter("nonexistent-system")).toBeNull();
  });

  it("returns registered pf2e adapter on module load", () => {
    expect(getAdapter("pf2e")).toBe(pf2eAdapter);
  });

  it("allows registering and retrieving a custom adapter", () => {
    const custom = {
      budget: () => 3,
      describeMessage: () => null,
      costFromDescriptor: () => null,
      speedFor: () => 0,
      suggestions: () => [],
    };
    registerAdapter("test-system-custom", custom);
    expect(getAdapter("test-system-custom")).toBe(custom);
  });
});

describe("pf2e budgetFromConditions", () => {
  it("computes action budget from conditions", () => {
    expect(budgetFromConditions({ quickened: false, slowed: 0, stunned: 0 })).toBe(3);
    expect(budgetFromConditions({ quickened: true, slowed: 0, stunned: 0 })).toBe(4);
    expect(budgetFromConditions({ quickened: false, slowed: 1, stunned: 0 })).toBe(2);
    expect(budgetFromConditions({ quickened: true, slowed: 0, stunned: 2 })).toBe(2);
    expect(budgetFromConditions({ quickened: false, slowed: 0, stunned: 5 })).toBe(0);
  });
});

describe("pf2e costFromDescriptor", () => {
  it("strike counts 1", () => {
    expect(
      costFromDescriptor(makeDesc({ contextType: "attack-roll", originType: "weapon" }))
    ).toEqual({ cost: 1, kind: "strike" });
    expect(
      costFromDescriptor(makeDesc({ contextType: "attack-roll", originType: "melee" }))
    ).toEqual({ cost: 1, kind: "strike" });
  });

  it("spell attack roll ignored", () => {
    expect(
      costFromDescriptor(makeDesc({ contextType: "attack-roll", originType: "spell" }))
    ).toBeNull();
    expect(
      costFromDescriptor(makeDesc({ contextType: "attack-roll", originType: "action" }))
    ).toBeNull();
  });

  it("damage roll and other non-action rolls ignored", () => {
    for (const contextType of ["damage-roll", "saving-throw", "flat-check", "initiative"]) {
      expect(
        costFromDescriptor(makeDesc({ contextType, originType: "weapon" }))
      ).toBeNull();
    }
  });

  it("2-action spell card counts 2", () => {
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "2" }))
    ).toEqual({ cost: 2, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-cast", spellTime: "2" }))
    ).toEqual({ cost: 2, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "1" }))
    ).toEqual({ cost: 1, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "3" }))
    ).toEqual({ cost: 3, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-cast", spellTime: "2 actions" }))
    ).toEqual({ cost: 2, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-cast", spellTime: "1 action" }))
    ).toEqual({ cost: 1, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-cast", spellTime: 2 }))
    ).toEqual({ cost: 2, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-attack-roll", spellTime: "2" }))
    ).toBeNull();
  });

  it("variable spell counts minimum", () => {
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "1 to 3" }))
    ).toEqual({ cost: 1, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "1 - 3" }))
    ).toEqual({ cost: 1, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "2–3" }))
    ).toEqual({ cost: 2, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-cast", spellTime: "1 or 2" }))
    ).toEqual({ cost: 1, kind: "spell" });
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: "spell-cast", spellTime: "2 or 3 actions" }))
    ).toEqual({ cost: 2, kind: "spell" });
  });

  it("reaction and free spells ignored", () => {
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "reaction" }))
    ).toBeNull();
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "free" }))
    ).toBeNull();
    expect(
      costFromDescriptor(makeDesc({ originType: "spell", contextType: null, spellTime: "10 minutes" }))
    ).toBeNull();
  });

  it("feat activity 2 and action origin", () => {
    expect(
      costFromDescriptor(
        makeDesc({ originType: "feat", contextType: null, actionType: "action", actions: 2 })
      )
    ).toEqual({ cost: 2, kind: "activity" });
    expect(
      costFromDescriptor(
        makeDesc({ originType: "action", contextType: null, actionType: "action", actions: null })
      )
    ).toEqual({ cost: 1, kind: "activity" });
  });

  it("free, reaction, and passive actions ignored", () => {
    for (const actionType of ["free", "reaction", "passive"]) {
      expect(
        costFromDescriptor(
          makeDesc({ originType: "feat", contextType: null, actionType, actions: 1 })
        )
      ).toBeNull();
    }
  });

  it("skill action via lookup", () => {
    const lookupCost = vi.fn((slug) => (slug === "demoralize" ? 1 : null));
    expect(
      costFromDescriptor(
        makeDesc({
          contextType: "skill-check",
          originType: "action",
          actionSlugs: ["demoralize"],
          lookupCost,
        })
      )
    ).toEqual({ cost: 1, kind: "action" });
    expect(lookupCost).toHaveBeenCalledWith("demoralize");

    expect(
      costFromDescriptor(
        makeDesc({
          contextType: "skill-check",
          actionSlugs: ["unknown"],
          lookupCost: () => null,
        })
      )
    ).toBeNull();

    expect(
      costFromDescriptor(
        makeDesc({
          contextType: "skill-check",
          actionSlugs: ["too-big"],
          lookupCost: () => 4,
        })
      )
    ).toBeNull();

    expect(
      costFromDescriptor(
        makeDesc({
          contextType: "skill-check",
          actionSlugs: ["zero"],
          lookupCost: () => 0,
        })
      )
    ).toBeNull();
  });
});

describe("pf2e strike suppression", () => {
  it("suppresses strikes for 30000ms after activity with cost >= 2 without mutating map", () => {
    const s0 = new Map();
    const r1 = shouldCount({ cost: 2, kind: "activity" }, "actor-1", 0, s0);
    expect(r1.count).toBe(true);
    expect(s0.size).toBe(0);
    expect(r1.suppress).not.toBe(s0);
    expect(suppressMovementUntil("actor-1", r1.suppress)).toBe(30000);
    expect(suppressMovementUntil("actor-2", r1.suppress)).toBe(0);

    const r2 = shouldCount({ cost: 1, kind: "strike" }, "actor-1", 5000, r1.suppress);
    expect(r2.count).toBe(false);
    expect(r2.suppress).not.toBe(r1.suppress);

    const rOther = shouldCount({ cost: 1, kind: "strike" }, "actor-2", 5000, r1.suppress);
    expect(rOther.count).toBe(true);

    const r3 = shouldCount({ cost: 1, kind: "strike" }, "actor-1", 31000, r1.suppress);
    expect(r3.count).toBe(true);

    const rBoundary = shouldCount({ cost: 1, kind: "strike" }, "actor-1", 30000, r1.suppress);
    expect(rBoundary.count).toBe(true);
  });

  it("does not suppress strikes after 1-action activity or spells", () => {
    const s0 = new Map();
    const r1 = shouldCount({ cost: 1, kind: "activity" }, "actor-1", 0, s0);
    expect(r1.count).toBe(true);
    expect(suppressMovementUntil("actor-1", r1.suppress)).toBe(0);

    const r2 = shouldCount({ cost: 2, kind: "spell" }, "actor-1", 0, r1.suppress);
    expect(r2.count).toBe(true);
    expect(suppressMovementUntil("actor-1", r2.suppress)).toBe(0);
  });

  it("allows non-strike actions during suppression window", () => {
    const s0 = new Map([["actor-1", 30000]]);
    const r = shouldCount({ cost: 1, kind: "action" }, "actor-1", 5000, s0);
    expect(r.count).toBe(true);
  });

  it("returns 0 from suppressMovementUntil when actor is absent", () => {
    expect(suppressMovementUntil("missing", new Map())).toBe(0);
  });
});

describe("pf2e suggestions", () => {
  it("returns i18n suggestion keys", () => {
    expect(pf2eAdapter.suggestions()).toEqual([
      "OVERACTIONED.Suggest.Strike",
      "OVERACTIONED.Suggest.Stride",
      "OVERACTIONED.Suggest.RaiseShield",
      "OVERACTIONED.Suggest.Seek",
      "OVERACTIONED.Suggest.TakeCover",
    ]);
  });
});

describe("pf2e speedFor", () => {
  it("reads modern PF2e v7+ movement.speeds paths", () => {
    const actor = {
      system: {
        movement: {
          speeds: {
            land: { value: 25 },
            fly: { value: 40 },
          },
        },
      },
    };
    expect(speedFor(actor, "walk")).toBe(25);
    expect(speedFor(actor, "land")).toBe(25);
    expect(speedFor(actor, "stride")).toBe(25);
    expect(speedFor(actor, "fly")).toBe(40);
    expect(speedFor(actor, "swim")).toBe(0);
    expect(speedFor(actor, "unknown")).toBe(0);
  });

  it("falls back to legacy attributes.speed paths", () => {
    const actor = {
      system: {
        attributes: {
          speed: {
            total: 30,
            otherSpeeds: [{ type: "swim", total: 20 }],
          },
        },
      },
    };
    expect(speedFor(actor, "walk")).toBe(30);
    expect(speedFor(actor, "land")).toBe(30);
    expect(speedFor(actor, "swim")).toBe(20);
    expect(speedFor(actor, "fly")).toBe(0);
  });

  it("returns 0 when actor has no speed data", () => {
    expect(speedFor(null, "walk")).toBe(0);
    expect(speedFor({ system: {} }, "fly")).toBe(0);
  });
});
