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
});
