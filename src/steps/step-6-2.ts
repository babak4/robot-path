import { command } from "../lang";
import { mapFromText, type Goal, type MapSpec } from "../world";
import type { Puzzle, Step } from "./types";

const commands: Puzzle["commands"] = [
  command("fn show_fuel(level: u32)"),
  command("fn start_engines(fuel: u32)"),
];

const bridge = (rows: string[], robot: MapSpec["robot"]): MapSpec => ({
  ...mapFromText(rows, robot, null),
  says: {
    show_fuel: "The Wren's panel shows {0} litres of fuel.",
    start_engines: "The engines start, with {0} litres of fuel.",
  },
});

const goal = (fuel: number): Goal => ({
  kind: "tasks",
  inOrder: true,
  tasks: [
    { command: "show_fuel", args: [fuel], missing: `show ${fuel} litres of fuel` },
    {
      command: "start_engines",
      args: [fuel],
      missing: `start the engines with ${fuel} litres, after showing the fuel`,
    },
  ],
});

// change is the method that changes the fuel, and sign how it does so.
type Flight = { start: number; change: string; sign: string; amount: number };

const solutionFor = ({ start, change, sign, amount }: Flight) => `struct Ship {
  fuel: u32,
}
impl Ship {
  fn level(&self) -> u32 {
    self.fuel
  }
  fn ${change}(&mut self, amount: u32) {
    self.fuel ${sign}= amount;
  }
  fn launch(self) {
    start_engines(self.fuel);
  }
}
let mut ship = Ship { fuel: ${start} };
ship.${change}(${amount});
show_fuel(ship.level());
ship.launch();`;

const mistakesFor = (flight: Flight, misspelt: string) => {
  const solution = solutionFor(flight);
  return [
    { source: solution.replace("let mut ship", "let ship"), code: "E0596", line: 16 },
    {
      source: solution.replace(`ship.${flight.change}(`, `ship.${misspelt}(`),
      code: "E0599",
      line: 16,
    },
    {
      source: solution.replace(
        "show_fuel(ship.level());\nship.launch();",
        "show_fuel(ship.level());\nship.launch();\nshow_fuel(ship.level());",
      ),
      code: "E0382",
      line: 19,
    },
  ];
};

const puzzleFlight: Flight = { start: 40, change: "refuel", sign: "+", amount: 50 };
const remixFlight: Flight = { start: 70, change: "burn", sign: "-", amount: 20 };

const starter = "struct Ship {\n  fuel: u32,\n}\n";

export const step62: Step = {
  id: "6.2",
  subject: "Methods",
  docsUrl: "https://doc.rust-lang.org/book/ch05-03-method-syntax.html#method-syntax",
  briefing:
    "Now wire up the controls. impl Ship { } holds the ship's methods. A method with &self " +
    "looks at the ship, &mut self changes it, and self takes it for good. The Wren has 40 " +
    "litres. Write methods to read the level, to refuel by 50 and to launch. " +
    "You can use show_fuel(level) and start_engines(fuel).",
  goalText: "Show 90 litres of fuel, then start the engines with 90, using methods in an impl.",
  successText: "The controls answer. The engines turn over for the first time since the crash.",
  pythonNote:
    "self works as in Python, but Rust asks how you want it: &self to look, &mut self to " +
    "change, self to use it up. After ship.launch() takes self, ship has gone.",
  mode: "typed",
  needs: ["impl"],
  hint:
    "Read with &self, add to self.fuel with &mut self, and start the engines in launch, which " +
    "takes self. The ship itself needs let mut. The first new line is impl Ship {",
  puzzle: {
    map: bridge(
      ["gggggggg", "gcgggggg", "gggssggg", "gggssgrg", "gggpgggg", "gggppgcg", "grgggggg"],
      { x: 3, y: 4, facing: "north" },
    ),
    commands,
    starter,
    goal: goal(90),
    solution: solutionFor(puzzleFlight),
    mistakes: mistakesFor(puzzleFlight, "refule"),
  },
  remix: {
    map: bridge(
      ["gggggggg", "ggggggcg", "gggssggg", "grgssggg", "ggggpggg", "gcgppggg", "ggggggrg"],
      { x: 4, y: 4, facing: "north" },
    ),
    note:
      "This time the ship starts with 70 litres and burns 20 with a method called burn. " +
      "Show the fuel, then start the engines with the 50 that are left.",
    commands,
    starter,
    goal: goal(50),
    solution: solutionFor(remixFlight),
    mistakes: mistakesFor(remixFlight, "brun"),
  },
};
