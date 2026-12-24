import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec, type Position } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn tracks_ahead() -> bool"),
  command("fn open_cache(turns: u32)"),
];

type Dials = { body: string; range: string; total: number };

const program = (body: string, name: string, range: string, call: string) =>
  `fn turns_needed(dial: u32) -> u32 {\n  ${body}\n}\nwhile tracks_ahead() {\n  walk(1);\n}\n` +
  `let ${name} = 0;\nfor dial in ${range} {\n  total += turns_needed(dial);\n}\n${call};`;

// The gaps are the function's body, the total with its mut, the range and the last call.
const gaps =
  "fn turns_needed(dial: u32) -> u32 {\n  ____\n}\nwhile tracks_ahead() {\n  walk(1);\n}\n" +
  "let ____ = 0;\nfor dial in ____ {\n  total += turns_needed(dial);\n}\n____;";

const solutionFor = ({ body, range }: Dials) =>
  program(body, "mut total", range, "open_cache(total)");

const mistakesFor = ({ body, range }: Dials) => [
  { source: program(body, "total", range, "open_cache(total)"), code: "E0384", line: 9 },
  { source: program(`${body};`, "mut total", range, "open_cache(total)"), code: "E0308", line: 1 },
  { source: program(body, "mut total", range, "open_cache()"), code: "E0061", line: 11 },
];

const says = {
  tracks_ahead: "Ferro looks for tracks ahead: {result}.",
  open_cache: "Ferro turns the dials {0} times.",
};

// Bo's buried supplies are drawn as a crate. open_cache works only beside it.
const dunes = (rows: string[], robot: MapSpec["robot"], cache: Position): MapSpec => ({
  ...mapFromText(rows, robot, null, { crates: [cache] }),
  near: { open_cache: cache },
  says,
});

const goal = ({ total }: Dials): Goal => ({
  kind: "tasks",
  tasks: [
    {
      command: "open_cache",
      args: [total],
      missing: `open the cache beside it, with ${total} turns`,
    },
  ],
});

const puzzleDials: Dials = { body: "dial * 3", range: "1..=3", total: 18 };
const remixDials: Dials = { body: "dial * 2", range: "1..=4", total: 20 };

export const step26: CodeStep = {
  id: "2.6",
  subject: "Putting level 2 together",
  docsUrl: "https://doc.rust-lang.org/book/ch03-00-common-programming-concepts.html",
  briefing:
    "Bo's tracks end at the buried cache. Its lock has 3 dials, and each dial needs three " +
    "times its number of turns: 3, then 6, then 9. Follow the tracks with a while loop. " +
    "Add up the turns with a for loop and your own function. 1..=3 includes the 3. " +
    "You can use walk(tiles), turn_left(), turn_right(), tracks_ahead() and open_cache(turns).",
  goalText:
    "Open the cache with the right number of turns, using a function, a for loop and a while loop.",
  successText: "The cache is open. Bo's supplies are safe, and Ferro has fuel for the treads.",
  pythonNote:
    "1..=3 is Python's range(1, 4): the = takes in the last number. " +
    "total += works as in Python, but only on a variable made with let mut.",
  mode: "gaps",
  needs: ["fn", "for", "while"],
  hint:
    "turns_needed gives three times the dial, with no semicolon. The total starts at 0 " +
    "and must change, so it needs mut. The function's line is dial * 3",
  puzzle: {
    map: dunes(
      ["ddddrddd", "drdddddd", "ddddddrd", "dttttddd", "dddddddd", "ddrdddrd", "dddddddd"],
      { x: 0, y: 3, facing: "east" },
      { x: 5, y: 3 },
    ),
    commands,
    starter: "",
    goal: goal(puzzleDials),
    solution: solutionFor(puzzleDials),
    mistakes: mistakesFor(puzzleDials),
    gaps,
  },
  remix: {
    map: dunes(
      ["ddtddddr", "ddtddddd", "rdtdddrd", "ddtddddd", "ddtddddd", "dddddddd", "drdddddd"],
      { x: 2, y: 0, facing: "south" },
      { x: 2, y: 5 },
    ),
    note: "This time the lock has 4 dials, and each needs twice its number of turns.",
    commands,
    starter: "",
    goal: goal(remixDials),
    solution: solutionFor(remixDials),
    mistakes: mistakesFor(remixDials),
    gaps,
  },
};
