import { moves } from "../blocks";
import { command } from "../lang";
import { mapFromText, type MapSpec } from "../world";
import { ifBlock, ifElseBlock } from "./level-1-blocks";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn rock_ahead() -> bool"),
];

const blocks = [ifElseBlock, ifBlock, ...moves]; // if without else is the block not needed

const program = (first: string, condition: string) =>
  `${first}\nif ${condition} {\n  turn_left();\n} else {\n  turn_right();\n}\nwalk(3);`;

const solution = program("walk(2);", "rock_ahead()");

const mistakes = [
  { source: program("walk(2);", "1"), code: "E0308", line: 2 },
  { source: program("walk(2);", "rock_ahed()"), code: "E0425", line: 2 },
  { source: program("walk(2)", "rock_ahead()"), code: null, line: 1 },
];

const says = { rock_ahead: "Ferro looks for a rock ahead: {result}." };

const site = (rows: string[], beacon: { x: number; y: number }): MapSpec => ({
  ...mapFromText(rows, { x: 0, y: 3, facing: "east" }, beacon),
  says,
});

export const step15: CodeStep = {
  id: "1.5",
  subject: "if and else",
  docsUrl: "https://doc.rust-lang.org/book/ch03-05-control-flow.html#if-expressions",
  briefing:
    "Ferro's new scanner can tell if a rock is in the way. " +
    "if runs its block only when the condition is true. else runs the other block when it " +
    "is false. rock_ahead() gives true when the next tile is a rock. Turn left at a rock, " +
    "and right otherwise. You can use walk(tiles), turn_left(), turn_right() and rock_ahead().",
  goalText: "Reach the beacon, with an if.",
  successText: "The scanner works. You reached the beacon.",
  pythonNote:
    "There is no colon after the condition, and no brackets are needed round it. " +
    "The blocks go between { and }. The condition must be a bool: if 1 is not allowed.",
  mode: "blocks",
  needs: ["if"],
  hint:
    "After 2 tiles, ask the scanner. If it sees a rock, turn left, else turn right. " +
    "Then walk the last 3 tiles. Your if line is if rock_ahead() {",
  puzzle: {
    map: site(
      ["ggpggcgg", "grpggggr", "ggpggggg", "ppprgggg", "gggggcgg", "gcgggggg", "ggggggrg"],
      { x: 2, y: 0 },
    ),
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution,
    mistakes,
    blocks,
  },
  remix: {
    map: site(
      ["gggggggr", "grgggcgg", "gggggggg", "pppggggg", "ggpggrgg", "ggpggggg", "gcpggggg"],
      { x: 2, y: 6 },
    ),
    note: "This time there may be no rock in the way.",
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution,
    mistakes,
    blocks,
  },
};
