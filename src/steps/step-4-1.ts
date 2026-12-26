import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_crate(bay: u32) -> Crate"),
  command("fn label(item: &Crate, holder: &str)"),
  command("fn store(item: Crate)", "the store"),
];

// What is in bays 1, 2 and so on. The solution names each variable after it.
const solutionFor = (names: string[]) =>
  [
    ...names.map((name, index) => `let ${name} = take_crate(${index + 1});`),
    ...names.map((name) => `label(&${name}, "${name}");`),
    ...names.map((name) => `store(${name});`),
  ].join("\n");

const cargoBay = (rows: string[], robot: MapSpec["robot"], names: string[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  answers: {
    take_crate: Object.fromEntries(
      names.map((_, index) => [index + 1, { type: "Crate", id: index + 1 }]),
    ),
  },
  says: {
    take_crate: "Ferro takes {result} from bay {0}.",
    label: 'Ferro labels {0}: "{1}".',
    store: "Ferro stores {0}.",
  },
});

const goal = (names: string[]): Goal => ({
  kind: "tasks",
  tasks: names.flatMap((name, index) => {
    const item = { type: "Crate", id: index + 1 };
    return [
      { command: "label", args: [item, null], missing: `label the ${name} crate` },
      { command: "store", args: [item], missing: `store the ${name} crate` },
    ];
  }),
});

const puzzleNames = ["food", "tools"];
const remixNames = ["food", "tools", "rope"];

export const step41: CodeStep = {
  id: "4.1",
  subject: "One owner per value",
  docsUrl: "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#ownership-rules",
  briefing:
    "The drones have mixed up the Wren's cargo. Bay 1 holds food and bay 2 holds tools. " +
    "In Rust, every value has one owner: the variable that holds it. Label each crate with " +
    "the name of its owner, then store it. A label only looks at a crate, so lend it with &. " +
    "The store keeps a crate, so give it without &. You can use take_crate(bay), " +
    "label(item, holder) and store(item).",
  goalText: "Label each crate with the name of the variable that owns it, then store it.",
  successText: "Every crate is labelled and stored. Each one had a single owner all the way.",
  pythonNote:
    "In Python, two names can share one object. In Rust, a value has one owner at a time. " +
    "Once store(food) has the crate, food can no longer be used.",
  mode: "typed",
  hint:
    "Take both crates first, each into its own variable. Label while you still own them, and " +
    "store last. The first line is let food = take_crate(1);",
  puzzle: {
    map: cargoBay(
      ["gggggggg", "grggggcg", "gggggggg", "ggpppggg", "ggpppggg", "gcggggrg", "gggggggg"],
      { x: 3, y: 4, facing: "south" },
      puzzleNames,
    ),
    commands,
    starter: "let food = take_crate(1);\n",
    goal: goal(puzzleNames),
    solution: solutionFor(puzzleNames),
    mistakes: [
      {
        source: solutionFor(puzzleNames).replace("label(&food,", "label(food,"),
        code: "E0308",
        line: 3,
      },
      {
        source: solutionFor(puzzleNames).replace("store(tools);", "store(food);"),
        code: "E0382",
        line: 6,
      },
      {
        source: 'let food = take_crate(1);\nstore(food);\nlabel(&food, "food");',
        code: "E0382",
        line: 3,
      },
    ],
  },
  remix: {
    map: cargoBay(
      ["gggggggg", "gcggggrg", "gggggggg", "gggpppgg", "gggpppgg", "grggggcg", "gggggggg"],
      { x: 4, y: 4, facing: "south" },
      remixNames,
    ),
    note: "This time there are three crates. Bay 3 holds rope.",
    commands,
    starter: "let food = take_crate(1);\n",
    goal: goal(remixNames),
    solution: solutionFor(remixNames),
    mistakes: [
      {
        source: solutionFor(remixNames).replace("label(&food,", "label(food,"),
        code: "E0308",
        line: 4,
      },
      {
        source: solutionFor(remixNames).replace("store(rope);", "store(food);"),
        code: "E0382",
        line: 9,
      },
      {
        source: 'let rope = take_crate(3);\nstore(rope);\nlabel(&rope, "rope");',
        code: "E0382",
        line: 3,
      },
    ],
  },
};
