import { describe, expect, it } from "vitest";
import { ideasIn, type Idea } from "./ideas";

describe("ideasIn", () => {
  it("finds the keywords", () => {
    expect([...ideasIn("for distance in 1..4 {\n  walk(distance);\n}")]).toEqual(["for"]);
    expect(ideasIn("let mut n = 1;\nwhile n < 3 {\n  n += 1;\n}")).toEqual(
      new Set(["let", "mut", "while"]),
    );
  });
  it("finds shapes: a type, a result, shadowing, &mut and clone", () => {
    expect(ideasIn("let n: u32 = 1;").has("type")).toBe(true);
    expect(ideasIn("let n = 1;").has("type")).toBe(false);
    expect(ideasIn("fn f() -> u32 { 1 }\nwalk(f());").has("fnResult")).toBe(true);
    expect(ideasIn("let n = 1;\nlet n = n + 1;").has("shadow")).toBe(true);
    expect(ideasIn("repair(&mut c);").has("mutRef")).toBe(true);
    expect(ideasIn("let b = a.clone();").has("clone")).toBe(true);
  });
  it("finds shadowing only while the first name can still be seen", () => {
    const shadow = (source: string) => ideasIn(source).has("shadow");
    expect(shadow("let n = 1;\n{\n  let n = 2;\n}")).toBe(true);
    expect(shadow("let mut n = 1;\nlet n = n;")).toBe(true);
    // Blocks side by side.
    expect(shadow("{\n  let n = 1;\n}\n{\n  let n = 2;\n}")).toBe(false);
    // Different functions, and a function beside the main program.
    expect(shadow("fn a() {\n  let n = 1;\n}\nfn b() {\n  let n = 2;\n}")).toBe(false);
    expect(shadow("let n = 1;\nfn a() {\n  let n = 2;\n}")).toBe(false);
    // The name is not in sight in its own value.
    expect(shadow("let n = {\n  let n = 1;\n  n\n};")).toBe(false);
    // let _ names nothing.
    expect(shadow("let _ = 1;\nlet _ = 2;")).toBe(false);
    // In a loop's body, a name made before the loop.
    expect(shadow("let n = 1;\nfor i in 0..2 {\n  let n = i;\n}")).toBe(true);
  });
  it("finds a tuple and an index", () => {
    const has = (source: string, idea: "tuple" | "index") => ideasIn(source).has(idea);
    expect(has("let (x, y) = locate();", "tuple")).toBe(true);
    expect(has("let target = (x + 2, y - 1);", "tuple")).toBe(true);
    expect(has("fn locate() -> (i32, i32) { (0, 0) }", "tuple")).toBe(true);
    expect(has("send(target.0);", "tuple")).toBe(true);
    // Calls and brackets in a sum are not tuples.
    expect(has("walk((1 + 2) * 3);\nturn(a, b);\nfn f(a: u32, b: u32) {}", "tuple")).toBe(false);
    expect(has("tune(frequencies[i]);", "index")).toBe(true);
    expect(has("let n = order[0] + grid[1][2];", "index")).toBe(true);
    // An array written out, its type and a for over it are not indexes.
    expect(has("let a: [u32; 2] = [1, 2];\nfor v in [3, 4] {\n  walk(v);\n}", "index")).toBe(false);
  });
  it("finds the shapes of levels 4 to 6", () => {
    const has = (source: string, idea: Idea) => ideasIn(source).has(idea);
    expect(has("fn show(tool: &Tool) {}\nshow(&t);", "refParam")).toBe(true);
    expect(has("fn show<'a>(n: u32, tool: &'a Tool) {}\nshow(1, &t);", "refParam")).toBe(true);
    expect(
      has("fn fix(tool: &mut Tool) {}\nfn f(t: Tool) -> &Tool {}\nfix(t);\nf(t);", "refParam"),
    ).toBe(false);
    expect(has("tie(&rope[2..]);", "slice")).toBe(true);
    expect(has("tie(&rope[1..3]);", "slice")).toBe(true);
    expect(has("for i in 0..2 {\n  tune(rope[i]);\n}", "slice")).toBe(false);
    expect(has('list.push(String::from("Ferro"));', "Vec")).toBe(true);
    expect(has('name.push_str("Ferro");', "Vec")).toBe(false);
  });
  it("finds a function, a method or a struct only if it is used", () => {
    const has = (source: string, idea: Idea) => ideasIn(source).has(idea);
    const calls = "fn f() -> &u32 {\n  f()\n}\n";
    expect(has(calls, "refResult")).toBe(false); // it only calls itself
    expect(has(`${calls}f();`, "refResult")).toBe(true);
    expect(has("fn f() {}", "fn")).toBe(false);
    const ship = "struct Ship {\n  fuel: u32,\n}\nimpl Ship {\n  fn go(self) {}\n}\n";
    expect(has(ship, "struct")).toBe(false);
    expect(has(ship, "impl")).toBe(false);
    expect(has(`${ship}let ship = Ship { fuel: 1 };`, "struct")).toBe(true);
    expect(has(`${ship}Ship { fuel: 1 }.go();`, "impl")).toBe(true);
    expect(has(`${ship}fn f() {}\nf();`, "impl")).toBe(false);
  });
  it("finds nothing in text it cannot read", () => {
    expect(ideasIn("# go").size).toBe(0);
  });
});
