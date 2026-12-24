import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn crew_list() -> Vec<String>"),
  command("fn board(name: &str)"),
  command("fn close_hatch(aboard: usize)"),
];

const hatch = (rows: string[], robot: MapSpec["robot"], list: string[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { crew_list: [{ list }] },
  says: {
    crew_list: "Ferro reads the list: {result}.",
    board: "On board: {0}.",
    close_hatch: "The hatch closes, with {0} on board.",
  },
});

const goal = (names: string[]): Goal => ({
  kind: "tasks",
  inOrder: true,
  tasks: [
    ...names.map((name) => ({
      command: "board",
      args: [name],
      missing: `board ${name}, in the order of the list`,
    })),
    {
      command: "close_hatch",
      args: [names.length],
      missing: `close the hatch with ${names.length} on board`,
    },
  ],
});

const solutionFor = (last: string) => `let mut list = crew_list();
list.push(String::from("${last}"));
for name in &list {
  board(name);
}
close_hatch(list.len());`;

const mistakesFor = (last: string) => {
  const solution = solutionFor(last);
  return [
    {
      source: solution.replace("in &list", "in list").replace("board(name)", "board(&name)"),
      code: "E0382",
      line: 6,
    },
    { source: solution.replace("let mut list", "let list"), code: "E0596", line: 2 },
    { source: solution.replace(`String::from("${last}")`, "7"), code: "E0308", line: 2 },
    {
      source: "let list = crew_list();\nlet first = list[0];\nboard(&first);",
      code: "E0507",
      line: 2,
    },
  ];
};

export const step63: Step = {
  id: "6.3",
  subject: "Vec",
  docsUrl:
    "https://doc.rust-lang.org/book/ch08-01-vectors.html#iterating-over-the-values-in-a-vector",
  briefing:
    "Time to load the ship. crew_list gives a Vec<String>: a list that can grow, holding the " +
    "names Ada, Bo and Chidi. Ferro is not on it yet, so add Ferro with push. Go through the " +
    "names with for name in &list, which borrows the list, so you still have it for len(). " +
    "You can use crew_list(), board(name) and close_hatch(aboard).",
  goalText:
    "Board everything on the list in order, using a Vec, then close the hatch with the number on board.",
  successText: "Everything on the list is on board, and the hatch is closed.",
  pythonNote:
    "A Vec is Rust's version of a Python list, but every value has one type. push is append, " +
    "and list.len() is len(list). A for loop over list takes the Vec. Over &list, it only borrows it.",
  mode: "typed",
  needs: ["Vec"],
  hint:
    "The list must be able to change, and push wants a String, not text in quotes. Loop over " +
    "&list. The first line is let mut list = crew_list();",
  puzzle: {
    map: hatch(
      ["gggggggg", "grggggcg", "gggssggg", "gggssggg", "ggppgggg", "gggppggg", "gcggggrg"],
      { x: 3, y: 4, facing: "north" },
      ["Ada", "Bo", "Chidi"],
    ),
    commands,
    starter: "// Load the crew here.\n",
    goal: goal(["Ada", "Bo", "Chidi", "Ferro"]),
    solution: solutionFor("Ferro"),
    mistakes: mistakesFor("Ferro"),
  },
  remix: {
    map: hatch(
      ["gggggggg", "gcggggrg", "gggssggg", "gggssggg", "ggggppgg", "gggppggg", "grggggcg"],
      { x: 4, y: 4, facing: "north" },
      ["food", "tools", "rope", "maps"],
    ),
    note:
      "This time load the cargo. crew_list gives four crates by name: food, tools, rope and " +
      "maps. Add the lamp last, and close the hatch with 5.",
    commands,
    starter: "// Load the cargo here.\n",
    goal: goal(["food", "tools", "rope", "maps", "lamp"]),
    solution: solutionFor("lamp"),
    mistakes: mistakesFor("lamp"),
  },
};
