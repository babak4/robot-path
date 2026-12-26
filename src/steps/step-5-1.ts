import { command } from "../lang";
import { mapFromText, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_tool() -> Tool"),
  command("fn inspect(item: &Tool)"),
  command("fn pack(item: Tool)", "Ferro's pack"),
];

const tool = (id: number) => ({ type: "Tool", id });

const cave = (rows: string[], robot: MapSpec["robot"], tools: number[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { take_tool: tools.map(tool) },
  says: {
    take_tool: "Ferro takes {result}.",
    inspect: "A helper inspects {0}.",
    pack: "Ferro packs {0}.",
  },
});

const solution = `fn show(tool: &Tool) {
  inspect(tool);
}
let wrench = take_tool();
show(&wrench);
show(&wrench);
pack(wrench);`;

const twoTools = `fn show(tool: &Tool) {
  inspect(tool);
}
let wrench = take_tool();
let drill = take_tool();
show(&wrench);
show(&drill);
pack(wrench);
pack(drill);`;

const givenAway = `fn show(tool: Tool) {
  inspect(&tool);
}
let wrench = take_tool();
show(wrench);
pack(wrench);`;

export const step51: CodeStep = {
  id: "5.1",
  subject: "Borrowing with &",
  docsUrl: "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html",
  briefing:
    "The crew are in the crystal caves, and safe. Ada and Bo both want to inspect Ferro's " +
    "wrench, and Ferro needs it afterwards. A function that takes &Tool only borrows the " +
    "tool: it can look, and the owner keeps it. Write show with a &Tool parameter, call it " +
    "twice with &wrench, then pack the wrench. You can use take_tool(), inspect(item) and " +
    "pack(item).",
  goalText:
    "Let the helpers inspect each tool, using a function that borrows with &, then pack it.",
  successText: "The helpers have had a good look, and everything is back in Ferro's pack.",
  pythonNote:
    "A Python function always gets the object itself, and may change it. In Rust, & in the " +
    "function's first line and in the call says that it is only lent, to look at.",
  mode: "typed",
  needs: ["refParam"],
  hint:
    "The & goes in two places: on the type in show, and on wrench in each call. Inside show, " +
    "tool is already a reference. The first line is fn show(tool: &Tool) {",
  puzzle: {
    map: cave(
      ["rrcrrrcr", "rggggggr", "cgggggcg", "ggpppggr", "rgpppggg", "rgcggggc", "rrrgrrrr"],
      { x: 3, y: 4, facing: "south" },
      [1],
    ),
    commands,
    starter: "// Write show here, then use it.\n",
    goal: {
      kind: "tasks",
      inOrder: true,
      tasks: [
        { command: "inspect", missing: "show the tool to the first helper" },
        { command: "inspect", missing: "show the tool to the second helper" },
        { command: "pack", missing: "pack the tool after both have seen it" },
      ],
    },
    solution,
    mistakes: [
      { source: solution.replace("show(&wrench)", "show(wrench)"), code: "E0308", line: 5 },
      { source: givenAway, code: "E0382", line: 6 },
      { source: solution.replace("tool: &Tool", "tool: Tool"), code: "E0308", line: 5 },
    ],
  },
  remix: {
    map: cave(
      ["rcrrrrcr", "rggggggr", "ggcggggc", "rggpppgg", "gggpppgr", "cggggggr", "rrrrgrrr"],
      { x: 4, y: 4, facing: "south" },
      [1, 2],
    ),
    note: "This time take_tool gives a wrench, and then a drill. Show each one once, and pack both.",
    commands,
    starter: "// Write show here, then use it.\n",
    goal: {
      kind: "tasks",
      tasks: [
        { command: "inspect", args: [tool(1)], missing: "show the wrench" },
        { command: "inspect", args: [tool(2)], missing: "show the drill" },
        { command: "pack", args: [tool(1)], missing: "pack the wrench" },
        { command: "pack", args: [tool(2)], missing: "pack the drill" },
      ],
    },
    solution: twoTools,
    mistakes: [
      { source: twoTools.replace("show(&wrench)", "show(wrench)"), code: "E0308", line: 6 },
      {
        source: givenAway.replaceAll("wrench", "drill"),
        code: "E0382",
        line: 6,
      },
      { source: twoTools.replace("tool: &Tool", "tool: Tool"), code: "E0308", line: 6 },
    ],
  },
};
