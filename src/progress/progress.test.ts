import { describe, expect, it } from "vitest";
import {
  canBuyHint,
  emptyProgress,
  isBlocked,
  isOpen,
  levelCells,
  solve,
  useHint,
  type Progress,
} from "./progress";

// A game with two whole scored levels, then level 7.
const ids = [
  ...["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"],
  ...["2.1", "2.2", "2.3", "2.4", "2.5", "2.6"],
  ...["7.1", "7.2"],
];
const level = (n: number) => ids.filter((id) => id.startsWith(`${n}.`));

// Plays every step of a level, buying the hint first in the steps named.
function play(progress: Progress, n: number, hinted: string[] = []): Progress {
  return level(n).reduce((now, id) => {
    const after = hinted.includes(id) ? useHint(now, id) : now;
    return solve(after, id, ids);
  }, progress);
}

describe("a whole level", () => {
  it("passes and is perfect with no hints, earning a bonus cell", () => {
    const done = play(emptyProgress(), 1);
    expect(done.levels[1]).toEqual({
      passed: true,
      earned: 12,
      perfect: true,
      spent: 0,
      bonusAfter: 1,
    });
    expect(done.bonus).toBe(1);
  });

  it("is settled only when the sixth step is solved", () => {
    const five = level(1)
      .slice(0, 5)
      .reduce((now, id) => solve(now, id, ids), emptyProgress());
    expect(five.levels[1]).toBeUndefined();
    expect(levelCells(five, ids, 1)).toBe(10);
  });

  it("spends just enough bonus cells, and no perfect bonus follows", () => {
    const perfect = play(emptyProgress(), 1);
    const done = play(perfect, 2, ["2.1", "2.2", "2.3", "2.4"]);
    expect(done.levels[2]).toMatchObject({ passed: true, earned: 8, spent: 1, perfect: false });
    expect(done.bonus).toBe(0);
  });

  it("is blocked when bonus cells cannot cover the gap, and spends none", () => {
    const done = play(emptyProgress(), 1, ["1.1", "1.2", "1.3", "1.4"]);
    expect(done.levels[1]).toMatchObject({ passed: false, earned: 8, spent: 0 });
    expect(isBlocked(done, 1)).toBe(true);
    expect(isOpen(done, "2.1", ids)).toBe(false);
  });

  it("recovers from blocked by replaying a hinted step's changed puzzle", () => {
    const blocked = play(emptyProgress(), 1, ["1.1", "1.2", "1.3", "1.4"]);
    // Replaying the same puzzle, or a step with no hint, is only practice.
    expect(solve(blocked, "1.1", ids)).toBe(blocked);
    expect(solve(blocked, "1.5", ids, { remix: true })).toBe(blocked);
    const recovered = solve(blocked, "1.1", ids, { remix: true });
    expect(recovered.levels[1]).toMatchObject({ passed: true, earned: 9, perfect: false });
    expect(isOpen(recovered, "2.1", ids)).toBe(true);
    // Once passed, a further replay changes nothing.
    expect(solve(recovered, "1.2", ids, { remix: true })).toBe(recovered);
  });
});

// The PRD's rules again, worked out on their own: 12 cells less one for each hint, 9 to pass,
// bonus cells for the gap if there are enough, and a cell back for each replay if not.
describe("every number of hints in each of the six levels, one after another", () => {
  const game = [1, 2, 3, 4, 5, 6].map((n) => [1, 2, 3, 4, 5, 6].map((step) => `${n}.${step}`));
  const all = game.flat();
  type Case = { progress: Progress; bonus: number };

  function playLevel({ progress, bonus }: Case, own: string[], hints: number): Case {
    const n = Number(own[0]?.charAt(0));
    let now = progress;
    own.forEach((id, index) => {
      if (index < hints) now = useHint(now, id);
      now = solve(now, id, all);
    });
    let earned = 12 - hints;
    for (let replay = 0; earned + bonus < 9; replay++) {
      if (now.levels[n]?.passed !== false || now.bonus !== bonus)
        return { progress: now, bonus: NaN };
      now = solve(now, own[replay] ?? "", all, { remix: true });
      earned += 1;
    }
    const spent = Math.max(0, 9 - earned);
    const perfect = hints === 0;
    const settled = now.levels[n];
    const right =
      settled?.passed === true &&
      settled.earned === earned &&
      settled.spent === spent &&
      settled.perfect === perfect;
    return { progress: now, bonus: right ? bonus - spent + (perfect ? 1 : 0) : NaN };
  }

  it("adds up", () => {
    let cases = 0;
    const visit = (before: Case, level: number, hints: number[]) => {
      const own = game[level];
      if (!own) return;
      for (let count = 0; count <= 6; count++) {
        const after = playLevel(before, own, count);
        cases += 1;
        if (after.progress.bonus !== after.bonus) {
          throw new Error(`Hints ${[...hints, count].join(", ")}: ${after.progress.bonus} bonus`);
        }
        visit(after, level + 1, [...hints, count]);
      }
    };
    visit({ progress: emptyProgress(), bonus: 0 }, 0, []);
    expect(cases).toBe(7 + 7 ** 2 + 7 ** 3 + 7 ** 4 + 7 ** 5 + 7 ** 6);
  }, 60_000);
});

describe("hints", () => {
  it("costs a cell once, and stays bought", () => {
    const once = useHint(emptyProgress(), "1.1");
    expect(useHint(once, "1.1")).toBe(once);
    expect(canBuyHint(once, "1.1")).toBe(false);
    expect(levelCells(solve(once, "1.1", ids), ids, 1)).toBe(1);
  });

  it("is not offered once solved, nor in unscored levels", () => {
    expect(canBuyHint(solve(emptyProgress(), "1.1", ids), "1.1")).toBe(false);
    expect(canBuyHint(emptyProgress(), "7.1")).toBe(false);
    expect(canBuyHint(emptyProgress(), "0.1")).toBe(false);
  });
});

describe("isOpen", () => {
  it("opens the first step, then each step after the one before is solved", () => {
    const start = emptyProgress();
    expect(isOpen(start, "1.1", ids)).toBe(true);
    expect(isOpen(start, "1.2", ids)).toBe(false);
    expect(isOpen(solve(start, "1.1", ids), "1.2", ids)).toBe(true);
    expect(isOpen(start, "9.9", ids)).toBe(false);
  });

  it("opens level 7 only after level 6 passes, and lets an unfinished level through", () => {
    const game = ["6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "7.1"];
    let now = emptyProgress();
    for (const id of game.slice(0, 6)) now = useHint(now, id);
    for (const id of game.slice(0, 6)) now = solve(now, id, game);
    expect(isOpen(now, "7.1", game)).toBe(false);
    // While a level has fewer than six steps in the game, the next one opens as before.
    const partial = ["1.1", "4.3"];
    expect(isOpen(solve(emptyProgress(), "1.1", partial), "4.3", partial)).toBe(true);
  });
});
