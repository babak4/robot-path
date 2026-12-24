import { moves } from "../blocks";
import { mapFromText } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  { name: "walk", params: [{ name: "tiles", type: { kind: "u32" } }], result: { kind: "unit" } },
  { name: "turn_left", params: [], result: { kind: "unit" } },
  { name: "turn_right", params: [], result: { kind: "unit" } },
];

export const step11: CodeStep = {
  id: "1.1",
  subject: "Calling functions",
  docsUrl: "https://doc.rust-lang.org/book/ch03-03-how-functions-work.html",
  briefing:
    "Ferro wakes beside a crashed ship. The crew are gone, but a beacon is blinking nearby. " +
    "Follow the path to it. To give Ferro an instruction, call a function: write its name, " +
    "then brackets, then a semicolon. You can use walk(tiles), turn_left() and turn_right().",
  goalText: "Walk along the path to the beacon.",
  successText: "You reached the beacon.",
  pythonNote:
    "Calling a function looks the same as in Python. The difference is the semicolon, " +
    "which ends each instruction. Python uses the end of the line instead.",
  mode: "blocks",
  hint:
    "Ferro starts facing down the path. Count the tiles to the corner and walk that far. " +
    "Then turn left, because the beacon is on Ferro's left. Your first line is walk(2);",
  puzzle: {
    map: mapFromText(
      ["ssgcgggg", "ssgggrgc", "gpgrgggg", "gpgggggg", "gppppppp", "gggggggg", "grggcgrg"],
      { x: 1, y: 2, facing: "south" },
      { x: 7, y: 4 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: "walk(2);\nturn_left();\nwalk(6);",
    blocks: moves, // turn_right is the block that is not needed
    mistakes: [
      { source: "walk(2)\nturn_left();\nwalk(6);", code: null, line: 1 },
      { source: "walk(2);\nturn_left()\nwalk(6);", code: null, line: 2 },
      { source: "walk();\nturn_left();\nwalk(6);", code: "E0061", line: 1 },
    ],
  },
  remix: {
    map: mapFromText(
      ["ggcggggg", "gppppggr", "ggggpggg", "grggpggg", "ggggpgcg", "ggggpggg", "gcgggggg"],
      { x: 1, y: 1, facing: "east" },
      { x: 4, y: 5 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: "walk(3);\nturn_right();\nwalk(4);",
    mistakes: [
      { source: "walk(3)\nturn_right();\nwalk(4);", code: null, line: 1 },
      { source: "walk(3);\nturn_right()\nwalk(4);", code: null, line: 2 },
      { source: "walk();\nturn_right();\nwalk(4);", code: "E0061", line: 1 },
    ],
    blocks: moves,
  },
};
