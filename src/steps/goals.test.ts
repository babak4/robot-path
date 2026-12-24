import { describe, expect, it } from "vitest";
import { attempt } from "../ui/runState";
import { codeSteps } from "./index";

// What the player is told, with the step's own ideas as part of the goal.
function play(id: string, source: string) {
  const step = codeSteps.find((candidate) => candidate.id === id.replace(" remix", ""));
  const puzzle = id.endsWith("remix") ? step?.remix : step?.puzzle;
  if (!step || !puzzle) throw new Error(`No puzzle ${id}`);
  const tried = attempt(source, puzzle, step.needs);
  if (tried.kind === "rejected") throw new Error(JSON.stringify(tried.result));
  return tried;
}
const outcome = (id: string, source: string) => play(id, source).outcome;

const match = (name: string) =>
  `match ${name} {\n  Some(part) => fit(part),\n  None => use_spare(),\n}\n`;
const lookFor = (name: string) => `let ${name} = find_part("${name}");\n`;

const takeThree =
  "let base = take_crate(1);\nlet middle = take_crate(2);\nlet top = take_crate(3);\n";
const scanThree = "scan(&base);\nscan(&middle);\nscan(&top);\n";

describe("a goal is met only by what it asks for", () => {
  it.each([
    [
      "4.2",
      "let bay_a = take_crate(1);\nscan(&bay_a);\nlet n = 1;\nlet m = n;\nstore(bay_a);",
      "second variable",
    ],
    [
      "4.2",
      "let bay_a = take_crate(1);\nlet r = &bay_a;\nlet s = r;\nscan(s);\nstore(bay_a);",
      "second variable",
    ],
    [
      "4.2",
      "let bay_a = take_crate(1);\nlet bay_b = bay_a;\nscan(&bay_b);\nstore(bay_b);",
      "before it moves",
    ],
    [
      "4.2 remix",
      "let bay_a = take_crate(1);\nlet bay_b = take_crate(2);\nscan(&bay_a);\nscan(&bay_b);\nlet spare = bay_a;\nstore(bay_b);\nstore(spare);",
      "store crate 2 from the variable that crate 1 was in",
    ],
    [
      "4.4",
      "fn f() -> u32 {\n  1\n}\nlet part = take_part();\nscan(&part);\nlet part = repair(part);\nfit(part);",
      "a function that gives back a value",
    ],
    [
      "5.1",
      "fn show(tool: &Tool) {}\nlet wrench = take_tool();\ninspect(&wrench);\ninspect(&wrench);\npack(wrench);",
      "a function that borrows with &",
    ],
    [
      "5.6",
      "fn safe_part(rope: &[u32]) -> &[u32] {\n  &rope[1..5]\n}\nlet rope = take_rope();\ntie(&rope[1..5]);\nwalk(5);",
      "a function that gives back a reference",
    ],
    [
      "4.6",
      `${takeThree}{ }\n${scanThree}drop(top);\ndrop(middle);\ndrop(base);\nclose_bay();`,
      "the } of a block",
    ],
    [
      "5.2",
      "let mut lamp = take_lamp();\nread_by(&lamp);\ncharge(&mut lamp);\ncharge(&mut lamp);\ncharge(&mut lamp);\nread_by(&lamp);",
      "only after 3 charges",
    ],
    [
      "5.3 remix",
      "let mut map = take_map();\nread(&map);\ndraw_route(&mut map);\nread(&map);\nread(&map);\nread(&map);",
      "only after the route is drawn",
    ],
    ["6.4", `${lookFor("coil")}${match("coil")}use_spare();`, "look for the valve after the coil"],
    [
      "6.4",
      `${lookFor("coil")}${match("coil")}use_spare();\n${lookFor("valve")}`,
      "use the spare after looking for the valve",
    ],
    [
      "6.4",
      `${lookFor("valve")}${lookFor("coil")}${match("valve")}${match("coil")}`,
      "look for the valve after the coil",
    ],
    ["6.4 remix", `use_spare();\n${lookFor("coil")}${match("coil")}`, "look for the valve"],
    [
      "6.4 remix",
      `use_spare();\n${lookFor("valve")}${lookFor("coil")}${match("coil")}`,
      "use the spare after looking for the valve",
    ],
  ])("%s, with %j", (id, source, message) => {
    expect(outcome(id, source)).toEqual({
      reached: false,
      message: expect.stringContaining(message),
    });
  });
});

describe("another way to do what a goal says is accepted", () => {
  it.each([
    [
      "4.2, by a name made again",
      "4.2",
      "let a = take_crate(1);\nscan(&a);\nlet a = a;\nstore(a);",
    ],
    [
      "4.2, through a function",
      "4.2",
      "fn stash(c: Crate) {\n  store(c);\n}\nlet a = take_crate(1);\nscan(&a);\nstash(a);",
    ],
    [
      "4.2 remix, stored the other way round",
      "4.2 remix",
      "let mut a = take_crate(1);\nlet mut b = take_crate(2);\nscan(&b);\nscan(&a);\nlet c = b;\nb = a;\na = c;\nstore(b);\nstore(a);",
    ],
    [
      "4.2 remix, with names made again",
      "4.2 remix",
      "let a = take_crate(1);\nlet b = take_crate(2);\nscan(&a);\nscan(&b);\nlet c = a;\nlet a = b;\nlet b = c;\nstore(a);\nstore(b);",
    ],
    [
      "4.6, in a loop's body",
      "4.6",
      "let mut n = 3;\nwhile n > 0 {\n  let c = take_crate(n);\n  scan(&c);\n  n -= 1;\n}\nclose_bay();",
    ],
    [
      "4.6, in an if's body",
      "4.6",
      "if true {\n  let a = take_crate(1);\n  let b = take_crate(2);\n  let c = take_crate(3);\n  scan(&a);\n  scan(&b);\n  scan(&c);\n}\nclose_bay();",
    ],
    [
      "4.6, in a function's body",
      "4.6",
      "fn clear(n: u32) {\n  let c = take_crate(n);\n  scan(&c);\n}\nclear(3);\nclear(2);\nclear(1);\nclose_bay();",
    ],
    [
      "5.2, without a counter",
      "5.2",
      "let mut lamp = take_lamp();\nfor _ in 0..3 {\n  charge(&mut lamp);\n}\nread_by(&lamp);\nread_by(&lamp);",
    ],
    [
      "6.1, with a function that takes the ship",
      "6.1",
      "struct Ship {\n  fuel: u32,\n  closed: bool,\n}\nfn show(ship: &Ship) {\n  set_doors(ship.closed);\n  set_fuel(ship.fuel);\n}\nshow(&Ship { fuel: 90, closed: true });",
    ],
    [
      "6.2, with new and Self",
      "6.2",
      "struct Ship {\n  fuel: u32,\n}\nimpl Ship {\n  fn new(fuel: u32) -> Self {\n    Self { fuel }\n  }\n  fn refuel(&mut self, n: u32) {\n    self.fuel += n;\n  }\n}\nlet mut ship = Ship::new(40);\nship.refuel(50);\nshow_fuel(ship.fuel);\nstart_engines(ship.fuel);",
    ],
    [
      "6.3, by index",
      "6.3",
      'let mut list = crew_list();\nlist.push("Ferro".to_string());\nfor i in 0..list.len() {\n  board(&list[i]);\n}\nclose_hatch(list.len());',
    ],
    [
      "6.4, in a function",
      "6.4",
      'fn prepare(part: Option<Part>) {\n  match part {\n    Some(part) => fit(part),\n    None => use_spare(),\n  }\n}\nprepare(find_part("coil"));\nprepare(find_part("valve"));',
    ],
    [
      "6.4, with both parts looked for first",
      "6.4",
      `${lookFor("coil")}${lookFor("valve")}${match("coil")}${match("valve")}`,
    ],
    [
      "6.4 remix, with both parts looked for first",
      "6.4 remix",
      `${lookFor("valve")}${lookFor("coil")}${match("valve")}${match("coil")}`,
    ],
    [
      "6.5, with return",
      "6.5",
      "fn longer<'a>(a: &'a str, b: &'a str) -> &'a str {\n  if a.len() >= b.len() {\n    return a;\n  }\n  b\n}\nlet coast = read_log(\"coast\");\nlet ridge = read_log(\"ridge\");\nlet best = longer(&ridge, &coast);\nbroadcast(best);",
    ],
    [
      "6.6, with unwrap and the fuel in one go",
      "6.6",
      'let coil = find_part("coil");\nif coil.is_some() {\n  fit(coil.unwrap());\n} else {\n  use_spare();\n}\nlet fuel = read_fuel();\nif fuel < 100 {\n  add_fuel(100 - fuel);\n}\nfor name in crew_list() {\n  board(&name);\n}\nclose_hatch();\nlaunch();',
    ],
  ])("%s", (_, id, source) => {
    expect(outcome(id, source)).toEqual({ reached: true });
  });
});

describe("what a step says", () => {
  // The list is of people in the puzzle, and of cargo in the remix.
  it("does not call the crew of 6.3 things", () => {
    const step = codeSteps.find((candidate) => candidate.id === "6.3");
    expect(step?.goalText).toContain("the whole list");
    expect(`${step?.goalText} ${step?.successText}`).not.toMatch(/everything/i);
  });
});

describe("what the player is told", () => {
  it("says what stopped a program that panicked", () => {
    const at = (line: string) => outcome("5.5", `let rope = take_rope();\n${line}`);
    expect(at("tie(&rope[..7]);")).toMatchObject({
      message: expect.stringMatching(/line 2.*a slice cannot end at 7 in a list of 6\.$/),
    });
    expect(at("let mut n = 4;\nn -= 1;\ntie(&rope[4..n]);")).toMatchObject({
      message: expect.stringMatching(/a slice cannot start at 4 and end at 3\.$/),
    });
  });

  it("never names a crate that was not there", () => {
    const { frames, outcome } = play(
      "4.6",
      "{\n  let c = take_crate(4);\n  scan(&c);\n}\nclose_bay();",
    );
    const said = frames.flatMap((frame) => frame.said ?? []);
    expect(said.join(" ")).not.toMatch(/crate 0/i);
    expect(said).toContain("There was nothing for scan.");
    expect(outcome).toMatchObject({ message: expect.stringContaining("no crate in bay 4") });
  });
});
