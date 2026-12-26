import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn dig() -> bool"),
  command("fn report_holes(count: u32)"),
];

const program = (name: string, condition: string, reported: string) =>
  `let ${name} = 0;\nloop {\n  holes += 1;\n  if ${condition} {\n    break;\n  }\n  walk(1);\n}\nreport_holes(${reported});`;

// The gaps are the counter with its mut, the condition, the break and what is reported.
const gaps =
  "let ____ = 0;\nloop {\n  holes += 1;\n  if ____ {\n    ____;\n  }\n  walk(1);\n}\nreport_holes(____);";

const mistakes = [
  { source: program("holes", "dig()", "holes"), code: "E0384", line: 3 },
  { source: program("mut holes", "dig()", "hole"), code: "E0425", line: 9 },
  { source: program("mut holes", "holes", "holes"), code: "E0308", line: 4 },
];

const says = { dig: "Ferro digs. Found it: {result}.", report_holes: "Ferro reports {0} holes." };

// The find is under the last hole: dig gives false until then, and true from there on.
const dunes = (rows: string[], y: number, holes: number): MapSpec => ({
  ...mapFromText(rows, { x: 1, y, facing: "east" }, null),
  inputs: { dig: [...Array<boolean>(holes - 1).fill(false), true] },
  says,
});

const goal = (holes: number): Goal => ({
  kind: "tasks",
  inOrder: true,
  tasks: [
    { command: "dig", missing: "dig for the supplies" },
    { command: "report_holes", args: [holes], missing: `report the ${holes} holes it dug` },
  ],
});

export const step23: CodeStep = {
  id: "2.3",
  subject: "loop and break",
  docsUrl: "https://doc.rust-lang.org/book/ch03-05-control-flow.html#repeating-code-with-loop",
  briefing:
    "Bo, one of the crew, buried half the supplies in a row of holes, and Ferro must find them. " +
    "A loop runs its body for ever, until break stops it. dig() gives true when Ferro " +
    "finds something. Count the holes as you go. You can use walk(tiles), turn_left(), " +
    "turn_right(), dig() and report_holes(count).",
  goalText:
    "Dig until you find the supplies, then report how many holes you dug, with loop and break.",
  successText: "Ferro found the supplies and reported the holes.",
  pythonNote:
    "loop is Python's while True. break works the same. The counter needs mut, because " +
    "Rust lets a variable change only if you say so.",
  mode: "gaps",
  needs: ["loop", "break"],
  hint:
    "Add one to holes, then dig. If dig() gives true, stop the loop with break. " +
    "The counter must be able to change, so start with let mut holes = 0;",
  puzzle: {
    map: dunes(
      ["ddddrddd", "drdddddd", "ddddddrd", "dddddddd", "rddddddd", "dddrdddd", "ddddddrd"],
      3,
      4,
    ),
    commands,
    starter: "",
    goal: goal(4),
    solution: program("mut holes", "dig()", "holes"),
    mistakes,
    gaps,
  },
  remix: {
    map: dunes(
      ["ddddddrd", "dddddddd", "dddddddd", "rdddrddd", "dddddddd", "ddrddddd", "dddddrdd"],
      2,
      6,
    ),
    commands,
    starter: "",
    note: "This time the supplies are deeper along the row.",
    goal: goal(6),
    solution: program("mut holes", "dig()", "holes"),
    mistakes,
    gaps,
  },
};
