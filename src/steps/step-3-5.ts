import { command } from "../lang";
import { mapFromText, type MapSpec, type Position, type Robot } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn next_beep() -> u32"),
];

type Arms = { one: string; two: string; other: string | null };

const program = (beeps: number, { one, two, other }: Arms) =>
  `for _ in 0..${beeps} {\n  match next_beep() {\n    ${one} => walk(2),\n` +
  `    ${two} => turn_left(),\n    3 => turn_right(),\n` +
  `${other === null ? "" : `    ${other}\n`}  }\n}`;

const right: Arms = { one: "1", two: "2", other: "_ => {}," };

const solutionFor = (beeps: number) => program(beeps, right).replace("_ => {},", "_ => {}");

const mistakesFor = (beeps: number) => [
  { source: program(beeps, { ...right, other: null }), code: "E0004", line: 2 },
  {
    source: solutionFor(beeps).replace("1 => walk(2),", "true => walk(2),"),
    code: "E0308",
    line: 3,
  },
  {
    source: solutionFor(beeps).replace("1 => walk(2),", "1 => walk(),"),
    code: "E0061",
    line: 3,
  },
];

// The beeps come from the tower, in order. Ferro walks, turns or ignores each one.
const tower = (rows: string[], robot: Robot, beacon: Position, beeps: number[]): MapSpec => ({
  ...mapFromText(rows, robot, beacon),
  inputs: { next_beep: beeps },
  says: { next_beep: "Ferro hears {result} beeps." },
});

export const step35: CodeStep = {
  id: "3.5",
  subject: "match on numbers",
  docsUrl: "https://doc.rust-lang.org/book/ch06-02-match.html",
  briefing:
    "The tower beeps directions to the beacon. 1 beep means walk 2 tiles, 2 means turn left " +
    "and 3 means turn right. Listen for 4 beeps. match compares a value with each pattern in " +
    "turn, and runs the arm that fits. _ fits anything else, and {} does nothing. " +
    "You can use walk(tiles), turn_left(), turn_right() and next_beep().",
  goalText: "Reach the beacon, with a match on each beep.",
  successText: "Ferro followed the beeps to the beacon.",
  pythonNote:
    "match is like Python's match, or a chain of if and elif. Rust checks that every number " +
    "has an arm, so you must say what happens to the rest, often with _ => {}.",
  mode: "typed",
  needs: ["match"],
  hint:
    "Inside a for loop of 4 turns, match on next_beep(), with one arm for each number and _ " +
    "for the rest. The match starts with match next_beep() {",
  puzzle: {
    map: tower(
      ["gggggggg", "grgpgggg", "gggpggrg", "gggpgmgg", "gcgpgggg", "gppppgcg", "gggggggg"],
      { x: 1, y: 5, facing: "east" },
      { x: 3, y: 1 },
      [1, 2, 1, 1],
    ),
    commands,
    starter: "// Listen for 4 beeps.\n",
    goal: { kind: "reachBeacon" },
    solution: solutionFor(4),
    mistakes: mistakesFor(4),
  },
  remix: {
    map: tower(
      ["gggggggg", "ggggmggg", "gcgggggg", "ggpppppg", "ggpggggg", "ggpgrgcg", "gggggggg"],
      { x: 2, y: 5, facing: "north" },
      { x: 6, y: 3 },
      [1, 3, 1, 9, 1],
    ),
    note: "This time listen for 5 beeps. One of them is 9, which is only noise.",
    commands,
    starter: "// Listen for 5 beeps.\n",
    goal: { kind: "reachBeacon" },
    solution: solutionFor(5),
    mistakes: mistakesFor(5),
  },
};
