// Steps that are not in the game yet. They are checked by the unit tests and
// npm run verify:rust like any step, so a draft cannot drift from real Rust.
import type { CommandSignature, RustType } from "../lang";
import { mapFromText } from "../world";
import type { Step } from "./types";

const unit: RustType = { kind: "unit" };
const lamp: RustType = { kind: "named", name: "Lamp" };

const lampCommands: CommandSignature[] = [
  { name: "take_lamp", params: [], result: lamp },
  {
    name: "read",
    params: [{ name: "lamp", type: { kind: "ref", mutable: false, to: lamp } }],
    result: unit,
  },
  {
    name: "charge",
    params: [{ name: "lamp", type: { kind: "ref", mutable: true, to: lamp } }],
    result: unit,
  },
  { name: "pack", params: [{ name: "lamp", type: lamp, givenTo: "the pack" }], result: unit },
];

// A test version of 5.4, written in M2 to prove the borrow checker. M6 finishes it.
export const step54Draft: Step = {
  id: "5.4",
  subject: "When a borrow ends",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html#mutable-references",
  briefing:
    "Two of the crew need the lamp. One reads by it, and one recharges it. A borrow lasts " +
    "until its last use, so reorder the lines so that each helper has finished before the next starts.",
  goalText: "Let the reader read, and let the charger charge the lamp.",
  successText: "Both helpers finished, one after the other.",
  pythonNote:
    "Python lets any number of names change one object at once. Rust allows many readers " +
    "or one writer, never both, and a borrow ends after its last use.",
  mode: "typed",
  hint: "Move read(reader); up, so it comes before let charger = &mut lamp;",
  puzzle: {
    map: mapFromText(
      ["gggggggg", "gggggggg", "gggggggg", "gggggggg", "gggggggg", "gggggggg", "gggggggg"],
      { x: 3, y: 3, facing: "south" },
      null,
    ),
    commands: lampCommands,
    starter:
      "let mut lamp = take_lamp();\nlet reader = &lamp;\nlet charger = &mut lamp;\ncharge(charger);\nread(reader);\n",
    goal: {
      kind: "tasks",
      tasks: [
        { command: "read", missing: "let the reader read" },
        { command: "charge", missing: "charge the lamp" },
      ],
    },
    solution:
      "let mut lamp = take_lamp();\nlet reader = &lamp;\nread(reader);\nlet charger = &mut lamp;\ncharge(charger);",
    mistakes: [
      {
        source:
          "let mut lamp = take_lamp();\nlet reader = &lamp;\nlet charger = &mut lamp;\ncharge(charger);\nread(reader);",
        code: "E0502",
        line: 3,
      },
      {
        source:
          "let mut lamp = take_lamp();\nlet charger = &mut lamp;\nlet other = &mut lamp;\ncharge(charger);\ncharge(other);",
        code: "E0499",
        line: 3,
      },
      {
        source: "let lamp = take_lamp();\nlet reader = &lamp;\npack(lamp);\nread(reader);",
        code: "E0505",
        line: 3,
      },
    ],
  },
  remix: null,
};

export const drafts: Step[] = [step54Draft];
