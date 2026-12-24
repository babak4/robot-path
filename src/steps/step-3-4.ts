import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [command("fn tune(frequency: u32)")];

const list = (frequencies: number[]) => `[${frequencies.join(", ")}]`;

const solutionFor = (frequencies: number[]) =>
  `let frequencies = ${list(frequencies)};\nfor i in 0..frequencies.len() {\n` +
  "  tune(frequencies[i]);\n}";

const mistakesFor = (frequencies: number[]) => [
  {
    source: `let frequencies = ${list(frequencies)};\ntune(frequencies[${frequencies.length}]);`,
    code: "unconditional_panic",
    line: 2,
  },
  {
    source: `let frequencies = ${list(frequencies)};\nlet i: u32 = 1;\n` + "tune(frequencies[i]);",
    code: "E0277",
    line: 3,
  },
  {
    source: solutionFor(frequencies).replace(`, ${frequencies[2]},`, ", true,"),
    code: "E0308",
    line: 1,
  },
];

const tower = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  says: { tune: "Ferro tunes to {0}." },
});

const goal = (frequencies: number[]): Goal => ({
  kind: "tasks",
  inOrder: true,
  tasks: frequencies.map((frequency) => ({
    command: "tune",
    args: [frequency],
    missing: `tune to ${frequency}`,
  })),
});

const puzzleList = [88, 91, 97, 104];
const remixList = [72, 80, 88, 95, 101];

export const step34: CodeStep = {
  id: "3.4",
  subject: "Arrays and indexing",
  docsUrl: "https://doc.rust-lang.org/book/ch03-02-data-types.html#the-array-type",
  briefing:
    "Someone on this planet sends on four frequencies: 88, 91, 97 and 104. Ferro must listen " +
    "to each, in that order. An array holds values of one type, such as [88, 91]. " +
    "frequencies[0] is the first, and .len() says how many there are. " +
    "You can use tune(frequency).",
  goalText: "Tune to each frequency in order, reading them from an array by index.",
  successText: "Ferro has listened on every frequency. One of them is a recording.",
  pythonNote:
    "An array is like a Python list that cannot grow, and every value must have the same type. " +
    "An index is a usize, the type Rust uses for positions, so it is never below zero. " +
    "There are no negative indexes, and an index past the end stops the program.",
  mode: "typed",
  needs: ["index"],
  hint:
    "Put the frequencies in an array, then go through its indexes with a for loop and tune " +
    "to each. The first line is let frequencies = [88, 91, 97, 104];",
  puzzle: {
    map: tower(
      ["gggggggg", "ggrggggg", "ggggggcg", "gppppmgg", "gggggggg", "gcgggrgg", "gggggggg"],
      { x: 4, y: 3, facing: "east" },
    ),
    commands,
    starter: "// Listen to each frequency in turn.\n",
    goal: goal(puzzleList),
    solution: solutionFor(puzzleList),
    mistakes: mistakesFor(puzzleList),
  },
  remix: {
    map: tower(
      ["gggggggg", "gggggrgg", "gcgggggg", "ggmppppg", "gggggggg", "ggrggcgg", "gggggggg"],
      { x: 3, y: 3, facing: "west" },
    ),
    note: "This time there are five frequencies: 72, 80, 88, 95 and 101.",
    commands,
    starter: "// Listen to each frequency in turn.\n",
    goal: goal(remixList),
    solution: solutionFor(remixList),
    mistakes: mistakesFor(remixList),
  },
};
