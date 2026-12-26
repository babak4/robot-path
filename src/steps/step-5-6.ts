import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn take_rope() -> [u32; 6]"),
  command("fn tie(part: &[u32])"),
];

const cave = (
  rows: string[],
  robot: MapSpec["robot"],
  beacon: { x: number; y: number },
): MapSpec => ({
  ...mapFromText(rows, robot, beacon),
  inputs: { take_rope: [{ list: [1, 2, 3, 4, 5, 6] }] },
  says: {
    take_rope: "Ferro takes a rope with knots {result}.",
    tie: "The crew tie on with knots {0}.",
  },
});

const goal = (knots: number[]): Goal => ({
  kind: "all",
  goals: [
    {
      kind: "tasks",
      inOrder: true,
      tasks: [
        {
          command: "tie",
          args: [{ list: knots }],
          missing: `tie on with knots ${knots.join(", ")}`,
        },
        { command: "walk", missing: "walk after the crew have tied on" },
      ],
    },
    { kind: "reachBeacon" },
  ],
});

// range picks the safe knots, such as 1..5. walk is the way to the beacon.
const solutionFor = (range: string, walk: string) => `fn safe_part(rope: &[u32]) -> &[u32] {
  &rope[${range}]
}
let rope = take_rope();
let safe = safe_part(&rope);
tie(safe);
${walk}`;

const mistakesFor = (range: string) => [
  {
    source: `fn safe_part() -> &[u32] {
  let rope = take_rope();
  &rope[${range}]
}
tie(safe_part());`,
    code: "E0106",
    line: 1,
  },
  {
    source: `fn safe_part(rope: &[u32]) -> &[u32] {
  let rope = take_rope();
  &rope[${range}]
}`,
    code: "E0515",
    line: 3,
  },
  {
    source: `fn safe_part(rope: &[u32]) -> &[u32] {
  &rope[${range}]
}
let safe;
{
  let rope = take_rope();
  safe = safe_part(&rope);
}
tie(safe);`,
    code: "E0597",
    line: 7,
  },
];

export const step56: CodeStep = {
  id: "5.6",
  subject: "Dangling references",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html#dangling-references",
  briefing:
    "The first and last knots of the rope are worn. Only the 4 in the middle are safe to tie on with. A function can give back a slice of what it was lent, but the rope must still be there when the slice is used. Write safe_part to take the rope as &[u32] and give back the safe knots. Tie on, then lead the crew to the beacon. You can use walk(tiles), turn_left(), turn_right(), take_rope() and tie(part).",
  goalText:
    "Tie on with the safe knots, using a function that gives back a reference, then walk to the beacon.",
  successText:
    "Everyone is out of the caves. Something in there lit their way, and the Wren's lights work again.",
  pythonNote:
    "Python keeps an object for as long as any name points to it. In Rust the owner decides. " +
    "A reference may never outlive the value it points to, and the compiler checks that.",
  mode: "typed",
  needs: ["refResult"],
  hint:
    "Make the rope outside the function and lend it in, so it lives on after the call. " +
    "Indexes start at 0, so knot 2 is at index 1. The first line is " +
    "fn safe_part(rope: &[u32]) -> &[u32] {",
  puzzle: {
    map: cave(
      ["rrrcrrrr", "rggggcgr", "rggggggr", "ppppppgg", "rggggggr", "rgcggggr", "rrrrrcrr"],
      { x: 0, y: 3, facing: "east" },
      { x: 5, y: 3 },
    ),
    commands,
    starter: "// Write safe_part here, then use it.\n",
    goal: goal([2, 3, 4, 5]),
    solution: solutionFor("1..5", "walk(5);"),
    mistakes: mistakesFor("1..5"),
  },
  remix: {
    map: cave(
      ["rrrrrcrr", "rcgggpgr", "rggggpgr", "rgpppppg", "rggggggr", "rggcgggr", "rrcrrrrr"],
      { x: 2, y: 3, facing: "east" },
      { x: 5, y: 1 },
    ),
    note: "This time only the last 3 knots are safe: 4, 5 and 6. The beacon is round a corner.",
    commands,
    starter: "// Write safe_part here, then use it.\n",
    goal: goal([4, 5, 6]),
    solution: solutionFor("3..", "walk(3);\nturn_left();\nwalk(2);"),
    mistakes: mistakesFor("3.."),
  },
};
