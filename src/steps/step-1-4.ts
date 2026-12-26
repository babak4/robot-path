import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import { callBlock, letBlock, typedLet } from "./level-1-blocks";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn set_range(tiles: u8)"),
  command("fn set_offset(tiles: i32)"),
  command("fn set_power(on: bool)"),
];

// A typed let comes first, so that a let with a type is read as one. The let with no
// type is the block that is not needed.
const blocks = [
  typedLet,
  callBlock("set_range", "tiles"),
  callBlock("set_offset", "tiles"),
  callBlock("set_power", "on"),
  letBlock(false),
];

type Lets = { range: string; offset: string; power: string };

const program = ({ range, offset, power }: Lets) =>
  `let range: u8 = ${range};\nlet ${offset};\nlet power: bool = ${power};\n` +
  "set_range(range);\nset_offset(offset);\nset_power(power);";

const mistakesFor = (range: number, offset: number) => {
  const fine = { range: String(range), offset: `offset: i32 = ${offset}`, power: "true" };
  return [
    { source: program({ ...fine, range: "300" }), code: "overflowing_literals", line: 1 },
    { source: program({ ...fine, range: "250 + 10" }), code: "arithmetic_overflow", line: 1 },
    { source: program({ ...fine, power: "1" }), code: "E0308", line: 3 },
    { source: program({ ...fine, offset: `offset: u32 = ${-offset}` }), code: "E0308", line: 5 },
  ];
};

const solutionFor = (range: number, offset: number) =>
  program({ range: String(range), offset: `offset: i32 = ${offset}`, power: "true" });

const says = {
  set_range: "Ferro sets the scanner's range to {0} tiles.",
  set_offset: "Ferro sets the scanner's offset to {0} tiles.",
  set_power: "Ferro sets the scanner's power to {0}.",
};

const site = (rows: string[], x: number, y: number): MapSpec => ({
  ...mapFromText(rows, { x, y, facing: "east" }, null),
  says,
});

const goal = (range: number, offset: number): Goal => ({
  kind: "tasks",
  tasks: [
    { command: "set_range", args: [range], missing: `set the range to ${range}` },
    { command: "set_offset", args: [offset], missing: `set the offset to ${offset}` },
    { command: "set_power", args: [true], missing: "switch the power on with true" },
  ],
});

export const step14: CodeStep = {
  id: "1.4",
  subject: "Integer types and bool",
  docsUrl: "https://doc.rust-lang.org/book/ch03-02-data-types.html#integer-types",
  briefing:
    "Ferro has found the crew's scanner, and must set it up. Every value in Rust has a type, " +
    "and you can write it after the name: let range: u8 = 5; A u8 holds 0 to 255. An i32 " +
    "can be below zero. A bool is true or false. " +
    "You can use set_range(tiles), set_offset(tiles) and set_power(on).",
  goalText:
    "Set the range to 5, the offset to -2 and the power on, with a type written after a name.",
  successText: "The scanner hums. Ferro can see rocks before walking into them.",
  pythonNote:
    "Python's int has no limit, and you rarely write a type. In Rust each whole number type " +
    "has a size, and a value that does not fit is an error, not a bigger number.",
  mode: "blocks",
  needs: ["type"],
  hint:
    "set_range takes a u8, set_offset an i32 and set_power a bool. Make one variable of " +
    "each type, then pass each one on. Your first line is let range: u8 = 5;",
  puzzle: {
    map: site(
      ["ssgggcgg", "ssgggggr", "gggggggg", "grgggggg", "ggggggcg", "gggrgggg", "gggggggg"],
      2,
      1,
    ),
    commands,
    starter: "",
    goal: goal(5, -2),
    solution: solutionFor(5, -2),
    mistakes: mistakesFor(5, -2),
    blocks,
  },
  remix: {
    map: site(
      ["gggggcgg", "rggggggg", "gggggggg", "gggggrgg", "ggggggss", "gcggggss", "gggggggg"],
      5,
      4,
    ),
    note: "This time set the range to 9 and the offset to -4.",
    commands,
    starter: "",
    goal: goal(9, -4),
    solution: solutionFor(9, -4),
    mistakes: mistakesFor(9, -4),
    blocks,
  },
};
