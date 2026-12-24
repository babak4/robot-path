import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn crew_list() -> Vec<String>"),
  command("fn board(name: &str)"),
  command("fn read_fuel() -> u32"),
  command("fn add_fuel(litres: u32)"),
  command("fn find_part(name: &str) -> Option<Part>"),
  command("fn fit(part: Part)", "the engine"),
  command("fn use_spare()"),
  command("fn close_hatch()"),
  command("fn launch()"),
];

const CREW = ["Ada", "Bo", "Chidi"];

const launchPad = (
  rows: string[],
  robot: MapSpec["robot"],
  fuel: number,
  coil: boolean,
): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { crew_list: [{ list: CREW }] },
  answers: {
    find_part: coil ? { coil: { option: { type: "Part", id: 1 } } } : {},
  },
  launch: { crew: CREW, fuel, fullTank: 100 },
  says: {
    crew_list: "Ferro reads the list: {result}.",
    board: "On board: {0}.",
    read_fuel: "The tank has {result} litres.",
    add_fuel: "Ferro adds {0} litres.",
    find_part: "Ferro looks for the {0}: {result}.",
    fit: "Ferro fits the part in the engine.",
    use_spare: "Ferro fits a spare in the engine.",
    close_hatch: "The hatch closes.",
    launch: "The Wren lifts off.",
  },
});

const goal: Goal = {
  kind: "tasks",
  tasks: [{ command: "launch", missing: "launch the Wren" }],
};

const solutionFor = (litres: number) => `let crew = crew_list();
for name in &crew {
  board(name);
}
while read_fuel() < 100 {
  add_fuel(${litres});
}
match find_part("coil") {
  Some(coil) => fit(coil),
  None => use_spare(),
}
close_hatch();
launch();`;

const mistakesFor = (solution: string) => [
  { source: solution.replace("  None => use_spare(),\n", ""), code: "E0004", line: 8 },
  { source: solution.replace("read_fuel() < 100", "read_fuel()"), code: "E0308", line: 5 },
  {
    source: "let crew = crew_list();\nfor name in crew {\n  board(&name);\n}\nboard(&crew[0]);",
    code: "E0382",
    line: 5,
  },
];

export const step66: CodeStep = {
  id: "6.6",
  subject: "The launch program",
  docsUrl: "https://doc.rust-lang.org/book/ch05-00-structs.html",
  briefing:
    "Everything is ready, and the editor is empty. Write the launch program your own way. " +
    "Board everyone on the crew list. Fill the tank to exactly 100 litres. Fit the coil, or a " +
    "spare if it is missing. Close the hatch, then launch. You can use crew_list(), " +
    "board(name), read_fuel(), add_fuel(litres), find_part(name), fit(part), use_spare(), " +
    "close_hatch() and launch().",
  goalText:
    "Launch with everyone on board, exactly 100 litres of fuel, the coil or a spare fitted, and the hatch closed.",
  successText:
    "The Wren is in the sky, with everyone on board. You wrote that program from nothing.",
  pythonNote:
    "There is no one right answer. A loop over &crew keeps the list, a match covers a missing " +
    "part, and a struct can keep things together. Use what you like best.",
  mode: "typed",
  hint:
    "Take the jobs one at a time, in the order of the goal, and press Run after each. For the " +
    "fuel, add a little while read_fuel() is under 100. The first line is let crew = crew_list();",
  puzzle: {
    map: launchPad(
      ["gggggggg", "gcggggrg", "gggssggg", "gggssggg", "ggpppggg", "ggpppggg", "grggggcg"],
      { x: 3, y: 4, facing: "north" },
      40,
      true,
    ),
    commands,
    starter: "",
    goal,
    solution: solutionFor(10),
    mistakes: mistakesFor(solutionFor(10)),
  },
  remix: {
    map: launchPad(
      ["gggggggg", "grggggcg", "gggssggg", "gggssggg", "gggpppgg", "gggpppgg", "gcggggrg"],
      { x: 4, y: 4, facing: "north" },
      35,
      false,
    ),
    note:
      "This time the tank starts with 35 litres, and must still have exactly 100. " +
      "Look for the coil before you trust that it is there.",
    commands,
    starter: "",
    goal,
    solution: solutionFor(5),
    mistakes: mistakesFor(solutionFor(5)),
  },
};
