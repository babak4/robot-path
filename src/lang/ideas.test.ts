import { describe, expect, it } from "vitest";
import { ideasIn } from "./ideas";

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
    expect(ideasIn("fn f() -> u32 { 1 }").has("fnResult")).toBe(true);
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
  it("finds nothing in text it cannot read", () => {
    expect(ideasIn("# go").size).toBe(0);
  });
});
