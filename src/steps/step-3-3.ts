import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn locate() -> (i32, i32)"),
  command("fn send_position(position: (i32, i32))"),
];

// first and second are how target is made from x and y, such as "x + 2" and "y - 1".
type Move = { first: string; second: string };

const program = (made: string, target: string, { first }: Move, sent: string) =>
  `let ${made} = locate();\nlet target = (${first}, ${target});\nsend_position(${sent});`;

const solutionFor = (move: Move) => program("(x, y)", move.second, move, "target");

const mistakesFor = (move: Move) => [
  { source: program("(x, y, z)", move.second, move, "target"), code: "E0308", line: 1 },
  { source: program("(x, y)", move.second, move, "target.0"), code: "E0308", line: 3 },
  { source: program("(x, y)", "true", move, "target"), code: "E0308", line: 3 },
];

const tower = (rows: string[], robot: MapSpec["robot"], here: [number, number]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { locate: [{ list: here }] },
  says: {
    locate: "Ferro finds it is at ({result}).",
    send_position: "Ferro sends the position ({0}).",
  },
});

const goal = (position: [number, number]): Goal => ({
  kind: "tasks",
  tasks: [
    {
      command: "send_position",
      args: [{ list: position }],
      missing: `send the position (${position.join(", ")})`,
    },
  ],
});

export const step33: CodeStep = {
  id: "3.3",
  subject: "Tuples",
  docsUrl: "https://doc.rust-lang.org/book/ch03-02-data-types.html#the-tuple-type",
  briefing:
    "The crew's camp is 2 tiles east and 1 tile north of Ferro. The radio needs its position, " +
    "to tell them where to look. A tuple holds a few values together, such as (4, 3). " +
    "let (x, y) = takes it apart into two names, and (x + 2, y - 1) makes a new one. " +
    "locate() gives Ferro's own position. You can use locate() and send_position(position).",
  goalText: "Send the camp's position as a tuple.",
  successText: "The position is sent. Ferro is on the crew's map now.",
  pythonNote:
    "Tuples work much as in Python, and so does taking one apart. But a Rust tuple's types " +
    "are fixed: (i32, i32) always has two whole numbers, so a third name or a true does not fit.",
  mode: "typed",
  needs: ["tuple"],
  hint:
    "Take Ferro's position apart into x and y, make the camp's position from them, and send " +
    "it. The first line is let (x, y) = locate();",
  puzzle: {
    map: tower(
      ["gggggggg", "ggggrggg", "gcgggggg", "ggggpmgg", "ggrggggg", "ggggggcg", "gggggggg"],
      { x: 4, y: 3, facing: "east" },
      [4, 3],
    ),
    commands,
    starter: "// Where is the camp?\n",
    goal: goal([6, 2]),
    solution: solutionFor({ first: "x + 2", second: "y - 1" }),
    mistakes: mistakesFor({ first: "x + 2", second: "y - 1" }),
  },
  remix: {
    map: tower(
      ["gggggggg", "grgggggg", "ggggggcg", "ggmpgggg", "gggggrgg", "gcgggggg", "gggggggg"],
      { x: 3, y: 3, facing: "west" },
      [-1, 5],
    ),
    note: "This time locate gives (-1, 5), and the camp is 3 tiles west and 4 tiles south.",
    commands,
    starter: "// Where is the camp?\n",
    goal: goal([-4, 9]),
    solution: solutionFor({ first: "x - 3", second: "y + 4" }),
    mistakes: mistakesFor({ first: "x - 3", second: "y + 4" }),
  },
};
