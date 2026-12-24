import { describe, expect, it } from "vitest";
import { levelSummary } from "./levelSummary";

describe("levelSummary", () => {
  it("says what each kind of result means", () => {
    expect(
      levelSummary(1, { passed: true, earned: 12, perfect: true, spent: 0, bonusAfter: 1 }),
    ).toBe(
      "Level 1 earned 12 cells out of 12. A perfect level, with no hints. You earn a bonus cell, and now have 1.",
    );
    expect(
      levelSummary(2, { passed: true, earned: 8, perfect: false, spent: 1, bonusAfter: 0 }),
    ).toBe(
      "Level 2 earned 8 cells out of 12. 1 cell from your bonus made up the 9. The next level is open.",
    );
    expect(
      levelSummary(3, { passed: true, earned: 10, perfect: false, spent: 0, bonusAfter: 0 }),
    ).toBe("Level 3 earned 10 cells out of 12. The next level is open.");
    expect(
      levelSummary(4, { passed: false, earned: 8, perfect: false, spent: 0, bonusAfter: 0 }),
    ).toContain("The next level needs 9. Replay a step where you used the hint");
  });
});
