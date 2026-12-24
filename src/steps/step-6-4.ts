import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec, type Task } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn find_part(name: &str) -> Option<Part>"),
  command("fn fit(part: Part)", "the engine"),
  command("fn use_spare()"),
];

// The coil is in the stores. No other part is.
const stores = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  answers: { find_part: { coil: { option: { type: "Part", id: 1 } } } },
  says: {
    find_part: "Ferro looks for the {0}: {result}.",
    fit: "Ferro fits the part in the engine.",
    use_spare: "Ferro fits a spare in the engine.",
  },
});

// The two finds come in order, and so do the fit and the spare, but each find need not come
// just before its part is used. The last pair stops a spare used without looking.
const goal = (looks: Task[], parts: Task[], lookedForValve: Task[]): Goal => ({
  kind: "all",
  goals: [looks, parts, lookedForValve].map((tasks) => ({
    kind: "tasks",
    inOrder: true,
    tasks,
  })),
});

const look = (part: string, missing: string): Task => ({
  command: "find_part",
  args: [part],
  missing,
});
const fitCoil: Task = { command: "fit", missing: "fit the coil" };
const useSpare: Task = { command: "use_spare", missing: "use the spare for the missing valve" };
const spareAfterLook = [
  look("valve", "look for the valve"),
  { command: "use_spare", missing: "use the spare after looking for the valve" },
];

const matchFor = (name: string) => `match find_part("${name}") {
  Some(${name}) => fit(${name}),
  None => use_spare(),
}`;

const coilFirst = `${matchFor("coil")}\n${matchFor("valve")}`;
const valveFirst = `${matchFor("valve")}\n${matchFor("coil")}`;

const mistakesFor = (source: string, name: string) => [
  { source: source.replace("  None => use_spare(),\n", ""), code: "E0004", line: 1 },
  { source: `let ${name} = find_part("${name}");\nfit(${name});`, code: "E0308", line: 2 },
  { source: source.replace(`fit(${name})`, "fit()"), code: "E0061", line: 2 },
];

export const step64: CodeStep = {
  id: "6.4",
  subject: "Option and match",
  docsUrl: "https://doc.rust-lang.org/book/ch06-02-match.html#the-optiont-match-pattern",
  briefing:
    "The engine needs a coil and then a valve, and nobody knows what is left in the stores. " +
    "find_part gives an Option: Some(part) if the part is there, and None if it is missing. " +
    "A match must cover both, and Some(coil) => gives you the part inside. Fit each part " +
    "that is there, and use a spare for one that is not. You can use find_part(name), " +
    "fit(part) and use_spare().",
  goalText: "Look for both parts in order, and fit each part or a spare, using match.",
  successText: "The coil is fitted, and a spare does the valve's job. Nothing was left to luck.",
  pythonNote:
    "Python gives None too, but lets you forget to check for it. In Rust, an Option<Part> " +
    "is not a Part, so you cannot use what is inside until you have dealt with None.",
  mode: "typed",
  needs: ["match"],
  hint:
    "Match on what find_part gives. One arm is for Some, with a name for the part inside, " +
    'and one is for None. The first line is match find_part("coil") {',
  puzzle: {
    map: stores(
      ["gggggggg", "ggrggggg", "gggssggg", "gggssggg", "gcgppggg", "ggggpgcg", "ggggggrg"],
      { x: 3, y: 4, facing: "north" },
    ),
    commands,
    starter: "// Find each part, or use a spare.\n",
    goal: goal(
      [look("coil", "look for the coil"), look("valve", "look for the valve after the coil")],
      [fitCoil, useSpare],
      spareAfterLook,
    ),
    solution: coilFirst,
    mistakes: mistakesFor(coilFirst, "coil"),
  },
  remix: {
    map: stores(
      ["gggggggg", "gggggrgg", "gggssggg", "gggssggg", "gggppgcg", "gcgpgggg", "grgggggg"],
      { x: 4, y: 4, facing: "north" },
    ),
    note: "This time look for the valve first, and then the coil.",
    commands,
    starter: "// Find each part, or use a spare.\n",
    goal: goal(
      [look("valve", "look for the valve"), look("coil", "look for the coil after the valve")],
      [useSpare, fitCoil],
      spareAfterLook,
    ),
    solution: valveFirst,
    mistakes: mistakesFor(valveFirst, "valve"),
  },
};
