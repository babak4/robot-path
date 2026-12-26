import { mapFromText } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  { name: "walk", params: [{ name: "tiles", type: { kind: "u32" } }], result: { kind: "unit" } },
  { name: "turn_left", params: [], result: { kind: "unit" } },
  { name: "turn_right", params: [], result: { kind: "unit" } },
];

const program = (range: string, name: string, first: string, second: string) =>
  `for distance in ${range} {\n  walk(${name});\n  ${first}();\n  walk(1);\n  ${second}();\n}`;

// The gaps are the loop's variable, its range and what walk is given.
const gapsFor = (first: string, second: string) =>
  `for ____ in ____ {\n  walk(____);\n  ${first}();\n  walk(1);\n  ${second}();\n}`;

const mistakesFor = (range: string, first: string, second: string) => [
  { source: program("4", "distance", first, second), code: "E0277", line: 1 },
  { source: program(range, "distanse", first, second), code: "E0425", line: 2 },
  { source: program("1..true", "distance", first, second), code: "E0308", line: 1 },
];

export const step21: CodeStep = {
  id: "2.1",
  subject: "for loops and ranges",
  docsUrl:
    "https://doc.rust-lang.org/book/ch03-05-control-flow.html#looping-through-a-collection-with-for",
  briefing:
    "The crew's tracks climb the dunes like stairs, and each stair is longer than the last. " +
    "A for loop runs its body once for each number in a range. 1..4 gives 1, 2 and 3, and " +
    "stops before 4. Fill the gaps. walk(tiles), turn_left() and turn_right() are already in place.",
  goalText: "Reach the beacon across the sand, with a for loop.",
  successText: "You reached the beacon.",
  pythonNote:
    "for distance in 1..4 is Python's for distance in range(1, 4). There is no colon: " +
    "the body goes between { and }.",
  mode: "gaps",
  needs: ["for"],
  hint:
    "Each time round, Ferro walks one tile further east, then one tile north. The walks are " +
    "1, 2 and 3 tiles. Start with for distance in 1..4 {",
  puzzle: {
    map: mapFromText(
      ["ddddrddd", "rddddddd", "ddddddpd", "dddppppd", "dpppdddd", "ppdddddd", "ddrddddr"],
      { x: 0, y: 5, facing: "east" },
      { x: 6, y: 2 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: program("1..4", "distance", "turn_left", "turn_right"),
    mistakes: mistakesFor("1..4", "turn_left", "turn_right"),
    gaps: gapsFor("turn_left", "turn_right"),
  },
  remix: {
    map: mapFromText(
      ["ddddddrd", "dpppdddd", "dddppppd", "ddddddpd", "rddddddd", "dddddrdd", "dddddddd"],
      { x: 1, y: 1, facing: "east" },
      { x: 6, y: 3 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: program("2..4", "distance", "turn_right", "turn_left"),
    mistakes: mistakesFor("2..4", "turn_right", "turn_left"),
    gaps: gapsFor("turn_right", "turn_left"),
  },
};
