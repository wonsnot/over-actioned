import { describe, expect, it } from "vitest";
import { FLAG_KEY, MODULE_ID } from "../scripts/core/constants.js";

describe("over-actioned scaffold", () => {
  it("exports module constants", () => {
    expect(MODULE_ID).toBe("over-actioned");
    expect(FLAG_KEY).toBe("turn");
  });
});
