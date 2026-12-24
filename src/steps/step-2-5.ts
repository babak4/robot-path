import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn load_fuel(litres: u32)"),
];

type Sums = { body: string; tiles: number };

const program = (signature: string, body: string, given: string, tiles: number) =>
  `fn ${signature} {\n  ${body}\n}\nload_fuel(${given});\nwalk(${tiles});`;

// The gaps are the signature with its result, the body and the call.
const gapsFor = (tiles: number) => `fn ____ {\n  ____\n}\nload_fuel(____);\nwalk(${tiles});`;

const SIGNATURE = "fuel_needed(distance: u32) -> u32";

const solutionFor = ({ body, tiles }: Sums) =>
  program(SIGNATURE, body, `fuel_needed(${tiles})`, tiles);

const mistakesFor = ({ body, tiles }: Sums) => [
  {
    source: program(SIGNATURE, `${body};`, `fuel_needed(${tiles})`, tiles),
    code: "E0308",
    line: 1,
  },
  {
    source: program("fuel_needed(distance: u32)", body, `fuel_needed(${tiles})`, tiles),
    code: "E0308",
    line: 4,
  },
  { source: program(SIGNATURE, body, "fuel_needed()", tiles), code: "E0061", line: 4 },
];

const says = { load_fuel: "Ferro loads {0} litres of fuel." };

const goal = (litres: number, missing: string): Goal => ({
  kind: "all",
  goals: [
    {
      kind: "tasks",
      inOrder: true,
      tasks: [
        { command: "load_fuel", args: [litres], missing },
        { command: "walk", missing: "walk to the beacon after loading the fuel" },
      ],
    },
    { kind: "reachBeacon" },
  ],
});

const dunes = (rows: string[], from: MapSpec["robot"], beacon: { x: number; y: number }) => ({
  ...mapFromText(rows, from, beacon),
  says,
});

const puzzleSums: Sums = { body: "distance * 2 + 1", tiles: 6 };
const remixSums: Sums = { body: "distance * 3 + 2", tiles: 5 };

export const step25: CodeStep = {
  id: "2.5",
  subject: "Return values",
  docsUrl:
    "https://doc.rust-lang.org/book/ch03-03-how-functions-work.html#functions-with-return-values",
  briefing:
    "Ferro's tank is nearly empty, and the beacon is 6 tiles away. Each tile takes 2 litres, " +
    "and 1 more is kept spare. Write a function that works out the fuel. -> u32 says what it " +
    "gives back. Its last line, with no semicolon, is the value it gives. " +
    "You can use walk(tiles), turn_left(), turn_right() and load_fuel(litres).",
  goalText:
    "Load exactly the fuel needed, then reach the beacon, with a function that gives a value.",
  successText: "13 litres, just enough. You reached the beacon.",
  pythonNote:
    "Python needs return. In Rust, the last expression of a function is its value, as long " +
    "as it has no semicolon. A semicolon turns it into a statement, which gives nothing.",
  mode: "gaps",
  needs: ["fn", "fnResult"],
  hint:
    "The function takes the distance and gives the litres: 2 for each tile, plus 1. " +
    "Do not end that line with a semicolon. Start with fn fuel_needed(distance: u32) -> u32 {",
  puzzle: {
    map: dunes(
      ["ddddrddd", "drdddddd", "dddddddd", "dppppppp", "dddddddd", "ddrddddr", "dddddddd"],
      { x: 1, y: 3, facing: "east" },
      { x: 7, y: 3 },
    ),
    commands,
    starter: "",
    goal: goal(13, "load the fuel it needs, 13 litres"),
    solution: solutionFor(puzzleSums),
    mistakes: mistakesFor(puzzleSums),
    gaps: gapsFor(puzzleSums.tiles),
  },
  remix: {
    map: dunes(
      ["dddddddd", "dpdddrdd", "dpdddddd", "dpddrddd", "dpdddddd", "dpdddddd", "rdddddrd"],
      { x: 1, y: 0, facing: "south" },
      { x: 1, y: 5 },
    ),
    commands,
    starter: "",
    note: "This time each tile takes 3 litres, 2 more are kept spare, and the beacon is 5 tiles away.",
    goal: goal(17, "load the fuel it needs, 17 litres"),
    solution: solutionFor(remixSums),
    mistakes: mistakesFor(remixSums),
    gaps: gapsFor(remixSums.tiles),
  },
};
