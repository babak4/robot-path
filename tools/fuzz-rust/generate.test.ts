import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "../../src/lang";
import { FEATURES, generate, seeded } from "./generate.mjs";

function programs(seed: number, count: number, features = FEATURES): string[] {
  return Array.from({ length: count }, (_, index) => generate(seeded(seed, index), features));
}

describe("generate", () => {
  it("gives the same programs for the same seed", () => {
    expect(programs(7, 50)).toEqual(programs(7, 50));
    expect(programs(7, 50)).not.toEqual(programs(8, 50));
  });

  it("uses only the features it is asked for", () => {
    expect(programs(1, 200, ["values", "control"]).join("\n")).not.toMatch(/\bfn\b/);
    expect(programs(1, 200, ["values"]).join("\n")).not.toMatch(/\b(fn|if|while|for|loop)\b/);
  });

  it("writes match only when asked", () => {
    expect(programs(1, 200).join("\n")).not.toMatch(/\bmatch\b/);
    const asked = programs(1, 200, [...FEATURES, "patterns"]).join("\n");
    for (const part of ["match ", " => ", "_ => ", " | ", "..="])
      expect(asked, part).toContain(part);
  });

  it("refuses a feature it does not know", () => {
    expect(() => generate(seeded(1, 0), ["values", "lifetimes"])).toThrow("lifetimes");
  });

  it("writes every part of the language", () => {
    const all = programs(1, 500).join("\n");
    const parts = ["let mut ", " += ", "walk(", "turn_left();", "&&", "||", "%", "if ", "else if "];
    parts.push("while ", "loop {", "for ", "..=", "break;", "continue;", "fn ", " -> ", "return");
    for (const part of parts) expect(all, part).toContain(part);
  });

  it("writes structs, methods, lists, Options, if let and lifetimes", () => {
    const all = programs(1, 1000).join("\n");
    const parts = ["struct ", "impl ", "&self", "&mut self", "(self", "::new(", "Vec::new()"];
    parts.push(
      ".push(",
      ".pop()",
      ".get(",
      "for ",
      "Some(",
      "None",
      "if let Some(",
      "while let Some(",
    );
    parts.push("<'a>", "&'a ");
    for (const part of parts) expect(all, part).toContain(part);
  });

  it("writes a match on an Option when match is asked for", () => {
    const asked = programs(1, 300, ["structs", "patterns"]).join("\n");
    expect(asked).toMatch(/Some\(\w+\) => /);
  });

  it("can be used alone, and still writes programs that the interpreter can judge", () => {
    const counts = { trace: 0, error: 0, unsupported: 0 };
    for (const source of programs(3, 1000, ["structs"])) {
      counts[run(source, commands, { cloneable }).kind] += 1;
    }
    expect(counts.unsupported).toBeLessThan(200);
    expect(counts.trace).toBeGreaterThan(300);
    expect(counts.error).toBeGreaterThan(200);
  });

  // Few programs that say nothing, and plenty of both verdicts to compare with rustc.
  // Out of 2000: at most 15% unsupported, and a good share of each verdict.
  it("mostly writes programs that the interpreter can judge", () => {
    const counts = { trace: 0, error: 0, unsupported: 0 };
    for (const source of programs(3, 2000)) {
      counts[run(source, commands, { cloneable }).kind] += 1;
    }
    expect(counts.unsupported).toBeLessThan(300);
    expect(counts.trace).toBeGreaterThan(600);
    expect(counts.error).toBeGreaterThan(400);
  });
});
