import type { CommandSignature, RustType } from "../lang";
import { mapFromText } from "../world";
import type { Step } from "./types";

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

export const step43: Step = {
  id: "4.3",
  subject: "Moves into functions",
  docsUrl: "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#ownership-and-functions",
  briefing:
    "A cargo drone will trade, but it keeps whatever it is given. Pick up the crate, scan it, " +
    "then walk to the drone and hand the crate over. Passing a value to a function moves it: " +
    "the function owns it now. To let scan just look at the crate, write &crate_a.",
  goalText: "Scan the crate, then give it to the drone.",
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
  remix: null, // M6 adds the remix.
};
