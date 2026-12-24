import type { CommandSignature } from "../lang";
import type { Goal, MapSpec } from "../world";

export type Puzzle = {
  map: MapSpec;
  commands: CommandSignature[]; // robot functions, as real Rust signatures
  starter: string;
  goal: Goal;
  solution: string;
  // The first error each source gives. code is null for a syntax error.
  mistakes: { source: string; code: string | null; line: number }[];
};

export type Step = {
  id: string; // such as "4.3"
  subject: string; // shown in the header
  docsUrl: string; // shown beside the subject
  briefing: string;
  goalText: string; // shown under the map
  successText: string; // shown when the step is solved, such as "You reached the beacon."
  pythonNote: string;
  mode: "blocks" | "gaps" | "typed" | "terminal";
  hint: string; // the single paid hint
  puzzle: Puzzle;
  remix: Puzzle | null; // changed puzzle for winning a cell back; null if unscored
};
