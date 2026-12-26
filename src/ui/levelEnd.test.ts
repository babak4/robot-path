import { describe, expect, it } from "vitest";
import { emptyProgress, fromData, isOpen, load, solve, useHint, type Progress } from "../progress";
import { steps } from "../steps";
import {
  ENDING,
  endsLevel,
  levelPlace,
  nextLevelStart,
  placeLevel,
  whereToStart,
  winBackSteps,
} from "./levelEnd";
import { levelSummary } from "./levelSummary";

// Levels of six, as Task 5.4 will build them. These tests do not need the steps in the game.
const level = (n: number) => [1, 2, 3, 4, 5, 6].map((step) => `${n}.${step}`);
const ids = [...level(1), ...level(2)];

// Plays a level, buying the hint in the steps given.
function play(start: Progress, stepIds: string[], hinted: string[]): Progress {
  return stepIds.reduce((progress, id) => {
    const helped = hinted.includes(id) ? useHint(progress, id) : progress;
    return solve(helped, id, ids);
  }, start);
}

function summaryOf(progress: Progress, n: number): string {
  const settled = progress.levels[n];
  if (!settled) throw new Error(`level ${n} is not settled`);
  return levelSummary(n, settled);
}

describe("the level screen's places", () => {
  it("names a level screen apart from a step", () => {
    expect(placeLevel(levelPlace(3))).toBe(3);
    expect(placeLevel("3.1")).toBeNull();
  });

  it("finds the last and first step of a level, however many there are", () => {
    expect(endsLevel("1.6", ids)).toBe(true);
    expect(endsLevel("1.5", ids)).toBe(false);
    expect(endsLevel("1.1", ["1.1", "2.1"])).toBe(true);
    expect(nextLevelStart(1, ids)).toBe("2.1");
    expect(nextLevelStart(2, ids)).toBeNull();
    // A level not in the game yet is passed over.
    expect(nextLevelStart(2, [...ids, "4.3"])).toBe("4.3");
  });
});

// The browser versions of these are in tests/e2e/levels.spec.ts.
describe("a level as the level screen tells it", () => {
  it("perfect: 12 cells and a bonus cell", () => {
    const progress = play(emptyProgress(), level(1), []);
    expect(progress.levels[1]).toMatchObject({ passed: true, earned: 12, perfect: true });
    expect(progress.bonus).toBe(1);
    expect(summaryOf(progress, 1)).toContain("A perfect level");
  });

  it("passes with 3 hints, with no bonus cell", () => {
    const progress = play(emptyProgress(), level(1), ["1.1", "1.2", "1.3"]);
    expect(progress.levels[1]).toMatchObject({ passed: true, earned: 9, perfect: false });
    expect(progress.bonus).toBe(0);
  });

  it("is blocked with 4 hints and no bonus, and lists the steps that can win a cell back", () => {
    const progress = play(emptyProgress(), level(1), ["1.1", "1.2", "1.3", "1.4"]);
    expect(progress.levels[1]).toMatchObject({ passed: false, earned: 8 });
    expect(summaryOf(progress, 1)).toContain("The next level needs 9.");
    // The hinted steps that are in the game, each with a changed puzzle.
    const inGame = steps
      .filter((step) => ["1.1", "1.2", "1.3", "1.4"].includes(step.id) && step.remix !== null)
      .map((step) => step.id);
    expect(inGame).toContain("1.1");
    expect(winBackSteps(progress, steps, 1).map((step) => step.id)).toEqual(inGame);
  });

  it("recovers when a changed puzzle is replayed with no hint", () => {
    const blocked = play(emptyProgress(), level(1), ["1.1", "1.2", "1.3", "1.4"]);
    const recovered = solve(blocked, "1.2", ids, { remix: true });
    expect(recovered.levels[1]).toMatchObject({ passed: true, earned: 9, perfect: false });
    expect(winBackSteps(recovered, steps, 1)).toEqual([]);
  });

  it("spends a bonus cell in level 2", () => {
    const afterOne = play(emptyProgress(), level(1), []);
    const progress = play(afterOne, level(2), ["2.1", "2.2", "2.3", "2.4"]);
    expect(progress.levels[2]).toMatchObject({ passed: true, earned: 8, spent: 1 });
    expect(progress.bonus).toBe(0);
    expect(summaryOf(progress, 2)).toContain("1 cell from your bonus made up the 9");
  });
});

// Review Focus item 4: before M4 the game had only 1.1 and 4.3, so an owner's save holds
// exactly those two, solved, and nothing else. This is that save as the old game wrote it.
const BEFORE_M4 = JSON.stringify({
  version: 1,
  steps: {
    "1.1": { solved: true, hintUsed: false, wonBack: false },
    "4.3": { solved: true, hintUsed: false, wonBack: false },
  },
  bonus: 0,
  levels: {},
});

describe("a save from before M4", () => {
  const allIds = steps.map((step) => step.id);

  it("loads as it was, with step 0 counted as solved", () => {
    const store = { getItem: () => BEFORE_M4, setItem: () => {} };
    const progress = load(store);
    const old = JSON.parse(BEFORE_M4);
    const step0 = { solved: true, hintUsed: false, wonBack: false };
    expect(progress).toEqual({ ...old, steps: { "0": step0, ...old.steps } });
    expect(fromData(JSON.parse(BEFORE_M4)).ok).toBe(true);
  });

  it("starts at the first open step not yet solved, which is 1.2", () => {
    const progress = load({ getItem: () => BEFORE_M4, setItem: () => {} });
    expect(whereToStart(progress, allIds)).toBe("1.2");
  });

  it("ends at the ending, once every step is solved", () => {
    const all = allIds.reduce((now, id) => solve(now, id, allIds), emptyProgress());
    expect(whereToStart(all, allIds)).toBe(ENDING);
    expect(whereToStart(all, [...allIds, "8.1"])).toBe("8.1");
    expect(placeLevel(ENDING)).toBeNull();
  });

  it("opens level 7 only once level 6 has passed", () => {
    const upTo6 = allIds.filter((id) => !id.startsWith("7"));
    const play6 = (hinted: string[]) =>
      upTo6.reduce(
        (now, id) => solve(hinted.includes(id) ? useHint(now, id) : now, id, allIds),
        emptyProgress(),
      );
    expect(whereToStart(play6([]), allIds)).toBe("7.1");
    const blocked = play6(upTo6);
    expect(blocked.levels[6]?.passed).toBe(false);
    expect(isOpen(blocked, "7.1", allIds)).toBe(false);
  });

  it("starts at step 0 with no save", () => {
    expect(whereToStart(emptyProgress(), allIds)).toBe("0");
  });
});
