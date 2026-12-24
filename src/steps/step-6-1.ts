import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec, type Task } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn set_fuel(level: u32)"),
  command("fn set_doors(closed: bool)"),
];

const bridge = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  says: {
    set_fuel: "The Wren's panel shows fuel: {0}.",
    set_doors: "The Wren's panel shows doors closed: {0}.",
    set_engines: "The Wren's panel shows engines: {0}.",
  },
});

const tasks: Task[] = [
  { command: "set_fuel", args: [90], missing: "set the fuel to 90" },
  { command: "set_doors", args: [true], missing: "set the doors to closed" },
];
const goal = (more: Task[]): Goal => ({ kind: "tasks", tasks: [...tasks, ...more] });

const solution = `struct Ship {
  fuel: u32,
  doors_closed: bool,
}
let ship = Ship { fuel: 90, doors_closed: true };
set_fuel(ship.fuel);
set_doors(ship.doors_closed);`;

const withEngines = `struct Ship {
  fuel: u32,
  doors_closed: bool,
  engines: u32,
}
let ship = Ship { fuel: 90, doors_closed: true, engines: 2 };
set_fuel(ship.fuel);
set_doors(ship.doors_closed);
set_engines(ship.engines);`;

export const step61: Step = {
  id: "6.1",
  subject: "Structs",
  docsUrl: "https://doc.rust-lang.org/book/ch05-01-defining-structs.html",
  briefing:
    "The crystal is back with the caretaker, and the sky is open. The Wren's computer has " +
    "forgotten what a ship is, so describe it. A struct puts named values together. Each " +
    "field has a name and a type, with commas between. Ship { fuel: 90, ... } makes one, " +
    "and ship.fuel reads a field. The fuel is 90 and the doors are closed. " +
    "You can use set_fuel(level) and set_doors(closed).",
  goalText: "Set the fuel to 90 and the doors to closed (true), from the fields of a struct.",
  successText: "The Wren knows itself again: 90 litres of fuel, and its doors closed.",
  pythonNote:
    "A struct is like a Python dataclass. Every field must be given a value when you make " +
    "one, by name, and no field can be added later.",
  mode: "typed",
  needs: ["struct"],
  hint:
    "Write the struct first, with a field for the fuel (u32) and one for the doors (bool). " +
    "Then make one ship, and give its fields to the commands. The first line is struct Ship {",
  puzzle: {
    map: bridge(
      ["gggggggg", "ggggrggg", "gcgssggg", "gggssggg", "gggpgggg", "ggppggcg", "ggggggrg"],
      { x: 3, y: 4, facing: "north" },
    ),
    commands,
    starter: "// Describe the ship here.\n",
    goal: goal([]),
    solution,
    mistakes: [
      { source: solution.replace(", doors_closed: true }", " }"), code: "E0063", line: 5 },
      { source: solution.replace("true }", "true, engines: 2 }"), code: "E0560", line: 5 },
      { source: solution.replace("ship.fuel", "ship.fule"), code: "E0609", line: 6 },
    ],
  },
  remix: {
    map: bridge(
      ["gggggggg", "gggrgggg", "gggssgcg", "gggssggg", "ggggpggg", "gcggppgg", "grgggggg"],
      { x: 4, y: 4, facing: "north" },
    ),
    note:
      "This time the ship also has 2 engines. Give the struct a third field, engines, and use " +
      "it with set_engines(count).",
    commands: [...commands, command("fn set_engines(count: u32)")],
    starter: "// Describe the ship here.\n",
    goal: goal([{ command: "set_engines", args: [2], missing: "set the engines to 2" }]),
    solution: withEngines,
    mistakes: [
      { source: withEngines.replace(", engines: 2 }", " }"), code: "E0063", line: 6 },
      {
        source: withEngines.replace("engines: 2 }", "engines: 2, crew: 3 }"),
        code: "E0560",
        line: 6,
      },
      { source: withEngines.replace("ship.fuel", "ship.fule"), code: "E0609", line: 7 },
    ],
  },
};
