import { describe, expect, it } from "vitest";
import type { Frame } from "../world";
import { lineGroups } from "./playback";

function frames(...lines: number[]): Frame[] {
  const robot = { x: 0, y: 0, facing: "east" as const };
  return lines.map((line, index) => {
    return {
      robot,
      line,
      tick: index + 1,
      command: "walk",
      blockedBy: null,
      crates: [],
      holdings: [],
      action: null,
      problem: null,
      said: null,
      args: [1],
    };
  });
}

describe("lineGroups", () => {
  it("joins neighbouring frames that share a line, with end exclusive", () => {
    expect(lineGroups(frames(1, 1, 2, 3, 3, 3))).toEqual([
      { line: 1, start: 0, end: 2 },
      { line: 2, start: 2, end: 3 },
      { line: 3, start: 3, end: 6 },
    ]);
  });

  it("plays two calls on one line together", () => {
    // walk(1); turn_left(); on line 1: two ticks, one line.
    expect(lineGroups(frames(1, 1))).toEqual([{ line: 1, start: 0, end: 2 }]);
  });

  it("does not join a line that comes back later", () => {
    expect(lineGroups(frames(1, 2, 1))).toEqual([
      { line: 1, start: 0, end: 1 },
      { line: 2, start: 1, end: 2 },
      { line: 1, start: 2, end: 3 },
    ]);
  });

  it("gives no groups for no frames", () => {
    expect(lineGroups([])).toEqual([]);
  });
});
