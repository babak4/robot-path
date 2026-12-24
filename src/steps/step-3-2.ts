import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn receive() -> String"),
  command("fn tune(frequency: u32)"),
  command("fn set_volume(level: u8)"),
];

const solution =
  "let signal = receive();\nlet signal = signal.trim();\n" +
  "let signal: u32 = signal.parse().unwrap();\ntune(signal);\nset_volume(signal as u8);";

const mistakes = [
  {
    source:
      "let signal = receive();\nlet signal = signal.trim();\n" +
      "let signal: u32 = signal.parse();\ntune(signal);\nset_volume(signal as u8);",
    code: "E0308",
    line: 3,
  },
  {
    source:
      "let signal = receive();\nlet signal = signal.trim();\n" +
      "let signal: u32 = signal.parse().unwrap();\ntune(signal);\nset_volume(signal);",
    code: "E0308",
    line: 5,
  },
  {
    source: "let signal = receive();\nlet signal = signal.trim();\ntune(signal);",
    code: "E0308",
    line: 3,
  },
];

// The radio gives text with spaces around the number.
const tower = (rows: string[], robot: MapSpec["robot"], heard: string): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { receive: [heard] },
  says: {
    receive: 'Ferro hears "{result}" on the radio.',
    tune: "Ferro tunes to {0}.",
    set_volume: "Ferro sets the volume to {0}.",
  },
});

const goal = (frequency: number): Goal => ({
  kind: "tasks",
  tasks: [
    { command: "tune", args: [frequency], missing: `tune to ${frequency}` },
    { command: "set_volume", args: [frequency], missing: `set the volume to ${frequency}` },
  ],
});

export const step32: CodeStep = {
  id: "3.2",
  subject: "Shadowing and conversion",
  docsUrl: "https://doc.rust-lang.org/book/ch03-01-variables-and-mutability.html#shadowing",
  briefing:
    'The radio hears a frequency, but as text with spaces: "  97 ". Ferro must tune to it, ' +
    "and set the volume to the same number. A new let can reuse a name, even with a new type. " +
    "trim takes off the spaces. parse turns text into a number, and unwrap takes the number " +
    "out. as u8 turns a u32 into a u8. You can use receive(), tune(frequency) and set_volume(level).",
  goalText: "Tune to the number the radio hears and set the volume to it, reusing one name.",
  successText: "The radio hums. Someone was using this frequency.",
  pythonNote:
    'Python\'s int(" 97 ") trims and converts at once. In Rust, trim and parse are two separate calls, ' +
    "and parse might fail, so unwrap stops the program if the text is not a number. " +
    "A let with an old name makes a new variable, so its type can change.",
  mode: "typed",
  needs: ["shadow"],
  hint:
    "Keep the name signal, and make it again on each line: the text, the trimmed text, then " +
    "the number. The second line is let signal = signal.trim();",
  puzzle: {
    map: tower(
      ["gggggggg", "grgggggg", "ggggggcg", "gggmrggg", "gggpgggg", "ggcggrgg", "gggggggg"],
      { x: 3, y: 4, facing: "north" },
      "  97 ",
    ),
    commands,
    starter: "let signal = receive();\n",
    goal: goal(97),
    solution,
    mistakes,
  },
  remix: {
    map: tower(
      ["gggggggg", "ggggggrg", "gcgggggg", "ggrmgggg", "gggpgggg", "grgggcgg", "gggggggg"],
      { x: 3, y: 4, facing: "north" },
      " 64  ",
    ),
    note: 'This time the radio hears " 64  ".',
    commands,
    starter: "let signal = receive();\n",
    goal: goal(64),
    solution,
    mistakes,
  },
};
