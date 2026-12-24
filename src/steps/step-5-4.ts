import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_lamp() -> Lamp"),
  command("fn read(lamp: &Lamp)"),
  command("fn charge(lamp: &mut Lamp)"),
  command("fn pack(lamp: Lamp)", "the pack"),
];

const cave = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { take_lamp: [{ type: "Lamp", id: 1 }] },
  says: {
    take_lamp: "Ferro takes the lamp.",
    read: "The reader reads by the lamp.",
    charge: "The charger charges the lamp.",
    pack: "Ferro packs the lamp.",
  },
});

const read = { command: "read", missing: "let the reader read" };
const charge = { command: "charge", missing: "charge the lamp" };
const goal = (tasks: (typeof read)[]): Goal => ({ kind: "tasks", tasks });

const starter = `let mut lamp = take_lamp();
let reader = &lamp;
let charger = &mut lamp;
charge(charger);
read(reader);`;

const chargerFirst = `let mut lamp = take_lamp();
let charger = &mut lamp;
let reader = &lamp;
read(reader);
charge(charger);`;

const twoChargers = `let mut lamp = take_lamp();
let charger = &mut lamp;
let other = &mut lamp;
charge(charger);
charge(other);`;

export const step54: CodeStep = {
  id: "5.4",
  subject: "When a borrow ends",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html#mutable-references",
  briefing:
    "Two of the crew need the lamp. One reads by it, and one recharges it. A borrow lasts " +
    "until its last use, so reorder the lines so that each helper has finished before the next " +
    "starts. You can use take_lamp(), read(lamp), charge(lamp) and pack(lamp).",
  goalText: "Let the reader read, and let the charger charge the lamp.",
  successText: "Both helpers finished, one after the other.",
  pythonNote:
    "Python lets any number of names change one object at once. Rust allows many readers " +
    "or one writer, never both, and a borrow ends after its last use.",
  mode: "typed",
  hint: "Move read(reader); up, so it comes before let charger = &mut lamp;",
  puzzle: {
    map: cave(
      ["rrrrcrrr", "rggggggr", "gcgggggg", "rgpppgcr", "rgpppggr", "ggggggcg", "rrrcrrrr"],
      { x: 3, y: 4, facing: "south" },
    ),
    commands,
    starter: `${starter}\n`,
    goal: goal([read, charge]),
    solution: `let mut lamp = take_lamp();
let reader = &lamp;
read(reader);
let charger = &mut lamp;
charge(charger);`,
    mistakes: [
      { source: starter, code: "E0502", line: 3 },
      { source: twoChargers, code: "E0499", line: 3 },
      {
        source: "let lamp = take_lamp();\nlet reader = &lamp;\npack(lamp);\nread(reader);",
        code: "E0505",
        line: 3,
      },
    ],
  },
  remix: {
    map: cave(
      ["rrrcrrrr", "rggggggr", "ggggggcg", "rcgpppgr", "rggpppgr", "gcgggggg", "rrrrcrrr"],
      { x: 4, y: 4, facing: "south" },
    ),
    note: "This time the charger has the lamp first, so the reader must wait.",
    commands,
    starter: `${chargerFirst}\n`,
    goal: {
      kind: "tasks",
      inOrder: true,
      tasks: [
        charge,
        {
          ...read,
          after: { command: "charge", times: 1 },
          missing: "let the reader read, but only after the charger",
        },
      ],
    },
    solution: `let mut lamp = take_lamp();
let charger = &mut lamp;
charge(charger);
let reader = &lamp;
read(reader);`,
    mistakes: [
      { source: chargerFirst, code: "E0502", line: 3 },
      { source: twoChargers, code: "E0499", line: 3 },
      {
        source:
          "let mut lamp = take_lamp();\nlet charger = &mut lamp;\npack(lamp);\ncharge(charger);",
        code: "E0505",
        line: 3,
      },
    ],
  },
};
