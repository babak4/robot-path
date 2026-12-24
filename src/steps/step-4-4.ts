import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_part() -> Part"),
  command("fn scan(item: &Part)"),
  command("fn repair(item: Part) -> Part", "the repair drone"),
  command("fn fit(item: Part)", "the cargo bay"),
];

const part = (id: number) => ({ type: "Part", id });

const workshop = (rows: string[], robot: MapSpec["robot"], parts: number[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { take_part: parts.map(part) },
  says: {
    take_part: "Ferro takes {result}.",
    scan: "Ferro scans {0}.",
    repair: "The drone repairs {0} and gives it back.",
    fit: "Ferro fits {0}.",
  },
});

// Every part is scanned, then repaired, then fitted.
const goal = (parts: { id: number; name: string }[]): Goal => ({
  kind: "all",
  goals: parts.map(({ id, name }) => ({
    kind: "tasks",
    inOrder: true,
    tasks: [
      { command: "scan", args: [part(id)], missing: `scan ${name}` },
      { command: "repair", args: [part(id)], missing: `have ${name} repaired after its scan` },
      { command: "fit", args: [part(id)], missing: `fit ${name} after its repair` },
    ],
  })),
});

const solution = `fn service(part: Part) -> Part {
  scan(&part);
  repair(part)
}
let part = take_part();
let part = service(part);
fit(part);`;

const twoParts = `fn service(part: Part) -> Part {
  scan(&part);
  repair(part)
}
let hinge = take_part();
let motor = take_part();
let hinge = service(hinge);
let motor = service(motor);
fit(hinge);
fit(motor);`;

export const step44: Step = {
  id: "4.4",
  subject: "Returning ownership",
  docsUrl: "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html#return-values-and-scope",
  briefing:
    "A drone will repair a part of the cargo bay door, and this one gives it back. A function " +
    "that takes a part owns it. To hand it back, it must return it, and the caller must keep " +
    "the result: let part = service(part);. Write service to scan the part and give back the " +
    "repaired one. Then fit it. You can use take_part(), scan(item), repair(item) and fit(item).",
  goalText: "Scan, repair and fit the part, using a function that gives the part back.",
  successText: "The part came back repaired, and it is in the cargo bay door.",
  pythonNote:
    "A Python function can change an object you still hold. In Rust, giving a part away " +
    "means it is gone, unless the function returns it and you keep the result.",
  mode: "typed",
  needs: ["fnResult"],
  hint:
    "In service, scan with & first. Then let repair(part) be the last line, with no semicolon, so " +
    "the repaired part is given back. The first line is fn service(part: Part) -> Part {",
  puzzle: {
    map: workshop(
      ["gggggggg", "grgssggg", "gggssgcg", "ggpppggg", "ggpppggg", "ggggggcg", "grgggggg"],
      { x: 3, y: 4, facing: "east" },
      [1],
    ),
    commands,
    starter: "// Write service here, then use it.\n",
    goal: goal([{ id: 1, name: "the part" }]),
    solution,
    mistakes: [
      { source: solution.replace("let part = service", "service"), code: "E0382", line: 7 },
      { source: solution.replace("repair(part)", "repair(part);"), code: "E0308", line: 1 },
      { source: solution.replace("service(part);", "service(&part);"), code: "E0308", line: 6 },
    ],
  },
  remix: {
    map: workshop(
      ["gggggggg", "gcgssggg", "gggssgrg", "gggpppgg", "gggpppgg", "gcgggggg", "ggggggrg"],
      { x: 4, y: 4, facing: "west" },
      [1, 2],
    ),
    note: "This time take_part gives a hinge, and then a motor. Send both through one function.",
    commands,
    starter: "// Write service here, then use it twice.\n",
    goal: goal([
      { id: 1, name: "the hinge" },
      { id: 2, name: "the motor" },
    ]),
    solution: twoParts,
    mistakes: [
      { source: twoParts.replace("let hinge = service", "service"), code: "E0382", line: 9 },
      { source: twoParts.replace("repair(part)", "repair(part);"), code: "E0308", line: 1 },
      { source: twoParts.replace("service(hinge)", "service(&hinge)"), code: "E0308", line: 7 },
    ],
  },
};
