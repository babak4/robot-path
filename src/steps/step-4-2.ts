import { command } from "../lang";
import { mapFromText, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_crate(bay: u32) -> Crate"),
  command("fn scan(item: &Crate)"),
  command("fn store(item: Crate)", "the store"),
];

const crate = (id: number) => ({ type: "Crate", id });

const cargoBay = (rows: string[], robot: MapSpec["robot"], crates: number[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  answers: { take_crate: Object.fromEntries(crates.map((id) => [id, crate(id)])) },
  says: {
    take_crate: "Ferro takes {result} from bay {0}.",
    scan: "Ferro scans {0}.",
    store: "Ferro stores {0}.",
  },
});

const solution = `let bay_a = take_crate(1);
scan(&bay_a);
let bay_b = bay_a;
store(bay_b);`;

// The third variable holds one crate while the other moves.
const swap = `let mut bay_a = take_crate(1);
let mut bay_b = take_crate(2);
scan(&bay_a);
scan(&bay_b);
let spare = bay_a;
bay_a = bay_b;
bay_b = spare;
store(bay_a);
store(bay_b);`;

export const step42: CodeStep = {
  id: "4.2",
  subject: "Moves between variables",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#variables-and-data-interacting-with-move",
  briefing:
    "The drones will only collect from bay B, and the crate is in bay A. " +
    "let bay_b = bay_a; moves the crate: bay_b owns it now, and bay_a can no longer be used. " +
    "The crate itself stays the same. Scan it while bay_a owns it, move it to bay_b, then " +
    "store it from there. You can use take_crate(bay), scan(item) and store(item).",
  goalText: "Scan each crate, move it to another variable, then store it from there.",
  successText: "The owners changed, but each crate only ever had one owner at a time.",
  pythonNote:
    "In Python, bay_b = bay_a gives one object two names, and both work. In Rust it moves " +
    "the value, so only the new name works.",
  mode: "typed",
  hint:
    "Do everything that needs bay_a before the move, and use only bay_b after it. " +
    "Lend the crate to scan with &. The first new line is scan(&bay_a);",
  puzzle: {
    map: cargoBay(
      ["gggggggg", "ggrggggg", "ggggggcg", "gppppppg", "gggggggg", "gcggrggg", "gggggggg"],
      { x: 3, y: 3, facing: "east" },
      [1],
    ),
    commands,
    starter: "let bay_a = take_crate(1);\n",
    goal: {
      kind: "tasks",
      tasks: [
        { command: "scan", owner: "first", missing: "scan the crate before it moves" },
        {
          command: "store",
          owner: "another",
          missing: "move the crate to a second variable, and store it from there",
        },
      ],
    },
    solution,
    mistakes: [
      { source: solution.replace("store(bay_b)", "store(bay_a)"), code: "E0382", line: 4 },
      { source: solution.replace("store(bay_b)", "scan(&bay_a)"), code: "E0382", line: 4 },
      { source: solution.replace("= bay_a", "= &bay_a"), code: "E0308", line: 4 },
    ],
  },
  remix: {
    map: cargoBay(
      ["gggggggg", "gggggrgg", "gcgggggg", "gppppppg", "gggggggg", "gggrggcg", "gggggggg"],
      { x: 4, y: 3, facing: "west" },
      [1, 2],
    ),
    note:
      "This time there are two crates, and they must swap bays. Scan both, swap them through a " +
      "third variable, then store crate 2 from bay_a and crate 1 from bay_b.",
    commands,
    starter: "let mut bay_a = take_crate(1);\nlet mut bay_b = take_crate(2);\n",
    goal: {
      kind: "tasks",
      tasks: [
        ...[1, 2].map((id) => ({
          command: "scan",
          args: [crate(id)],
          owner: "first" as const,
          missing: `scan crate ${id} before it moves`,
        })),
        // Each is stored from the variable that held the other one at the start.
        {
          command: "store",
          args: [crate(2)],
          owner: crate(1),
          missing: "store crate 2 from the variable that crate 1 was in",
        },
        {
          command: "store",
          args: [crate(1)],
          owner: crate(2),
          missing: "store crate 1 from the variable that crate 2 was in",
        },
      ],
    },
    solution: swap,
    mistakes: [
      { source: swap.replace("bay_b = spare", "bay_b = bay_a"), code: "E0382", line: 8 },
      { source: swap.replace("store(bay_a)", "scan(&spare)"), code: "E0382", line: 8 },
      { source: swap.replace("= bay_a;", "= &bay_a;"), code: "E0308", line: 7 },
    ],
  },
};
