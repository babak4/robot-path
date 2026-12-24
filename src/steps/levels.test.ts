import { describe, expect, it } from "vitest";
import { exercises, levels } from "./levels";

describe("levels", () => {
  it("has levels 1 to 7 in order, each with a title, ability and repair", () => {
    expect(levels.map((level) => level.level)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const level of levels) {
      expect(level.title).not.toBe("");
      expect(level.ability).not.toBe("");
      expect(level.repaired).not.toBe("");
      expect(level.docsUrl).toMatch(/^https:\/\/doc\.rust-lang\.org\/book\//);
    }
  });

  it("gives each scored level a crew log and its own exercise, and level 7 none", () => {
    for (const level of levels.slice(0, 6)) {
      expect(level.log).toMatch(/^Day \d+\. \w+ here\./);
      expect(level.exercise).toBe(exercises[level.level - 1]);
    }
    expect(levels[6]?.exercise).toBeNull();
  });
});

describe("exercises", () => {
  it("are six full programs, each with what it prints", () => {
    expect(exercises).toHaveLength(6);
    for (const exercise of exercises) {
      expect(exercise.answer).toContain("fn main() {");
      expect(exercise.prints).not.toBe("");
    }
  });

  it("explains println! in the first exercise", () => {
    expect(exercises[0]?.task).toContain("println! prints a line of text");
  });
});
