import { describe, expect, it } from "vitest";
import { command } from "./commands";
import { run } from "./run";
import type { Item, RustType } from "./types";
import { defaultValue, sameValue } from "./values";

describe("defaultValue", () => {
  const items = () => {
    let id = 0;
    return (type: string): Item => ({ type, id: (id += 1) });
  };
  it("gives 0, false, an empty text and a new item", () => {
    const next = items();
    expect(defaultValue({ kind: "u8" }, next)).toBe(0);
    expect(defaultValue({ kind: "bool" }, next)).toBe(false);
    expect(defaultValue({ kind: "String" }, next)).toBe("");
    expect(defaultValue({ kind: "named", name: "Crate" }, next)).toEqual({ type: "Crate", id: 1 });
    expect(defaultValue({ kind: "unit" }, next)).toBeNull();
  });
  it("gives a list of the right length", () => {
    const array: RustType = { kind: "array", of: { kind: "u32" }, length: 3 };
    expect(defaultValue(array, items())).toEqual({ list: [0, 0, 0] });
    const tuple: RustType = { kind: "tuple", items: [{ kind: "u32" }, { kind: "String" }] };
    expect(defaultValue(tuple, items())).toEqual({ list: [0, ""] });
  });
});

describe("sameValue", () => {
  it("compares lists, options and items by what they hold", () => {
    expect(sameValue({ list: [1, "a"] }, { list: [1, "a"] })).toBe(true);
    expect(sameValue({ list: [1] }, { list: [1, 2] })).toBe(false);
    expect(sameValue({ option: null }, { option: null })).toBe(true);
    expect(sameValue({ option: 1 }, { option: null })).toBe(false);
    expect(sameValue({ type: "Crate", id: 1 }, { type: "Crate", id: 1 })).toBe(true);
    expect(sameValue({ type: "Crate", id: 1 }, { type: "Crate", id: 2 })).toBe(false);
    expect(sameValue("", 0)).toBe(false);
  });
});

describe("a command of a type the checker cannot judge yet", () => {
  it("is unsupported where it is called, and harmless elsewhere", () => {
    const commands = [command("fn where_am_i() -> (String, u32)"), command("fn walk(tiles: u32)")];
    expect(run("walk(1);", commands).kind).toBe("trace");
    const result = run("walk(1);\nwhere_am_i();", commands);
    expect(result).toMatchObject({ kind: "unsupported", span: { line: 2 } });
  });
});
