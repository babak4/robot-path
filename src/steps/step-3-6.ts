import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { CodeStep, Puzzle } from "./types";

const commands: Puzzle["commands"] = [
  command("fn read_order() -> [u32; 3]"),
  command("fn play(recording: &str)"),
];

// The three pieces of the recording, by their number.
type Pieces = [string, string, string];

const program = (pieces: Pieces, made: string, rest: boolean, played: string) =>
  `let order = read_order();\nlet ${made} = String::from("");\n` +
  `for i in 0..order.len() {\n  let words = match order[i] {\n` +
  pieces.map((piece, index) => `    ${index + 1} => "${piece}",\n`).join("") +
  (rest ? '    _ => "",\n' : "") +
  `  };\n  recording.push_str(words);\n}\nplay(${played});`;

const solutionFor = (pieces: Pieces) => program(pieces, "mut recording", true, "&recording");

const mistakesFor = (pieces: Pieces) => [
  { source: program(pieces, "mut recording", false, "&recording"), code: "E0004", line: 4 },
  { source: program(pieces, "recording", true, "&recording"), code: "E0596", line: 10 },
  { source: program(pieces, "mut recording", true, "recording"), code: "E0308", line: 12 },
];

const tower = (rows: string[], robot: MapSpec["robot"], order: number[]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  inputs: { read_order: [{ list: order }] },
  says: {
    read_order: "Ferro reads the order of the pieces: [{result}].",
    play: 'Ferro plays the recording: "{0}"',
  },
});

const goal = (recording: string): Goal => ({
  kind: "tasks",
  tasks: [{ command: "play", args: [recording], missing: `play "${recording}"` }],
});

const puzzlePieces: Pieces = ["was brought down ", "on purpose", "The ship "];
const remixPieces: Pieces = ["on foot", "The crew ", "went east "];

export const step36: CodeStep = {
  id: "3.6",
  subject: "Putting level 3 together",
  docsUrl:
    "https://doc.rust-lang.org/book/ch06-02-match.html#catch-all-patterns-and-the-_-placeholder",
  briefing:
    "Chidi, one of the crew, recorded the landing. The recording is in three pieces, out of order. Piece 1 is " +
    '"was brought down ", piece 2 is "on purpose" and piece 3 is "The ship ". read_order ' +
    "gives the right order, as an array. Go through it by index, match each number to its " +
    "words, and add them to one String. You can use read_order() and play(recording).",
  goalText: "Play the whole recording, using match, an array index and a String.",
  successText:
    "The recording plays in the right order. The Wren did not just crash. It was brought down on purpose.",
  pythonNote:
    "A match can give a value, as Python's x if c else y does, so let words = match ... works. " +
    "The match must still cover every number, and push_str needs a String made with let mut.",
  mode: "typed",
  needs: ["match", "index", "String"],
  hint:
    "Start with an empty String that can change. For each index, match order[i] to the words " +
    'of that piece and push_str them. The second line is let mut recording = String::from("");',
  puzzle: {
    map: tower(
      ["gggggggg", "ggggggrg", "gcgggggg", "ggpppmgg", "ggggggcg", "grgggggg", "gggggggg"],
      { x: 4, y: 3, facing: "east" },
      [3, 1, 2],
    ),
    commands,
    starter: "let order = read_order();\n",
    goal: goal("The ship was brought down on purpose"),
    solution: solutionFor(puzzlePieces),
    mistakes: mistakesFor(puzzlePieces),
  },
  remix: {
    map: tower(
      ["gggggggg", "grgggggg", "ggggggcg", "ggmpppgg", "gcgggggg", "ggggrggg", "gggggggg"],
      { x: 3, y: 3, facing: "west" },
      [2, 3, 1],
    ),
    note:
      'This time the pieces are 1: "on foot", 2: "The crew " and 3: "went east ", ' +
      "and read_order gives [2, 3, 1].",
    commands,
    starter: "let order = read_order();\n",
    goal: goal("The crew went east on foot"),
    solution: solutionFor(remixPieces),
    mistakes: mistakesFor(remixPieces),
  },
};
