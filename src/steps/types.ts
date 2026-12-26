import type { BlockTemplate } from "../blocks";
import type { CommandSignature, Idea } from "../lang";
import type { TerminalPuzzle } from "../terminal";
import type { Goal, MapSpec } from "../world";

export type Puzzle = {
  map: MapSpec;
  commands: CommandSignature[]; // robot functions, as real Rust signatures
  cloneable?: string[]; // the command types that have .clone()
  starter: string;
  goal: Goal;
  solution: string;
  // The first error each source gives. code is null for a syntax error.
  mistakes: { source: string; code: string | null; line: number }[];
  // A blocks step has blocks, a gaps step has gaps, and a typed step has neither.
  blocks?: BlockTemplate[]; // the palette: every kind of line in the solution, and one more
  gaps?: string; // the program, with "____" for each gap
  // What is different about a remix that the briefing cannot say, such as its numbers.
  // Shown in the card that says the puzzle has changed.
  note?: string;
};

type StepText = {
  id: string; // such as "4.3"
  subject: string; // shown in the header
  docsUrl: string; // shown beside the subject
  briefing: string;
  goalText: string; // shown under the map
  successText: string; // shown when the step is solved, such as "You reached the beacon."
  pythonNote: string;
};

// Levels 1 to 6: a program that steers Ferro.
export type CodeStep = StepText & {
  mode: "blocks" | "gaps" | "typed";
  hint: string; // the single paid hint
  puzzle: Puzzle;
  remix: Puzzle | null; // changed puzzle for winning a cell back; null if unscored
  needs?: Idea[]; // the step's own ideas, which are part of its goal
};

// Levels 0 and 7: commands for a practice terminal. They are not scored, so there is no
// remix, and the hint is free.
export type TerminalStep = StepText & {
  mode: "terminal";
  hint: string;
  puzzle: TerminalPuzzle;
  remix: null;
};

export type Step = CodeStep | TerminalStep;
