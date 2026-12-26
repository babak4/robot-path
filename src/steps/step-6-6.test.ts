import { describe, expect, it } from "vitest";
import { run } from "../lang";
import { judge, startWorld } from "../world";
import { step66 } from "./step-6-6";

const { puzzle, remix } = step66;

// What the player is told: the goal's outcome, or the first error's plain words.
function play(source: string, { map, commands, goal } = puzzle) {
  const world = startWorld(map);
  const result = run(source, commands, { host: world.host });
  if (result.kind === "trace") return judge(map, goal, world.frames, result.stopped);
  if (result.kind === "unsupported") return { unsupported: result.what };
  const [first] = result.diagnostics;
  return { code: first?.code, line: first?.span.line, plain: first?.plain };
}

const tank = `struct Tank {
  level: u32,
}
impl Tank {
  fn fill(&mut self) {
    while self.level < 100 {
      add_fuel(5);
      self.level += 5;
    }
  }
}
let mut tank = Tank { level: read_fuel() };
tank.fill();
if let Some(coil) = find_part("coil") {
  fit(coil);
} else {
  use_spare();
}
let crew = crew_list();
for i in 0..crew.len() {
  board(&crew[i]);
}
close_hatch();
launch();`;

const functions = `fn board_all(crew: &Vec<String>) -> usize {
  for name in crew {
    board(name);
  }
  crew.len()
}
fn prepare(part: Option<Part>) {
  match part {
    Some(part) => fit(part),
    None => use_spare(),
  }
}
let crew = crew_list();
let aboard = board_all(&crew);
if aboard > 0 {
  add_fuel(100 - read_fuel());
  prepare(find_part("coil"));
  close_hatch();
  launch();
}`;

describe("step 6.6", () => {
  it("starts from an empty editor", () => {
    expect(puzzle.starter).toBe("");
    expect(remix?.starter).toBe("");
  });

  it.each([
    ["the solution", puzzle.solution],
    ["a tank with a method", tank],
    ["functions for the crew and the part", functions],
  ])("accepts %s", (_, source) => {
    expect(play(source)).toEqual({ reached: true });
  });

  it("accepts the same answers on the changed puzzle", () => {
    if (!remix) throw new Error("6.6 has no remix");
    for (const source of [remix.solution, tank, functions]) {
      expect(play(source, remix)).toEqual({ reached: true });
    }
  });

  const wrong = (message: string) => ({ reached: false, message });
  const still = "Ferro still needs to launch the Wren.";
  const { solution } = puzzle;

  it.each([
    [
      "nobody boards",
      solution.replace(/for name[^}]*}\n/, ""),
      wrong(`On line 10, the Wren could not launch, because Ada was not on board. ${still}`),
    ],
    [
      "the tank is not filled",
      solution.replace(/while[^}]*}\n/, ""),
      wrong(
        `On line 10, the Wren could not launch, because the tank had 40 litres and not 100. ${still}`,
      ),
    ],
    [
      "the tank gets too much",
      solution.replace("add_fuel(10)", "add_fuel(25)"),
      wrong(
        `On line 13, the Wren could not launch, because the tank had 115 litres and not 100. ${still}`,
      ),
    ],
    [
      "the engine has no part",
      solution.replace(/match[\s\S]*?\n}\n/, ""),
      wrong(
        `On line 9, the Wren could not launch, because the engine had no coil and no spare. ${still}`,
      ),
    ],
    [
      "the hatch is open",
      solution.replace("close_hatch();\n", ""),
      wrong(`On line 12, the Wren could not launch, because the hatch was open. ${still}`),
    ],
    [
      "the hatch closes too soon",
      `close_hatch();\n${solution.replace("close_hatch();\n", "")}`,
      wrong(`On line 4, the hatch was closed before Ada could board. ${still}`),
    ],
    [
      "launch is left out",
      solution.replace("\nlaunch();", ""),
      wrong(`Ferro followed every line. ${still}`),
    ],
  ])("says what is missing when %s", (_, source, expected) => {
    expect(play(source)).toEqual(expected);
  });

  const noLook = "Ferro had not looked for the coil, and a spare is only for a missing part";
  const wasThere = "the coil was in the stores, so no spare was needed";
  const spareOnly = solution.replace(/match[\s\S]*?\n}\n/, "use_spare();\n");

  it.each([
    ["without looking for the coil", spareOnly, `On line 8, ${noLook}. ${still}`],
    [
      "after looking for something else",
      spareOnly.replace("use_spare();", 'let valve = find_part("valve");\nuse_spare();'),
      `On line 9, ${noLook}. ${still}`,
    ],
    [
      "although the coil was there",
      spareOnly.replace("use_spare();", 'let coil = find_part("coil");\nuse_spare();'),
      `On line 9, ${wasThere}. ${still}`,
    ],
  ])("refuses a spare used %s", (_, source, message) => {
    expect(play(source)).toEqual(wrong(message));
  });

  it("refuses a spare used without looking in the changed puzzle, where the coil is gone", () => {
    if (!remix) throw new Error("6.6 has no remix");
    expect(play(spareOnly, remix)).toEqual(wrong(`On line 8, ${noLook}. ${still}`));
  });

  it("explains an Option used as a part, and text given without &", () => {
    const option = play('let coil = find_part("coil");\nfit(coil);');
    expect(option).toMatchObject({
      code: "E0308",
      line: 2,
      plain: expect.stringContaining("coil"),
    });
    const text = play("for name in crew_list() {\n  board(name);\n}");
    expect(text).toMatchObject({ code: "E0308", line: 2, plain: expect.stringContaining("name") });
  });
});
