import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_rope() -> [u32; 6]"),
  command("fn tie(part: &[u32])"),
];

const cave = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { take_rope: [{ list: [1, 2, 3, 4, 5, 6] }] },
  says: {
    take_rope: "Ferro takes a rope with knots {result}.",
    tie: "A helper ties on with knots {0}.",
  },
});

const goal = (parts: number[][]): Goal => ({
  kind: "tasks",
  inOrder: true,
  tasks: parts.map((part) => ({
    command: "tie",
    args: [{ list: part }],
    missing: `tie with ${part.length === 1 ? "knot" : "knots"} ${part.join(", ")}`,
  })),
});

const solution = `let rope = take_rope();
let short = &rope[..2];
let long = &rope[2..];
tie(short);
tie(long);`;

const threeParts = `let rope = take_rope();
let short = &rope[..1];
let middle = &rope[1..3];
let long = &rope[3..];
tie(short);
tie(middle);
tie(long);`;

export const step55: Step = {
  id: "5.5",
  subject: "Slices",
  docsUrl: "https://doc.rust-lang.org/book/ch04-03-slices.html#other-slices",
  briefing:
    "The way out is steep, and there is one rope with 6 knots, numbered 1 to 6. Bo ties on " +
    "with the first 2 knots, and Ada with the other 4. A slice borrows part of an array: " +
    "&rope[..2] is the first two, &rope[2..] is the rest, and &rope[1..3] is from index 1 up " +
    "to 3, without 3. Nobody cuts the rope. You can use take_rope() and tie(part).",
  goalText: "Tie with the first 2 knots, then with the other 4, using slices.",
  successText: "Bo and Ada are tied on to one rope, and it is still in one piece.",
  pythonNote:
    "Python's rope[:2] makes a new list. Rust's &rope[..2] copies nothing: it is a borrow of " +
    "part of the array, so the borrowing rules hold for it too.",
  mode: "typed",
  needs: ["slice"],
  hint:
    "Each part is lent, so it needs & in front. Both parts can be lent at once, because they " +
    "only look. The first new line is let short = &rope[..2];",
  puzzle: {
    map: cave(
      ["rrrrrrcr", "rgcggggr", "rggggggg", "cgpppggr", "rgpppgcr", "rggggggr", "rrrgrcrr"],
      { x: 3, y: 4, facing: "south" },
    ),
    commands,
    starter: "let rope = take_rope();\n",
    goal: goal([
      [1, 2],
      [3, 4, 5, 6],
    ]),
    solution,
    mistakes: [
      { source: solution.replace("tie(short)", "tie(rope)"), code: "E0308", line: 4 },
      { source: solution.replace("&rope[..2]", "rope[..2]"), code: "E0277", line: 2 },
      {
        source:
          "let mut rope = take_rope();\nlet short = &rope[..2];\nlet long = &mut rope[2..];\n" +
          "tie(long);\ntie(short);",
        code: "E0502",
        line: 3,
      },
    ],
  },
  remix: {
    map: cave(
      ["rcrrrrrr", "rggggcgr", "gggggggr", "rggpppgc", "rcgpppgr", "rggggggr", "rrcrgrrr"],
      { x: 4, y: 4, facing: "south" },
    ),
    note: "This time three helpers tie on, with the first knot, the next 2 and the last 3.",
    commands,
    starter: "let rope = take_rope();\n",
    goal: goal([[1], [2, 3], [4, 5, 6]]),
    solution: threeParts,
    mistakes: [
      { source: threeParts.replace("tie(short)", "tie(rope)"), code: "E0308", line: 5 },
      { source: threeParts.replace("&rope[1..3]", "rope[1..3]"), code: "E0277", line: 3 },
      {
        source:
          "let mut rope = take_rope();\nlet short = &rope[..1];\nlet long = &mut rope[3..];\n" +
          "tie(long);\ntie(short);",
        code: "E0502",
        line: 3,
      },
    ],
  },
};
