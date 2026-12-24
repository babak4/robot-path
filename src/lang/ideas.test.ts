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
  it("finds nothing in text it cannot read", () => {
    expect(ideasIn("# go").size).toBe(0);
  });
});
