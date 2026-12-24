import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn read_log(name: &str) -> String"),
  command("fn broadcast(message: &str)"),
];

const COAST = "Follow the coast east for two days, then turn for home.";
const RIDGE = "Fly over the ridge.";

const bridge = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  answers: { read_log: { coast: COAST, ridge: RIDGE } },
  says: {
    read_log: 'The {0} log says: "{result}"',
    broadcast: 'Ferro broadcasts: "{0}"',
  },
});

const goal = (message: string, which: string): Goal => ({
  kind: "tasks",
  tasks: [{ command: "broadcast", args: [message], missing: `broadcast the ${which} log` }],
});

// name is the function that chooses, and sign how it compares the two lengths.
const choose = (name: string, sign: string) =>
  `fn ${name}<'a>(first: &'a str, second: &'a str) -> &'a str {
  if first.len() ${sign} second.len() {
    first
  } else {
    second
  }
}`;

const solutionFor = (name: string, sign: string) => `${choose(name, sign)}
let coast = read_log("coast");
let ridge = read_log("ridge");
broadcast(${name}(&coast, &ridge));`;

const mistakesFor = (name: string, sign: string) => [
  {
    source: solutionFor(name, sign).replace(
      /.*/,
      `fn ${name}(first: &str, second: &str) -> &str {`,
    ),
    code: "E0106",
    line: 1,
  },
  {
    source: `${choose(name, sign)}
let coast = read_log("coast");
let best;
{
  let ridge = read_log("ridge");
  best = ${name}(&coast, &ridge);
}
broadcast(best);`,
    code: "E0597",
    line: 12,
  },
  {
    source: solutionFor(name, sign).replace(
      `broadcast(${name}(&coast, &ridge));`,
      `let best = ${name}(&coast, &ridge);\ndrop(ridge);\nbroadcast(best);`,
    ),
    code: "E0505",
    line: 11,
  },
];

export const step65: CodeStep = {
  id: "6.5",
  subject: "Lifetimes",
  docsUrl: "https://doc.rust-lang.org/book/ch10-03-lifetime-syntax.html#lifetime-annotation-syntax",
  briefing:
    'Chidi has two route logs, "coast" and "ridge", and trusts the longer one. A function that ' +
    "gives back one of two references must say how long the result is good for. " +
    "fn longer<'a>(first: &'a str, second: &'a str) -> &'a str says: as long as both logs " +
    "last. 'a is a name for that time. You can use read_log(name) and broadcast(message).",
  goalText: "Broadcast the right one of the two logs, using a function with a lifetime.",
  successText: "Chidi has the route home, and Rust made sure the log outlived its use.",
  pythonNote:
    "Python has nothing like this, because it keeps objects for as long as they are needed. " +
    "'a changes nothing when the program runs. It only tells the compiler what to check.",
  mode: "typed",
  needs: ["lifetime"],
  hint:
    "In the function, compare first.len() with second.len() and give back one of them, with no " +
    "semicolon. Read both logs into variables, and lend them. The second line is " +
    "if first.len() > second.len() {",
  puzzle: {
    map: bridge(
      ["gggggggg", "ggcggrgg", "gggssggg", "gggssggg", "ggppgggg", "ggpggggg", "grggggcg"],
      { x: 3, y: 4, facing: "north" },
    ),
    commands,
    starter: "// Write longer here, then use it.\n",
    goal: goal(COAST, "longer"),
    solution: solutionFor("longer", ">"),
    mistakes: mistakesFor("longer", ">"),
  },
  remix: {
    map: bridge(
      ["gggggggg", "ggrggcgg", "gggssggg", "gggssggg", "ggggppgg", "gggggpgg", "gcggggrg"],
      { x: 4, y: 4, facing: "north" },
    ),
    note: "This time there is little fuel to spare, so broadcast the shorter of the two logs.",
    commands,
    starter: "// Write shorter here, then use it.\n",
    goal: goal(RIDGE, "shorter"),
    solution: solutionFor("shorter", "<"),
    mistakes: mistakesFor("shorter", "<"),
  },
};
