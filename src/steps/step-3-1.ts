import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [command("fn send(message: &str)")];

type Sign = { start: string; end: string };

const solutionFor = ({ start, end }: Sign) =>
  `let mut sign = String::from("${start}");\nsign.push_str("${end}");\nsend(&sign);`;

const mistakesFor = ({ start, end }: Sign) => [
  {
    source: `let mut sign: String = "${start}";\nsign.push_str("${end}");\nsend(&sign);`,
    code: "E0308",
    line: 1,
  },
  {
    source: `let sign = String::from("${start}");\nsign.push_str("${end}");\nsend(&sign);`,
    code: "E0596",
    line: 2,
  },
  {
    source: `let mut sign = String::from("${start}");\nsign.push_str("${end}");\nsend(sign);`,
    code: "E0308",
    line: 3,
  },
  { source: `let sign = "${start}" + "${end}";\nsend(sign);`, code: "E0369", line: 1 },
];

// The signal tower stands on the rocks in the middle. Ferro sends from beside it.
const tower = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  says: { send: 'Ferro sends "{0}" from the tower.' },
});

const goal = ({ start, end }: Sign): Goal => ({
  kind: "tasks",
  tasks: [
    {
      command: "send",
      args: [`${start}${end}`],
      missing: `send "${start}${end}"`,
    },
  ],
});

const puzzleSign: Sign = { start: "FERRO", end: "-7" };
const remixSign: Sign = { start: "WREN", end: "-CREW" };

export const step31: CodeStep = {
  id: "3.1",
  subject: "String and &str",
  docsUrl: "https://doc.rust-lang.org/book/ch08-02-strings.html#creating-a-new-string",
  briefing:
    "Ferro has reached the old signal tower. To use it, Ferro must send its own call sign, " +
    'FERRO-7. Text in quotes is a &str, which cannot change. String::from("FERRO") makes a ' +
    "String, which can grow when it is mut. push_str adds text to its end. send wants a &str, " +
    "so lend it the String with &. You can use send(message).",
  goalText: "Send the call sign, building it in a String.",
  successText: "The tower answers. Ferro's call sign is on the air.",
  pythonNote:
    'In Python, every text is a str, and "FERRO" + "-7" just works. Rust has two kinds: ' +
    "&str, fixed text in quotes, and String, text you own and can grow. Two &str cannot be added with +.",
  mode: "typed",
  needs: ["String"],
  hint:
    "Make a String that can change, add the end with push_str, then lend it to send with &. " +
    'The first line is let mut sign = String::from("FERRO");',
  puzzle: {
    map: tower(
      ["gggggggg", "ggrggggg", "gggggcgg", "ggmrrggg", "ggpggggg", "gcpggrgg", "gggggggg"],
      { x: 2, y: 4, facing: "north" },
    ),
    commands,
    starter: "// Build the call sign, then send it.\n",
    goal: goal(puzzleSign),
    solution: solutionFor(puzzleSign),
    mistakes: mistakesFor(puzzleSign),
  },
  remix: {
    map: tower(
      ["gggggggg", "gggggrgg", "gcgggggg", "gggrrmgg", "gggggpgg", "ggrggpcg", "gggggggg"],
      { x: 5, y: 4, facing: "north" },
    ),
    note: 'This time send the crew\'s call sign, "WREN-CREW", built from "WREN" and "-CREW".',
    commands,
    starter: "// Build the call sign, then send it.\n",
    goal: goal(remixSign),
    solution: solutionFor(remixSign),
    mistakes: mistakesFor(remixSign),
  },
};
