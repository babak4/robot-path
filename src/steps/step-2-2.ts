import { command } from "../lang";
import { mapFromText } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn tracks_ahead() -> bool"),
];

const program = (condition: string, body: string, turn: string, tiles: number) =>
  `while ${condition} {\n  ${body};\n}\n${turn}();\nwalk(${tiles});`;

// The gaps are the loop's condition and its body. The body is one whole call, so that
// walk() with nothing in its brackets can be entered.
const gapsFor = (turn: string) => `while ____ {\n  ____;\n}\n${turn}();\nwalk(____);`;

const mistakesFor = (turn: string, tiles: number) => [
  { source: program("1", "walk(1)", turn, tiles), code: "E0308", line: 1 },
  { source: program("tracks_ahed()", "walk(1)", turn, tiles), code: "E0425", line: 1 },
  { source: program("tracks_ahead()", "walk()", turn, tiles), code: "E0061", line: 2 },
];

const says = { tracks_ahead: "Ferro looks for tracks ahead: {result}." };

export const step22: CodeStep = {
  id: "2.2",
  subject: "while loops",
  docsUrl:
    "https://doc.rust-lang.org/book/ch03-05-control-flow.html#streamlining-conditional-loops-with-while",
  briefing:
    "The crew's tracks lead off across the sand, but nobody wrote down how far. " +
    "A while loop runs its body again and again, as long as its condition is true. " +
    "tracks_ahead() gives true while there are tracks on the next tile. " +
    "Fill the gaps. You can use walk(tiles), turn_left(), turn_right() and tracks_ahead().",
  goalText: "Reach the beacon, with a while loop.",
  successText: "You followed the tracks to the beacon.",
  pythonNote:
    "while works as in Python, with braces in place of the colon. The condition must be a " +
    "bool: while 1 is not allowed, because Rust never treats a number as true or false.",
  mode: "gaps",
  needs: ["while"],
  hint:
    "Ferro cannot count the tracks, so let the sensor decide. Keep walking one tile while " +
    "there are tracks ahead, then turn towards the beacon. Start with while tracks_ahead() {",
  puzzle: {
    map: {
      ...mapFromText(
        ["ddddddrd", "dttttddd", "rddddddd", "dddddddr", "ddrddddd", "dddddrdd", "dddddddd"],
        { x: 0, y: 1, facing: "east" },
        { x: 4, y: 3 },
      ),
      says,
    },
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    solution: program("tracks_ahead()", "walk(1)", "turn_right", 2),
    mistakes: mistakesFor("turn_right", 2),
    gaps: gapsFor("turn_right"),
  },
  remix: {
    map: {
      ...mapFromText(
        ["dddrdddd", "dddddddd", "drdddddd", "dddddddd", "ddddrddd", "dttttttd", "rddddddd"],
        { x: 0, y: 5, facing: "east" },
        { x: 6, y: 2 },
      ),
      says,
    },
    commands,
    starter: "",
    goal: { kind: "reachBeacon" },
    note: "This time the tracks are longer, and the beacon is 3 tiles to the left of where they end.",
    solution: program("tracks_ahead()", "walk(1)", "turn_left", 3),
    mistakes: mistakesFor("turn_left", 3),
    gaps: gapsFor("turn_left"),
  },
};
