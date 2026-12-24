import { describe, expect, it } from "vitest";
import { cellsFor, replayWinsCell, settle, type StepRecord } from "./scoring";

const plain: StepRecord = { solved: true, hintUsed: false, wonBack: false };
const hinted: StepRecord = { solved: true, hintUsed: true, wonBack: false };
const wonBack: StepRecord = { solved: true, hintUsed: true, wonBack: true };

// A level with this many hinted steps, and this many of those won back by a replay.
function level(hints: number, replays = 0): StepRecord[] {
  return Array.from({ length: 6 }, (_, index) => {
    if (index < replays) return wonBack;
    return index < hints ? hinted : plain;
  });
}

describe("cellsFor", () => {
  it("gives 2 cells, 1 with a hint, 2 again once won back, and none unsolved", () => {
    expect(cellsFor(plain)).toBe(2);
    expect(cellsFor(hinted)).toBe(1);
    expect(cellsFor(wonBack)).toBe(2);
    expect(cellsFor({ solved: false, hintUsed: true, wonBack: false })).toBe(0);
  });
});

describe("settle: the rows of the plan's table", () => {
  it.each([
    // cells earned, how, bonus held, passed, perfect, spent, bonus after
    ["12, no hints, no replays", level(0), 0, true, true, 0, 1],
    ["12, no hints, no replays", level(0), 2, true, true, 0, 3],
    ["9", level(3), 2, true, false, 0, 2],
    ["8", level(4), 0, false, false, 0, 0],
    ["8", level(4), 2, true, false, 1, 1],
    ["7", level(5), 1, false, false, 0, 1],
    ["6", level(6), 3, true, false, 3, 0],
    ["9, after a replay", level(4, 1), 0, true, false, 0, 0],
    ["8, after a replay", level(5, 1), 1, true, false, 1, 0],
  ] as const)("%s with %#", (_, steps, bonus, passed, perfect, spent, bonusAfter) => {
    expect(settle([...steps], bonus)).toMatchObject({ passed, perfect, spent, bonusAfter });
  });
});

describe("settle: every hint count against every bonus count", () => {
  // The PRD's table: hints used, cells earned, bonus cells spent to pass.
  const prd = [
    [0, 12, 0],
    [1, 11, 0],
    [2, 10, 0],
    [3, 9, 0],
    [4, 8, 1],
    [5, 7, 2],
    [6, 6, 3],
  ];
  for (const [hints, earned, needed] of prd as [number, number, number][]) {
    for (let bonus = 0; bonus <= 5; bonus++) {
      it(`${hints} hints with ${bonus} bonus cells`, () => {
        const result = settle(level(hints), bonus);
        expect(result.earned).toBe(earned);
        expect(result.perfect).toBe(hints === 0);
        if (bonus >= needed) {
          expect(result.passed).toBe(true);
          expect(result.spent).toBe(needed);
          expect(result.bonusAfter).toBe(bonus - needed + (hints === 0 ? 1 : 0));
        } else {
          // Still short: none are spent.
          expect(result).toMatchObject({ passed: false, spent: 0, bonusAfter: bonus });
        }
      });
    }
  }
});

describe("settle: what it refuses", () => {
  it("needs all six steps solved", () => {
    expect(() => settle(level(0).slice(0, 5), 0)).toThrow("6 steps");
    expect(() => settle([...level(0).slice(0, 5), { ...plain, solved: false }], 0)).toThrow();
  });

  it("needs a whole, positive number of bonus cells", () => {
    expect(() => settle(level(0), -1)).toThrow();
    expect(() => settle(level(0), 1.5)).toThrow();
  });
});

describe("replayWinsCell", () => {
  it("wins only for a hinted step, while the level is blocked, and only once", () => {
    expect(replayWinsCell(hinted, true)).toBe(true);
    expect(replayWinsCell(hinted, false)).toBe(false);
    expect(replayWinsCell(plain, true)).toBe(false);
    expect(replayWinsCell(wonBack, true)).toBe(false);
  });
});
