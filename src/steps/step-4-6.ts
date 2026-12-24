import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_crate(bay: u32) -> Crate"),
  command("fn scan(item: &Crate)"),
  command("fn close_bay()"),
];

const crate = (id: number) => ({ type: "Crate", id });

const cargoBay = (rows: string[], robot: MapSpec["robot"], crates: number[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  answers: { take_crate: Object.fromEntries(crates.map((id) => [id, crate(id)])) },
  says: {
    take_crate: "Ferro takes {result} from bay {0}.",
    scan: "Ferro scans {0}.",
    close_bay: "The cargo bay closes.",
  },
});

// names: the crates of bays 1, 2 and so on. The last one is on top, so it goes first.
const goal = (names: string[]): Goal => ({
  kind: "all",
  goals: [
    {
      kind: "tasks",
      tasks: names.map((name, index) => ({
        command: "scan",
        args: [crate(index + 1)],
        missing: `scan the ${name} crate`,
      })),
    },
    {
      kind: "tasks",
      inOrder: true,
      tasks: [
        ...names
          .map((name, index) => ({
            command: "drop",
            args: [crate(index + 1)],
            missing: `drop the crates in the order ${[...names].reverse().join(", ")}: the ${name} crate is next`,
          }))
          .reverse(),
        { command: "close_bay", missing: "close the bay last" },
      ],
    },
    {
      kind: "tasks",
      tasks: [
        {
          command: "drop",
          atEnd: true,
          missing: "let the } of a block drop a crate, not only drop",
        },
      ],
    },
  ],
});

const solution = `let base = take_crate(1);
{
  let middle = take_crate(2);
  let top = take_crate(3);
  scan(&middle);
  scan(&top);
}
scan(&base);
drop(base);
close_bay();`;

const fourCrates = `let base = take_crate(1);
let lower = take_crate(2);
{
  let upper = take_crate(3);
  let top = take_crate(4);
  scan(&upper);
  scan(&top);
}
scan(&lower);
scan(&base);
drop(lower);
drop(base);
close_bay();`;

export const step46: CodeStep = {
  id: "4.6",
  subject: "Scope and drop",
  docsUrl: "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#variable-scope",
  briefing:
    "The bay must be empty before it closes. Three crates are stacked in it: 1 is the base, 2 " +
    "the middle and 3 the top. A value is dropped when its owner's block { } ends, and the " +
    "last one made goes first. drop(base) drops a value sooner. Scan all three, and clear " +
    "them from the top down. You can use take_crate(bay), scan(item) and close_bay().",
  goalText:
    "Scan every crate, drop them from the top down, some at the } of a block, then close the bay.",
  successText: "The bay is empty and closed. The cargo bay of the Wren works again.",
  pythonNote:
    "Python frees an object some time after its last name goes. Rust drops it at a known " +
    "place: the } that ends its owner's block, or drop(x). An if in Python has no scope of " +
    "its own, but every { } in Rust has.",
  mode: "typed",
  hint:
    "Make the base outside the inner block. Take the middle, then the top inside it, so its } " +
    "drops the top first. The first line is let base = take_crate(1);",
  puzzle: {
    map: cargoBay(
      ["gggggggg", "grgssggg", "gggssgcg", "ggpppggg", "ggpppggg", "gcggggrg", "gggggggg"],
      { x: 3, y: 4, facing: "south" },
      [1, 2, 3],
    ),
    commands,
    starter: "let base = take_crate(1);\n",
    goal: goal(["base", "middle", "top"]),
    solution,
    mistakes: [
      { source: solution.replace("scan(&base)", "scan(&top)"), code: "E0425", line: 8 },
      {
        source: solution.replace("scan(&base);\ndrop(base);", "drop(base);\nscan(&base);"),
        code: "E0382",
        line: 9,
      },
      {
        source: solution.replace("close_bay();", "drop(base);\nclose_bay();"),
        code: "E0382",
        line: 10,
      },
    ],
  },
  remix: {
    map: cargoBay(
      ["gggggggg", "gcgssggg", "gggssgrg", "gggpppgg", "gggpppgg", "grggggcg", "gggggggg"],
      { x: 4, y: 4, facing: "south" },
      [1, 2, 3, 4],
    ),
    note:
      "This time there are four crates: 1 is the base, 2 the lower, 3 the upper and 4 the top. " +
      "Drop them in the order top, upper, lower, base.",
    commands,
    starter: "let base = take_crate(1);\n",
    goal: goal(["base", "lower", "upper", "top"]),
    solution: fourCrates,
    mistakes: [
      { source: fourCrates.replace("scan(&lower)", "scan(&top)"), code: "E0425", line: 9 },
      {
        source: fourCrates.replace("scan(&base);\ndrop(lower);", "drop(lower);\nscan(&lower);"),
        code: "E0382",
        line: 11,
      },
      {
        source: fourCrates.replace("close_bay();", "drop(base);\nclose_bay();"),
        code: "E0382",
        line: 13,
      },
    ],
  },
};
