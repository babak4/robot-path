import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_lamp() -> Lamp"),
  command("fn charge(lamp: &mut Lamp)"),
  command("fn read_by(lamp: &Lamp)"),
];

const cave = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { take_lamp: [{ type: "Lamp", id: 1 }] },
  says: {
    take_lamp: "Ferro takes the lamp.",
    charge: "The lamp is charged once more.",
    read_by: "Chidi reads by the lamp.",
  },
});

const goal = (times: number): Goal => ({
  kind: "all",
  goals: [
    {
      kind: "tasks",
      tasks: [{ command: "charge", times, missing: `charge the lamp exactly ${times} times` }],
    },
    {
      kind: "tasks",
      inOrder: true,
      tasks: [
        ...Array.from({ length: times }, () => ({
          command: "charge",
          missing: `charge the lamp ${times} times before anyone reads by it`,
        })),
        { command: "read_by", missing: "read by the lamp once it is charged" },
      ],
    },
  ],
});

const solution = `fn recharge(lamp: &mut Lamp, times: &mut u32) {
  charge(lamp);
  *times += 1;
}
let mut lamp = take_lamp();
let mut times = 0;
while times < 3 {
  recharge(&mut lamp, &mut times);
}
read_by(&lamp);`;

const twoHelpers = `fn recharge(lamp: &mut Lamp, times: &mut u32) {
  charge(lamp);
  *times += 1;
}
fn top_up(lamp: &mut Lamp) {
  charge(lamp);
  charge(lamp);
}
let mut lamp = take_lamp();
let mut times = 0;
while times < 3 {
  recharge(&mut lamp, &mut times);
}
top_up(&mut lamp);
read_by(&lamp);`;

// notMut is where rustc marks a missing mut: at the one &mut, or at the let if there are two.
const mistakesFor = (source: string, notMut: number, call: number) => [
  { source: source.replace("let mut lamp", "let lamp"), code: "E0596", line: notMut },
  { source: source.replace("recharge(&mut lamp", "recharge(&lamp"), code: "E0308", line: call },
  { source: source.replace("lamp: &mut Lamp", "lamp: &Lamp"), code: "E0308", line: 2 },
];

export const step52: Step = {
  id: "5.2",
  subject: "Borrowing with &mut",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html#mutable-references",
  briefing:
    "Chidi's lamp is flat. It needs 3 charges before anyone can read by it. To change " +
    "something that is lent, a function takes &mut, and the call says &mut too. To change a " +
    "number through a reference, write a * before its name: *times += 1;. Write recharge to " +
    "charge the lamp and count it. You can use take_lamp(), charge(lamp) and read_by(lamp).",
  goalText: "Charge the lamp exactly 3 times, lending it with &mut, then read by it.",
  successText: "The lamp is bright, and Ferro still owns it. The count changed too.",
  pythonNote:
    "A Python function cannot change a number its caller holds. With &mut a Rust function " +
    "can, and the call shows it. The variable itself must be made with let mut.",
  mode: "typed",
  needs: ["mutRef"],
  hint:
    "Start a count at 0 outside, and call recharge while it is under 3. Lend both the lamp " +
    "and the count with &mut. The first line is fn recharge(lamp: &mut Lamp, times: &mut u32) {",
  puzzle: {
    map: cave(
      ["rrrcrrrr", "rggggcgr", "gggggggg", "cgpppggr", "rgpppggc", "rgggggcr", "rrgrrrrr"],
      { x: 3, y: 4, facing: "south" },
    ),
    commands,
    starter: "// Write recharge here, then use it.\n",
    goal: goal(3),
    solution,
    mistakes: mistakesFor(solution, 8, 8),
  },
  remix: {
    map: cave(
      ["rrrrcrrr", "rgcggggr", "gggggggg", "rggpppgc", "cggpppgr", "rcgggggr", "rrrrrgrr"],
      { x: 4, y: 4, facing: "south" },
    ),
    note:
      "This time the lamp needs 5 charges. Let recharge do 3 of them, and write a second " +
      "helper that charges it twice more.",
    commands,
    starter: "// Write both helpers here, then use them.\n",
    goal: goal(5),
    solution: twoHelpers,
    mistakes: mistakesFor(twoHelpers, 9, 12),
  },
};
