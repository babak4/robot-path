import { PASS_MARK, type Settlement } from "../progress";

const cells = (n: number) => `${n} ${n === 1 ? "cell" : "cells"}`;

// What the player is told when a level is settled.
export function levelSummary(level: number, result: Settlement): string {
  const earned = `Level ${level} earned ${cells(result.earned)} out of 12.`;
  if (!result.passed) {
    return (
      `${earned} The next level needs ${PASS_MARK}. Replay a step where you used the hint, ` +
      "with its changed puzzle and no hint, to win its cell back."
    );
  }
  if (result.perfect) {
    return `${earned} A perfect level, with no hints. You earn a bonus cell, and now have ${result.bonusAfter}.`;
  }
  if (result.spent > 0) {
    return `${earned} ${cells(result.spent)} from your bonus made up the ${PASS_MARK}. The next level is open.`;
  }
  return `${earned} The next level is open.`;
}
