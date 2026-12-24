import type { CommandSignature, RustType } from "../lang";
import { mapFromText } from "../world";
import type { CodeStep } from "./types";

const unit: RustType = { kind: "unit" };
const crate: RustType = { kind: "named", name: "Crate" };

const commands: CommandSignature[] = [
  { name: "walk", params: [{ name: "tiles", type: { kind: "u32" } }], result: unit },
  { name: "turn_left", params: [], result: unit },
  { name: "turn_right", params: [], result: unit },
  { name: "pick_up", params: [], result: crate },
  {
    name: "scan",
    params: [{ name: "item", type: { kind: "ref", mutable: false, to: crate } }],
    result: unit,
  },
  {
    name: "give_to_drone",
    params: [{ name: "item", type: crate, givenTo: "the drone" }],
    result: unit,
  },
];

const crateItem = (id: number) => ({ type: "Crate", id });

const twoCrates = `let crate_a = pick_up();
let crate_b = pick_up();
scan(&crate_a);
scan(&crate_b);
walk(1);
turn_left();
walk(1);
give_to_drone(crate_a);
give_to_drone(crate_b);`;

export const step43: CodeStep = {
  id: "4.3",
  subject: "Moves into functions",
  docsUrl: "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#ownership-and-functions",
  briefing:
    "A cargo drone will trade, but it keeps whatever it is given. Pick up the crate, scan it, then walk to the drone and hand the crate over. Passing a value to a function moves it: the function owns it now. To let scan just look at the crate, write &crate_a. You can use walk(tiles), turn_left(), turn_right(), pick_up(), scan(item) and give_to_drone(item).",
  goalText: "Scan each crate, then give it to the drone.",
  successText: "The drone has the crate, and Ferro scanned it first.",
  pythonNote:
    "In Python, passing an object to a function shares it, and you can still use it after. " +
    "In Rust, passing crate_a moves it. After that, crate_a is gone, and the compiler stops you using it.",
  mode: "typed",
  hint:
    "Order matters. Once the drone has the crate, Ferro cannot scan it. So scan first, with " +
    "scan(&crate_a); then walk(3); and give it last with give_to_drone(crate_a);",
  puzzle: {
    map: mapFromText(
      ["gggggggg", "ggrggcgg", "gggggggg", "gppppggg", "gggggggg", "ggcggrgg", "gggggggg"],
      { x: 1, y: 3, facing: "east" },
      null,
      { crates: [{ x: 0, y: 3 }], drone: { x: 5, y: 3 } },
    ),
    commands,
    starter: "let crate_a = pick_up();\n",
    goal: {
      kind: "tasks",
      tasks: [
        { command: "scan", missing: "scan the crate" },
        { command: "give_to_drone", missing: "give the crate to the drone" },
      ],
    },
    solution: "let crate_a = pick_up();\nscan(&crate_a);\nwalk(3);\ngive_to_drone(crate_a);",
    mistakes: [
      {
        source: "let crate_a = pick_up();\ngive_to_drone(crate_a);\nscan(&crate_a);",
        code: "E0382",
        line: 3,
      },
      {
        source:
          "let crate_a = pick_up();\nscan(&crate_a);\nwalk(3);\ngive_to_drone(crate_a);\ngive_to_drone(crate_a);",
        code: "E0382",
        line: 5,
      },
      {
        source: "let crate_a = pick_up();\nscan(crate_a);\nwalk(3);\ngive_to_drone(crate_a);",
        code: "E0308",
        line: 2,
      },
      {
        source: "let crate_a = pick_up();\nscan(&crate_a);\nwalk(3);\ngive_to_drone(&crate_a);",
        code: "E0308",
        line: 4,
      },
    ],
  },
  remix: {
    map: mapFromText(
      ["gggggggg", "grggggcg", "gggggggg", "gggpggrg", "gpppgggg", "gggggggg", "gcggggrg"],
      { x: 2, y: 4, facing: "east" },
      null,
      {
        crates: [
          { x: 1, y: 4 },
          { x: 2, y: 3 },
        ],
        drone: { x: 3, y: 2 },
      },
    ),
    note:
      "This time there are two crates beside Ferro, and pick_up() takes one at a time. " +
      "The drone is round a corner. Scan both crates, and hand both over.",
    commands,
    starter: "let crate_a = pick_up();\nlet crate_b = pick_up();\n",
    goal: {
      kind: "tasks",
      tasks: [
        { command: "scan", args: [crateItem(1)], missing: "scan the first crate" },
        { command: "scan", args: [crateItem(2)], missing: "scan the second crate" },
        {
          command: "give_to_drone",
          args: [crateItem(1)],
          missing: "give the first crate to the drone",
        },
        {
          command: "give_to_drone",
          args: [crateItem(2)],
          missing: "give the second crate to the drone",
        },
      ],
    },
    solution: twoCrates,
    mistakes: [
      {
        source: twoCrates.replace("scan(&crate_b);", "give_to_drone(crate_b);\nscan(&crate_b);"),
        code: "E0382",
        line: 5,
      },
      {
        source: twoCrates.replace("give_to_drone(crate_b);", "give_to_drone(crate_a);"),
        code: "E0382",
        line: 9,
      },
      { source: twoCrates.replace("scan(&crate_a)", "scan(crate_a)"), code: "E0308", line: 3 },
      {
        source: twoCrates.replace("give_to_drone(crate_a)", "give_to_drone(&crate_a)"),
        code: "E0308",
        line: 8,
      },
    ],
  },
};
