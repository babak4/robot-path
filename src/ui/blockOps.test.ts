import { describe, expect, it } from "vitest";
import { fromSource, moves, toSource, type BlockTemplate } from "../blocks";
import { add, blockOfLine, change, move, moveAfter, remove } from "./blockOps";

const templates: BlockTemplate[] = [
  ...moves,
  {
    id: "loop",
    parts: [
      { kind: "text", text: "loop {" },
      { kind: "body", id: "body" },
      { kind: "text", text: "}" },
    ],
  },
  {
    id: "if",
    parts: [
      { kind: "text", text: "if " },
      { kind: "slot", id: "test", label: "test", width: 4 },
      { kind: "text", text: " {" },
      { kind: "body", id: "then" },
      { kind: "text", text: "} else {" },
      { kind: "body", id: "else" },
      { kind: "text", text: "}" },
    ],
  },
];
const read = (source: string) => fromSource(source, templates) ?? [];
const text = (nodes: ReturnType<typeof read>) => toSource(nodes, templates);
const walk = templates[0] as BlockTemplate;

describe("block changes", () => {
  it("adds after the chosen block, or at the end", () => {
    const nodes = read("turn_left();\nturn_right();");
    expect(text(add(nodes, walk, 1).nodes)).toBe("turn_left();\nwalk();\nturn_right();");
    expect(text(add(nodes, walk, null).nodes)).toBe("turn_left();\nturn_right();\nwalk();");
    expect(add(nodes, walk, null).key).toBe(3);
  });
  it("removes and changes a block", () => {
    const nodes = read("turn_left();\nwalk(1);");
    expect(text(remove(nodes, 1))).toBe("walk(1);");
    expect(text(change(nodes, 2, (n) => (n.toggles["semi"] = false)))).toBe(
      "turn_left();\nwalk(1)",
    );
    expect(text(nodes)).toBe("turn_left();\nwalk(1);"); // the old program is left alone
  });
  it("moves up and down, into and out of a body", () => {
    const nodes = read("walk(1);\nloop {\n  turn_left();\n}\nturn_right();");
    expect(text(move(nodes, 1, 1, templates))).toBe(
      "loop {\n  walk(1);\n  turn_left();\n}\nturn_right();",
    );
    expect(text(move(nodes, 3, -1, templates))).toBe(
      "walk(1);\nturn_left();\nloop {\n}\nturn_right();",
    );
    expect(text(move(nodes, 4, -1, templates))).toBe(
      "walk(1);\nloop {\n  turn_left();\n  turn_right();\n}",
    );
    expect(move(nodes, 1, -1, templates)).toBe(nodes); // already first
  });
  it("drags a block, with what it holds and its key, after another", () => {
    const nodes = read("loop {\n  walk(3);\n}\nwalk(2);");
    const moved = moveAfter(nodes, 1, 3);
    expect(text(moved)).toBe("walk(2);\nloop {\n  walk(3);\n}");
    expect(moved.map((n) => n.key)).toEqual([3, 1]);
  });
  it("moves from an if's first body into its else, and back", () => {
    const nodes = read("if x {\n  walk(1);\n} else {\n  turn_left();\n}\nturn_right();");
    const down = move(nodes, 2, 1, templates);
    expect(text(down)).toBe("if x {\n} else {\n  walk(1);\n  turn_left();\n}\nturn_right();");
    // From the top of the else, up goes back to the end of the first body.
    expect(text(move(down, 2, -1, templates))).toBe(text(nodes));
    expect(text(move(nodes, 3, -1, templates))).toBe(
      "if x {\n  walk(1);\n  turn_left();\n} else {\n}\nturn_right();",
    );
    // Out of the bottom of the last body, and out of the top of the first.
    expect(text(move(nodes, 3, 1, templates))).toBe(
      "if x {\n  walk(1);\n} else {\n}\nturn_left();\nturn_right();",
    );
    expect(text(move(nodes, 2, -1, templates))).toBe(
      "walk(1);\nif x {\n} else {\n  turn_left();\n}\nturn_right();",
    );
    // Into an if from below goes to the end of its else.
    expect(text(move(nodes, 4, -1, templates))).toBe(
      "if x {\n  walk(1);\n} else {\n  turn_left();\n  turn_right();\n}",
    );
  });
  it("adds or drags a block in front of another, so that it can be first", () => {
    const nodes = read("turn_left();\nwalk(2);");
    expect(text(add(nodes, walk, 1, true).nodes)).toBe("walk();\nturn_left();\nwalk(2);");
    const moved = moveAfter(nodes, 2, 1, true);
    expect(text(moved)).toBe("walk(2);\nturn_left();");
    expect(moved.map((n) => n.key)).toEqual([2, 1]);
    expect(moveAfter(nodes, 1, 1, true)).toBe(nodes); // in front of itself: no change
  });
  it("knows which block wrote each line", () => {
    const nodes = read("walk(1);\nloop {\n  turn_left();\n}");
    expect(blockOfLine(nodes, templates)).toEqual([0, 1, 2, 3, 2]);
  });
});
