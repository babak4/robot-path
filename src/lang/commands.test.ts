import { describe, expect, it } from "vitest";
import { command, rustSignature, wrapForRustc } from "./commands";

describe("command", () => {
  it("reads a signature", () => {
    expect(command("fn tune(frequency: u32)")).toEqual({
      name: "tune",
      params: [{ name: "frequency", type: { kind: "u32" } }],
      result: { kind: "unit" },
    });
    expect(command("fn rock_ahead() -> bool").result).toEqual({ kind: "bool" });
  });
  it("reads references and items, and who an item is given to", () => {
    expect(command("fn give_to_drone(item: Crate)", "the drone").params).toEqual([
      { name: "item", type: { kind: "named", name: "Crate" }, givenTo: "the drone" },
    ]);
    expect(command("fn repair(item: &mut Crate)", "the drone").params[0]?.type).toEqual({
      kind: "ref",
      mutable: true,
      to: { kind: "named", name: "Crate" },
    });
  });
  it("gives back the same signature as rustSignature writes", () => {
    for (const rust of ["fn walk(tiles: u32)", "fn scan(item: &Crate)", "fn pick_up() -> Crate"]) {
      expect(rustSignature(command(rust))).toBe(rust);
    }
  });
  it("reads the types of levels 1 to 3", () => {
    const types = (rust: string) => command(rust).params.map((param) => param.type);
    expect(types("fn say(words: &str, times: u8, at: usize, by: i32, text: String)")).toEqual([
      { kind: "ref", mutable: false, to: { kind: "str" } },
      { kind: "u8" },
      { kind: "usize" },
      { kind: "i32" },
      { kind: "String" },
    ]);
    expect(command("fn place(at: (u32, u32), row: [u8; 3])").params).toEqual([
      { name: "at", type: { kind: "tuple", items: [{ kind: "u32" }, { kind: "u32" }] } },
      { name: "row", type: { kind: "array", of: { kind: "u8" }, length: 3 } },
    ]);
    expect(command("fn where_am_i() -> (u32, u32, bool)").result).toEqual({
      kind: "tuple",
      items: [{ kind: "u32" }, { kind: "u32" }, { kind: "bool" }],
    });
    // givenTo goes only on an item given by value, not on a String.
    expect(command("fn post(letter: String)", "the drone").params[0]).toEqual({
      name: "letter",
      type: { kind: "String" },
    });
    for (const rust of [
      "fn say(words: &str) -> String",
      "fn place(at: (u32, u32), row: [u8; 3]) -> usize",
    ]) {
      expect(rustSignature(command(rust))).toBe(rust);
    }
  });
  it("refuses a type the game does not know", () => {
    expect(() => command("fn f(x: f64)")).toThrow(/does not know: f64/);
  });
});

describe("wrapForRustc", () => {
  it("gives each stand-in a body of the right type", () => {
    const { program } = wrapForRustc("", [
      command("fn rock_ahead() -> bool"),
      command("fn next_beep() -> u32"),
      command("fn turn_left()"),
    ]);
    expect(program).toContain("fn rock_ahead() -> bool { false }");
    expect(program).toContain("fn next_beep() -> u32 { 0 }");
    expect(program).toContain("fn turn_left() {}");
  });
  it("gives the new types their defaults", () => {
    const { program } = wrapForRustc("", [
      command("fn read_sign() -> String"),
      command("fn where_am_i() -> (u32, bool)"),
      command("fn row() -> [u8; 3]"),
    ]);
    expect(program).toContain("fn read_sign() -> String { String::new() }");
    expect(program).toContain("fn where_am_i() -> (u32, bool) { (0, false) }");
    expect(program).toContain("fn row() -> [u8; 3] { [0, 0, 0] }");
  });
});
