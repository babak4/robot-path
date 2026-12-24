// A program of blocks with a slot that must be filled, for the tests of the message
// "Fill the empty space in block N first." No step has such a block yet.
import { moves, type BlockTemplate } from "../blocks";
import type { Puzzle } from "../steps";
import { step11 } from "../steps/step-1-1";

export const ifBlocks: BlockTemplate[] = [
  ...moves,
  {
    id: "if",
    parts: [
      { kind: "text", text: "if " },
      { kind: "slot", id: "test", label: "test", width: 4 },
      { kind: "text", text: " {" },
      { kind: "body", id: "then" },
      { kind: "text", text: "} else {" },
      { kind: "body", id: "else" },
      { kind: "text", text: "}" },
    ],
  },
];

export const ifPuzzle: Puzzle = { ...step11.puzzle, blocks: ifBlocks };

// Block 3, the inner if, is the first with an empty slot that must be filled. Block 1's
// walk() is empty too, but that slot is optional.
export const emptyInner = [
  "walk();",
  "if far {",
  "  if  {",
  "    turn_left();",
  "  } else {",
  "  }",
  "} else {",
  "  if  {",
  "  } else {",
  "  }",
  "}",
].join("\n");
