import { moves } from "../blocks";
import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec, type Position, type Robot } from "../world";
import { callBlock, ifBlock, letBlock, takeAway } from "./level-1-blocks";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn rock_ahead() -> bool"),
  command("fn open_hatch(code: u32)"),
];

// turn_left is the block that is not needed.
const blocks = [letBlock(true), takeAway, ifBlock, callBlock("open_hatch", "code"), ...moves];

type Trip = { start: number; first: number; second: number };

const program = ({ start, first, second }: Trip, made: string, code: string) =>
  `let ${made} = ${start};\nwalk(${first});\nbattery -= ${first};\nif rock_ahead() {\n` +
  `  turn_right();\n}\nwalk(${second});\nbattery -= ${second};\nopen_hatch(${code});`;

const mistakesFor = (trip: Trip) => [
  { source: program(trip, "battery", "battery"), code: "E0384", line: 3 },
  { source: program(trip, "mut battery", "batery"), code: "E0425", line: 9 },
  { source: program(trip, "mut battery", ""), code: "E0061", line: 9 },
];

const says = {
  rock_ahead: "Ferro looks for a rock ahead: {result}.",
  open_hatch: "Ferro tries the code {0} on the hatch.",
};

// open_hatch works only beside the ship's hatch.
const crashSite = (rows: string[], robot: Robot, hatch: Position): MapSpec => ({
  ...mapFromText(rows, robot, null),
  near: { open_hatch: hatch },
  says,
});

const goal = ({ start, first, second }: Trip): Goal => {
  const code = start - first - second;
  return {
    kind: "tasks",
    tasks: [
      {
        command: "open_hatch",
        args: [code],
        missing: `open the hatch beside the ship, with the code ${code}`,
      },
    ],
  };
};

const puzzleTrip: Trip = { start: 9, first: 4, second: 3 };
const remixTrip: Trip = { start: 12, first: 2, second: 5 };

export const step16: CodeStep = {
  id: "1.6",
  subject: "Putting level 1 together",
  docsUrl: "https://doc.rust-lang.org/book/ch03-00-common-programming-concepts.html#keywords",
  briefing:
    "Back at the Wren, the hatch is locked. Its code is the battery Ferro has left when it " +
    "gets there. The battery starts at 9, and each tile uses 1. A rock may block the path, " +
    "so ask the scanner and turn right if it sees one. " +
    "You can use walk(tiles), turn_left(), turn_right(), rock_ahead() and open_hatch(code).",
  goalText:
    "Stand beside the ship and open the hatch with the battery that is left, using let mut and an if.",
  successText: "The hatch is open. The crew left the scanner inside, and a note.",
  pythonNote:
    "Nothing new from Python here. Remember that a variable changes only if it has mut, " +
    "and that an if needs a real bool.",
  mode: "blocks",
  needs: ["mut", "if"],
  hint:
    "Walk 4 tiles and take 4 from the battery. If a rock is ahead, turn right. Walk 3, " +
    "take 3, and open the hatch with what is left. Your first line is let mut battery = 9;",
  puzzle: {
    map: crashSite(
      ["gggcgggg", "ppppprgg", "ggggpggc", "grggpggg", "ggggpggg", "ggggssgg", "gcggssgg"],
      { x: 0, y: 1, facing: "east" },
      { x: 4, y: 5 },
    ),
    commands,
    starter: "",
    goal: goal(puzzleTrip),
    solution: program(puzzleTrip, "mut battery", "battery"),
    mistakes: mistakesFor(puzzleTrip),
    blocks,
  },
  remix: {
    map: crashSite(
      ["ppprgggg", "ggpggcgg", "ggpggggg", "rgpggggr", "ggpggggg", "ggpgggcg", "ggssgggg"],
      { x: 0, y: 0, facing: "east" },
      { x: 2, y: 6 },
    ),
    note: "This time the battery starts at 12, and the walks are 2 tiles and then 5.",
    commands,
    starter: "",
    goal: goal(remixTrip),
    solution: program(remixTrip, "mut battery", "battery"),
    mistakes: mistakesFor(remixTrip),
    blocks,
  },
};
