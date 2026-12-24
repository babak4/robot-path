import { command } from "../lang";
import { mapFromText } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
];

type Shape = { first: string; second: string; sizes: [number, number, number] };

const program = ({ first, second, sizes }: Shape, param: string, calls: [string, string]) =>
  `fn zigzag(${param}) {\n  walk(size);\n  ${first}();\n  walk(size);\n  ${second}();\n}\n` +
  `${calls[0]};\n${calls[1]};\nzigzag(${sizes[2]});`;

// The gaps are the parameter with its type, what the first walk is given, and the first
// two calls. Each call is a whole gap, so that zigzag() with nothing in it can be entered.
const gapsFor = ({ first, second, sizes }: Shape) =>
  `fn zigzag(____) {\n  walk(____);\n  ${first}();\n  walk(size);\n  ${second}();\n}\n` +
  `____;\n____;\nzigzag(${sizes[2]});`;

const solutionFor = (shape: Shape) =>
  program(shape, "size: u32", [`zigzag(${shape.sizes[0]})`, `zigzag(${shape.sizes[1]})`]);

const mistakesFor = (shape: Shape) => {
  const [a, b] = shape.sizes;
  return [
    { source: program(shape, "size: u32", ["zigzag()", `zigzag(${b})`]), code: "E0061", line: 7 },
    {
      source: program(shape, "size: bool", [`zigzag(${a})`, `zigzag(${b})`]),
      code: "E0308",
      line: 7,
    },
    {
      source: program(shape, "size: u32", [`zigzag(${a})`, `zigzg(${b})`]),
      code: "E0425",
      line: 8,
    },
  ];
};

const puzzleShape: Shape = { first: "turn_left", second: "turn_right", sizes: [1, 2, 3] };
const remixShape: Shape = { first: "turn_right", second: "turn_left", sizes: [3, 1, 2] };

export const step24: CodeStep = {
  id: "2.4",
  subject: "Functions and parameters",
  docsUrl: "https://doc.rust-lang.org/book/ch03-03-how-functions-work.html#parameters",
  briefing:
    "The dunes rise in steps of different sizes. Each step is the same zigzag: walk, turn, " +
    "walk, turn back. Write it once as your own function. fn zigzag(size: u32) makes a " +
    "function with one parameter, and every parameter needs its type. " +
    "You can use walk(tiles), turn_left() and turn_right().",
  goalText: "Reach the beacon, with a function of your own.",
  successText: "Three zigzags, one function. You reached the beacon.",
  pythonNote:
    "fn is Python's def. Each parameter must say its type, as in size: u32. " +
    "A function can be called before or after the place where it is written.",
  mode: "gaps",
  needs: ["fn"],
  hint:
    "Each zigzag walks size tiles, turns, walks size tiles again and turns back. " +
    "The first is 1 tile, then 2, then 3. Start with fn zigzag(size: u32) {",
  puzzle: {
    map: mapFromText(
      ["ddrdddpd", "ddddddpr", "drddddpd", "dddppppd", "dddprddd", "dpppdrdd", "ppddddrd"],
      { x: 0, y: 6, facing: "east" },
      { x: 6, y: 0 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: solutionFor(puzzleShape),
    mistakes: mistakesFor(puzzleShape),
    gaps: gapsFor(puzzleShape),
  },
  remix: {
    map: mapFromText(
      ["ppppdddr", "dddpdrdd", "rddpdddd", "dddppddd", "ddddpppd", "drddddpd", "ddddrdpd"],
      { x: 0, y: 0, facing: "east" },
      { x: 6, y: 6 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    note: "This time the zigzags are 3, 1 and 2 tiles, and each turns right first.",
    solution: solutionFor(remixShape),
    mistakes: mistakesFor(remixShape),
    gaps: gapsFor(remixShape),
  },
};
