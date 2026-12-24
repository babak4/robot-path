import { describe, expect, it } from "vitest";
import { fromSource, toSource } from "./source";
import { emptySlot, moves } from "./templates";
import type { BlockTemplate } from "./types";

const level1: BlockTemplate[] = [
  ...moves,
  {
    id: "ifElse",
    parts: [
      { kind: "text", text: "if " },
      { kind: "slot", id: "condition", label: "condition", width: 8 },
      { kind: "text", text: " {" },
      { kind: "body", id: "then" },
      { kind: "text", text: "} else {" },
      { kind: "body", id: "else" },
      { kind: "text", text: "}" },
    ],
  },
  {
    id: "let",
    parts: [
      { kind: "text", text: "let " },
      { kind: "toggle", id: "mut", text: "mut ", label: "mut" },
      { kind: "slot", id: "name", label: "name", width: 8 },
      { kind: "text", text: " = " },
      { kind: "slot", id: "value", label: "value", width: 4 },
      { kind: "text", text: ";" },
    ],
  },
];

function read(source: string) {
  const nodes = fromSource(source, level1);
  if (!nodes) throw new Error(`Blocks cannot make ${source}`);
  return nodes;
}
const round = (source: string) => toSource(read(source), level1);
const ifElse = [
  "let mut far = true;",
  "if far {",
  "  walk(2);",
  "  if far {",
  "    turn_left();",
  "  } else {",
  "  }",
  "} else {",
  "  turn_right();",
  "}",
  "walk(1);",
].join("\n");

describe("blocks and source", () => {
  it("gives back the same source", () => {
    expect(round("walk(2);\nturn_left();")).toBe("walk(2);\nturn_left();");
  });
  it("keeps a semicolon switched off", () => {
    expect(round("walk(2)\nturn_left();")).toBe("walk(2)\nturn_left();");
    expect(read("walk(2)")[0]?.toggles).toEqual({ semi: false });
  });
  it("keeps an empty slot", () => {
    expect(round("walk();")).toBe("walk();");
  });
  it("cannot make a line no block has", () => {
    expect(fromSource("turnleft();", level1)).toBeNull();
    expect(fromSource("if far {\n  walk(1);", level1)).toBeNull(); // never closed
  });
  it("nests bodies, indented by 2", () => {
    expect(round(ifElse)).toBe(ifElse);
    const nodes = read(ifElse);
    expect(nodes.map((n) => n.template)).toEqual(["let", "ifElse", "walk"]);
    expect(nodes[1]?.bodies["then"]?.map((n) => n.template)).toEqual(["walk", "ifElse"]);
    expect(new Set([...JSON.stringify(nodes).matchAll(/"key":(\d+)/g)].map((m) => m[1])).size).toBe(
      7,
    );
  });
  it("finds the first slot that must be filled", () => {
    expect(emptySlot(read("walk();"), level1)).toBeNull(); // walk() can run
    expect(emptySlot(read("walk(1);\nif  {\n} else {\n}"), level1)).toEqual({
      block: 2,
      slot: "condition",
    });
    expect(emptySlot(read("if far {\n  let x = ;\n} else {\n}"), level1)).toEqual({
      block: 2,
      slot: "value",
    });
  });
});
