import { moves } from "../blocks";
import { command } from "../lang";
import { mapFromText } from "../world";
import { letBlock } from "./level-1-blocks";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
];

const blocks = [letBlock(false), ...moves];

const program = (first: string, turn: string, second: string) =>
  `${first}\nwalk(${second});\n${turn}();\nwalk(distance);`;

const mistakesFor = (distance: number, turn: string) => [
  { source: program(`let distance = ${distance};`, turn, "distanse"), code: "E0425", line: 2 },
  { source: program(`let distance = ${distance}`, turn, "distance"), code: null, line: 1 },
  { source: program("let distance = true;", turn, "distance"), code: "E0308", line: 2 },
];

export const step12: CodeStep = {
  id: "1.2",
  subject: "Variables with let",
  docsUrl: "https://doc.rust-lang.org/book/ch03-01-variables-and-mutability.html",
  briefing:
    "The path from the ship bends once, and both legs are the same length. " +
    "let gives a value a name: let distance = 4; Then use the name wherever you need the " +
    "value, as in walk(distance);. Change one line, and every walk changes with it. " +
    "You can use walk(tiles), turn_left() and turn_right().",
  goalText: "Reach the beacon, with a variable made by let.",
  successText: "You reached the beacon, and the distance has a name.",
  pythonNote:
    "In Python you write distance = 4. In Rust you write let distance = 4; " +
    "let says a new name starts here, and the line ends with a semicolon.",
  mode: "blocks",
  needs: ["let"],
  hint:
    "Both legs of the path are 4 tiles. Name that number first, then walk, turn right " +
    "and walk again. Your first line is let distance = 4;",
  puzzle: {
    map: mapFromText(
      ["ggggcggg", "gpppppgr", "gggggpgg", "grgggpgg", "gggggpgc", "ggcggpgg", "gggggggg"],
      { x: 1, y: 1, facing: "east" },
      { x: 5, y: 5 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: program("let distance = 4;", "turn_right", "distance"),
    mistakes: mistakesFor(4, "turn_right"),
    blocks, // turn_left is the block that is not needed
  },
  remix: {
    map: mapFromText(
      ["gggggggg", "grggcggg", "ggggpggr", "ggggpggg", "ggggpggg", "gppppggg", "ggggggcg"],
      { x: 1, y: 5, facing: "east" },
      { x: 4, y: 2 },
    ),
    note: "This time both legs are 3 tiles, and the path bends to the left.",
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: program("let distance = 3;", "turn_left", "distance"),
    mistakes: mistakesFor(3, "turn_left"),
    blocks,
  },
};
