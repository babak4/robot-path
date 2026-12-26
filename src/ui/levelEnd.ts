// What the level screen needs to know, worked out from the progress and the steps in the
// game. It works for any number of steps in a level, so it holds while steps are added.
import { isBlocked, isOpen, levelOf, recordOf, replayWinsCell, type Progress } from "../progress";
import type { Step } from "../steps";

// The "Go to step" list holds steps by id, and level screens by this.
export const levelPlace = (level: number) => `level-${level}`;
export function placeLevel(place: string): number | null {
  const found = /^level-(\d)$/.exec(place);
  return found ? Number(found[1]) : null;
}

// The ending comes after the last step of the game.
export const ENDING = "ending";
export const isFinished = (progress: Progress, allIds: string[]) =>
  allIds.every((id) => recordOf(progress, id).solved);

// The first open step not yet solved, so a reload carries on where the player was. A save
// from an older game, with steps that were solved out of today's order, starts here too.
export function whereToStart(progress: Progress, allIds: string[]): string | undefined {
  if (isFinished(progress, allIds)) return ENDING;
  return (
    allIds.find((id) => isOpen(progress, id, allIds) && !recordOf(progress, id).solved) ?? allIds[0]
  );
}

// The last step of its level in the game, after which the level screen comes.
export function endsLevel(stepId: string, allIds: string[]): boolean {
  const level = levelOf(stepId);
  return allIds.filter((id) => levelOf(id) === level).at(-1) === stepId;
}

// The first step in the game of a level after this one. While steps are written in
// parallel, a level may be missing, and the game goes on to the next one it has.
export function nextLevelStart(level: number, allIds: string[]): string | null {
  return allIds.find((id) => levelOf(id) > level) ?? null;
}

// The steps of a blocked level whose changed puzzle, solved with no hint, wins a cell back.
export function winBackSteps(progress: Progress, all: Step[], level: number): Step[] {
  const blocked = isBlocked(progress, level);
  return all.filter(
    (step) =>
      levelOf(step.id) === level &&
      step.remix !== null &&
      replayWinsCell(recordOf(progress, step.id), blocked),
  );
}
