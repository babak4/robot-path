import { command } from "../lang";
import { mapFromText, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn take_map() -> Map"),
  command("fn read(map: &Map)"),
  command("fn draw_route(map: &mut Map)"),
  command("fn pack(map: Map)", "Ferro's pack"),
];

const cave = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { take_map: [{ type: "Map", id: 1 }] },
  says: {
    take_map: "Ferro takes the map.",
    read: "A reader reads the map.",
    draw_route: "The route is drawn on the map.",
    pack: "Ferro packs the map.",
  },
});

const solution = `let mut map = take_map();
let first = &map;
let second = &map;
read(first);
read(second);
let editor = &mut map;
draw_route(editor);
read(&map);`;

const drawFirst = `let mut map = take_map();
let editor = &mut map;
draw_route(editor);
let first = &map;
let second = &map;
let third = &map;
read(first);
read(second);
read(third);`;

export const step53: CodeStep = {
  id: "5.3",
  subject: "Many readers or one writer",
  docsUrl:
    "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html#the-rules-of-references",
  briefing:
    "Ada and Bo are both reading the cave map, and Chidi wants to draw a route on it. Rust " +
    "allows many & borrows at once, or one &mut borrow, but never both together. So let the " +
    "two readers finish, let Chidi draw, then read the map once more. You can use take_map(), " +
    "read(map), draw_route(map) and pack(map).",
  goalText: "Let the readers read the map and have the route drawn, in the order asked for.",
  successText: "Nobody read the map while it was changing. The way out is on it now.",
  pythonNote:
    "In Python, one part of a program can change a list while another reads it, and the " +
    "surprise comes at run time. Rust stops that before the program starts.",
  mode: "typed",
  hint:
    "Look at where each borrow is last used. Both readers must be done before anything takes " +
    "&mut map. The first new line is let first = &map;",
  puzzle: {
    map: cave(
      ["rrrrrcrr", "rcgggggr", "rggggggg", "ggpppgcr", "rgpppggr", "cggggggc", "rrrrgrrr"],
      { x: 3, y: 4, facing: "south" },
    ),
    commands,
    starter: "let mut map = take_map();\n",
    goal: {
      kind: "tasks",
      inOrder: true,
      tasks: [
        { command: "read", missing: "let the first reader read the map" },
        { command: "read", missing: "let a second reader read the map" },
        { command: "draw_route", missing: "draw the route after two readers have read" },
        { command: "read", missing: "read the map once more after the route is drawn" },
      ],
    },
    solution,
    mistakes: [
      {
        source: "let mut map = take_map();\nlet first = &map;\ndraw_route(&mut map);\nread(first);",
        code: "E0502",
        line: 3,
      },
      {
        source:
          "let mut map = take_map();\nlet first = &mut map;\nlet second = &mut map;\n" +
          "draw_route(first);\ndraw_route(second);",
        code: "E0499",
        line: 3,
      },
      {
        source: solution.replace("read(first);", "pack(map);\nread(first);"),
        code: "E0505",
        line: 4,
      },
    ],
  },
  remix: {
    map: cave(
      ["rrcrrrrr", "rgggggcr", "gggggggr", "rcgpppgg", "rggpppgr", "cggggggc", "rrrgrrrr"],
      { x: 4, y: 4, facing: "south" },
    ),
    note: "This time the route is drawn first, and then three readers read the map.",
    commands,
    starter: "let mut map = take_map();\n",
    goal: {
      kind: "tasks",
      inOrder: true,
      tasks: [
        { command: "draw_route", missing: "draw the route first" },
        {
          command: "read",
          after: { command: "draw_route", times: 1 },
          missing: "let the first reader read, but only after the route is drawn",
        },
        { command: "read", missing: "let a second reader read the new map" },
        { command: "read", missing: "let a third reader read the new map" },
      ],
    },
    solution: drawFirst,
    mistakes: [
      {
        source:
          "let mut map = take_map();\nlet editor = &mut map;\nread(&map);\ndraw_route(editor);",
        code: "E0502",
        line: 3,
      },
      {
        source:
          "let mut map = take_map();\nlet editor = &mut map;\nlet helper = &mut map;\n" +
          "draw_route(editor);\ndraw_route(helper);",
        code: "E0499",
        line: 3,
      },
      {
        source: drawFirst.replace("read(first);", "pack(map);\nread(first);"),
        code: "E0505",
        line: 7,
      },
    ],
  },
};
