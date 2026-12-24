import { command } from "../lang";
import { mapFromText, type MapSpec } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_map() -> Map"),
  command("fn take_battery() -> Battery"),
  command("fn give_to_drone(item: Map)", "the drone"),
  command("fn keep(item: Map)", "Ferro's pack"),
  command("fn install(item: Battery)", "the cargo bay"),
  command("fn show_charge(level: u32)"),
];

const cloneable = ["Map"];

const trade = (rows: string[], robot: MapSpec["robot"], drone: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null, { drone: { x: drone.x, y: drone.y } }),
  inputs: {
    take_map: [{ type: "Map", id: 1 }],
    take_battery: [{ type: "Battery", id: 1 }],
  },
  says: {
    take_map: "Ferro takes the map.",
    take_battery: "Ferro takes the battery.",
    give_to_drone: "The drone takes {0}.",
    keep: "Ferro keeps {0}.",
    install: "Ferro installs the battery.",
    show_charge: "The panel shows a charge of {0}.",
  },
});

const rest = `let charge = 5;
let shown = charge;
show_charge(shown);
show_charge(charge);
let battery = take_battery();
install(battery);`;

const solution = `let map = take_map();
let copy = map.clone();
give_to_drone(copy);
keep(map);
${rest}`;

const twoDrones = `let map = take_map();
let first = map.clone();
let second = map.clone();
give_to_drone(first);
give_to_drone(second);
keep(map);
${rest}`;

const cloneBattery = (source: string) =>
  source.replace("install(battery);", "let spare = battery.clone();\ninstall(spare);");

const keepAndInstall = {
  kind: "tasks" as const,
  tasks: [
    { command: "keep", missing: "keep a map" },
    { command: "install", missing: "install the battery" },
  ],
};

export const step45: Step = {
  id: "4.5",
  subject: "Clone and Copy",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#variables-and-data-interacting-with-clone",
  briefing:
    "The drone wants Ferro's map, but Ferro needs it too. map.clone() makes a second map, with " +
    "its own owner. A battery cannot be cloned, so just install it. Numbers copy by " +
    "themselves: after let shown = charge; both still work. Try that with show_charge if you " +
    "like. You can use take_map(), take_battery(), give_to_drone(item), keep(item), " +
    "install(item) and show_charge(level).",
  goalText: "Give every drone a map and keep one for Ferro, using clone. Then install the battery.",
  successText: "Every map has its own owner, Ferro still has one, and the battery is in place.",
  pythonNote:
    "clone is like Python's copy.deepcopy: a second object, asked for by name. Simple values " +
    "such as u32 and bool are Copy, so using them never moves them.",
  mode: "typed",
  needs: ["clone"],
  hint:
    "Clone the map before you give one away, because after that it has gone. The second line " +
    "is let copy = map.clone();",
  puzzle: {
    map: trade(
      ["gggggggg", "ggrggcgg", "gggggggg", "gppppggg", "gggggggg", "gcggggrg", "gggggggg"],
      { x: 4, y: 3, facing: "east" },
      { x: 5, y: 3, facing: "west" },
    ),
    commands,
    cloneable,
    starter: "let map = take_map();\n",
    goal: {
      kind: "all",
      goals: [
        {
          kind: "tasks",
          tasks: [{ command: "give_to_drone", missing: "give the drone a map" }],
        },
        keepAndInstall,
      ],
    },
    solution,
    mistakes: [
      {
        source: "let map = take_map();\ngive_to_drone(map);\nkeep(map);",
        code: "E0382",
        line: 3,
      },
      { source: cloneBattery(solution), code: "E0599", line: 10 },
      { source: solution.replace("map.clone()", "map"), code: "E0382", line: 4 },
    ],
  },
  remix: {
    map: trade(
      ["gggggggg", "ggcggrgg", "gggggggg", "ggppppgg", "gggggggg", "grggggcg", "gggggggg"],
      { x: 3, y: 3, facing: "west" },
      { x: 2, y: 3, facing: "east" },
    ),
    note: "This time a second drone waits behind the first. Give each of them a map, and keep one.",
    commands,
    cloneable,
    starter: "let map = take_map();\n",
    goal: {
      kind: "all",
      goals: [
        {
          kind: "tasks",
          inOrder: true,
          tasks: [
            { command: "give_to_drone", missing: "give the first drone a map" },
            { command: "give_to_drone", missing: "give the second drone a map" },
          ],
        },
        keepAndInstall,
      ],
    },
    solution: twoDrones,
    mistakes: [
      {
        source:
          "let map = take_map();\nlet first = map.clone();\ngive_to_drone(first);\n" +
          "give_to_drone(map);\nkeep(map);",
        code: "E0382",
        line: 5,
      },
      { source: cloneBattery(twoDrones), code: "E0599", line: 12 },
      { source: twoDrones.replace("second = map.clone()", "second = map"), code: "E0382", line: 6 },
    ],
  },
};
