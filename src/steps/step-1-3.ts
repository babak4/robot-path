import { moves } from "../blocks";
import { command } from "../lang";
import { mapFromText, type Goal } from "../world";
import { callBlock, letBlock, takeAway } from "./level-1-blocks";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn show_battery(level: u32)"),
];

const blocks = [letBlock(true), takeAway, callBlock("show_battery", "level"), ...moves];

type Trip = { start: number; first: number; second: number };

const program = ({ start, first, second }: Trip, made: string, shown: [string, string]) =>
  `let ${made} = ${start};\nwalk(${first});\nbattery -= ${first};\nshow_battery(${shown[0]});\n` +
  `turn_left();\nwalk(${second});\nbattery -= ${second};\nshow_battery(${shown[1]});`;

const mistakesFor = (trip: Trip) => [
  { source: program(trip, "battery", ["battery", "battery"]), code: "E0384", line: 3 },
  { source: program(trip, "mut battery", ["batery", "battery"]), code: "E0425", line: 4 },
  { source: program(trip, "mut battery", ["", "battery"]), code: "E0061", line: 4 },
];

const goal = ({ start, first, second }: Trip): Goal => {
  const [after, last] = [start - first, start - first - second];
  return {
    kind: "all",
    goals: [
      {
        kind: "tasks",
        inOrder: true,
        tasks: [
          { command: "show_battery", args: [after], missing: `show the battery at ${after}` },
          { command: "show_battery", args: [last], missing: `then show the battery at ${last}` },
        ],
      },
      { kind: "reachBeacon" },
    ],
  };
};

const says = { show_battery: "Ferro's battery shows {0}." };

const puzzleTrip: Trip = { start: 10, first: 3, second: 4 };
const remixTrip: Trip = { start: 12, first: 5, second: 2 };

export const step13: CodeStep = {
  id: "1.3",
  subject: "Changing a variable with mut",
  docsUrl: "https://doc.rust-lang.org/book/ch03-01-variables-and-mutability.html",
  briefing:
    "Ferro's battery is at 10, and each tile walked uses 1. Keep the battery up to date, " +
    "and show it after each walk. A variable can change only if it is made with let mut. " +
    "battery -= 3; takes 3 away. " +
    "You can use walk(tiles), turn_left(), turn_right() and show_battery(level).",
  goalText:
    "Reach the beacon, showing the battery after each walk, with a variable made by let mut.",
  successText: "You reached the beacon, and Ferro knows how much battery is left.",
  pythonNote:
    "In Python every name can change. In Rust a variable stays the same unless you write " +
    "mut. -= works as in Python.",
  mode: "blocks",
  needs: ["mut"],
  hint:
    "Walk 3 tiles, take 3 from the battery and show it. Then turn left and do the same " +
    "for 4 tiles. Your first line is let mut battery = 10;",
  puzzle: {
    map: {
      ...mapFromText(
        ["gggggggr", "ggggpggg", "gcggpggg", "ggggpgcg", "grggpggg", "gppppggg", "gggggrgg"],
        { x: 1, y: 5, facing: "east" },
        { x: 4, y: 1 },
      ),
      says,
    },
    commands,
    starter: "",
    goal: goal(puzzleTrip),
    solution: program(puzzleTrip, "mut battery", ["battery", "battery"]),
    mistakes: mistakesFor(puzzleTrip),
    blocks, // turn_right is the block that is not needed
  },
  remix: {
    map: {
      ...mapFromText(
        ["ggcggggg", "gggggrgg", "rggggggg", "ggggggpg", "ggrgggpg", "gppppppg", "ggggcggg"],
        { x: 1, y: 5, facing: "east" },
        { x: 6, y: 3 },
      ),
      says,
    },
    note: "This time the battery starts at 12, and the walks are 5 tiles and then 2.",
    commands,
    starter: "",
    goal: goal(remixTrip),
    solution: program(remixTrip, "mut battery", ["battery", "battery"]),
    mistakes: mistakesFor(remixTrip),
    blocks,
  },
};
