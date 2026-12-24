// The PRD's "Energy cells and progress" rules, with no screen and no storage, so that
// every case can be tested. docs/IMPLEMENTATION_PLAN.md section 5 has the table.

export const CELLS_PER_STEP = 2;
export const PASS_MARK = 9; // cells a level needs before the next one opens
export const STEPS_PER_LEVEL = 6;

// What the player has done in one scored step.
export type StepRecord = {
  solved: boolean;
  hintUsed: boolean; // paid for, whether or not the step was then solved
  wonBack: boolean; // a replay of the changed puzzle, with no hint, won its lost cell back
};

export const freshStep: StepRecord = { solved: false, hintUsed: false, wonBack: false };

// What one level comes to once its sixth step is solved.
export type Settlement = {
  passed: boolean;
  earned: number; // the level's own cells, out of 12
  perfect: boolean; // all six solved with no hint: the only way to earn a bonus cell
  spent: number; // bonus cells spent to reach the pass mark
  bonusAfter: number; // unspent bonus cells carried to the next level
};

export function cellsFor(step: StepRecord): number {
  if (!step.solved) return 0;
  return step.hintUsed && !step.wonBack ? CELLS_PER_STEP - 1 : CELLS_PER_STEP;
}

export function earnedIn(steps: StepRecord[]): number {
  return steps.reduce((total, step) => total + cellsFor(step), 0);
}

// Settles a level whose six steps are all solved, given the bonus cells held.
export function settle(steps: StepRecord[], bonus: number): Settlement {
  if (steps.length !== STEPS_PER_LEVEL || steps.some((step) => !step.solved)) {
    throw new Error(`A level is settled only once all ${STEPS_PER_LEVEL} steps are solved.`);
  }
  if (!Number.isInteger(bonus) || bonus < 0) throw new Error(`Bonus cells cannot be ${bonus}.`);
  const earned = earnedIn(steps);
  // Bonus cells and replays never make a level perfect.
  const perfect = steps.every((step) => !step.hintUsed);
  if (earned >= PASS_MARK) {
    return { passed: true, earned, perfect, spent: 0, bonusAfter: bonus + (perfect ? 1 : 0) };
  }
  const short = PASS_MARK - earned;
  // Just enough bonus cells are spent, or none at all if they cannot cover the gap.
  if (bonus >= short) {
    return { passed: true, earned, perfect: false, spent: short, bonusAfter: bonus - short };
  }
  return { passed: false, earned, perfect: false, spent: 0, bonusAfter: bonus };
}

// A replay wins a cell back only for a step where a hint was used, only while its level
// is blocked, and only if no hint is used during the replay. Others are for practice.
export function replayWinsCell(step: StepRecord, levelBlocked: boolean): boolean {
  return levelBlocked && step.solved && step.hintUsed && !step.wonBack;
}
