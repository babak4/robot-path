// The player's progress through the game, as plain data, and what changes it. The
// screen calls these; saving them is in save.ts.
import {
  earnedIn,
  freshStep,
  replayWinsCell,
  settle,
  STEPS_PER_LEVEL,
  type Settlement,
  type StepRecord,
} from "./scoring";

export const SAVE_VERSION = 1;

export type Progress = {
  version: typeof SAVE_VERSION;
  steps: Record<string, StepRecord>; // by step id, such as "4.3"
  bonus: number; // unspent bonus cells
  levels: Record<string, Settlement>; // by level number, once its sixth step is solved
};

export function emptyProgress(): Progress {
  return { version: SAVE_VERSION, steps: {}, bonus: 0, levels: {} };
}

// Levels 0 and 7 are not scored.
export const isScored = (level: number) => level >= 1 && level <= 6;
export const levelOf = (stepId: string) => Number(stepId.split(".")[0]);

export function recordOf(progress: Progress, stepId: string): StepRecord {
  return progress.steps[stepId] ?? freshStep;
}

// The steps of a level, in the order the game has them.
const inLevel = (allIds: string[], level: number) => allIds.filter((id) => levelOf(id) === level);

// A level is blocked once settled short of the pass mark.
export function isBlocked(progress: Progress, level: number): boolean {
  return progress.levels[level]?.passed === false;
}

// The cells a level has earned so far, out of 12.
export function levelCells(progress: Progress, allIds: string[], level: number): number {
  return earnedIn(inLevel(allIds, level).map((id) => recordOf(progress, id)));
}

// The hint costs a cell, so it is offered only before the step is solved, and never in a
// replay that is trying to win a cell back. Once paid for, it stays open.
export function canBuyHint(progress: Progress, stepId: string): boolean {
  const record = recordOf(progress, stepId);
  return isScored(levelOf(stepId)) && !record.solved && !record.hintUsed;
}

export function useHint(progress: Progress, stepId: string): Progress {
  if (!canBuyHint(progress, stepId)) return progress;
  const record = { ...recordOf(progress, stepId), hintUsed: true };
  return { ...progress, steps: { ...progress.steps, [stepId]: record } };
}

// remix: the player solved the changed puzzle, which is how a replay wins a cell back.
export function solve(
  progress: Progress,
  stepId: string,
  allIds: string[],
  { remix = false }: { remix?: boolean } = {},
): Progress {
  const level = levelOf(stepId);
  const record = recordOf(progress, stepId);
  let steps = progress.steps;
  if (!record.solved) {
    steps = { ...steps, [stepId]: { ...record, solved: true } };
  } else if (remix && replayWinsCell(record, isBlocked(progress, level))) {
    steps = { ...steps, [stepId]: { ...record, wonBack: true } };
  } else {
    return progress; // a replay for practice
  }
  const next = { ...progress, steps };
  if (!isScored(level)) return next;

  // Settled once, when the sixth step is solved, and again after each replay that wins
  // a cell back while the level is blocked.
  const ids = inLevel(allIds, level);
  const settled = next.levels[level];
  const records = ids.map((id) => recordOf(next, id));
  const complete = ids.length === STEPS_PER_LEVEL && records.every((step) => step.solved);
  if (!complete || settled?.passed) return next;
  const result = settle(records, next.bonus);
  return { ...next, bonus: result.bonusAfter, levels: { ...next.levels, [level]: result } };
}

// A step opens once the one before it in the game is solved. The first step of a level
// also waits for the level before to pass, when that level is scored and complete in the
// game. Level 7 so opens after level 6 passes.
export function isOpen(progress: Progress, stepId: string, allIds: string[]): boolean {
  const index = allIds.indexOf(stepId);
  if (index < 0) return false;
  if (index === 0) return true;
  const previous = allIds[index - 1] ?? "";
  if (!recordOf(progress, previous).solved) return false;
  const before = levelOf(previous);
  if (before === levelOf(stepId) || !isScored(before)) return true;
  const complete = inLevel(allIds, before).length === STEPS_PER_LEVEL;
  return !complete || progress.levels[before]?.passed === true;
}
