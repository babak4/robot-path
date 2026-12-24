import { describe, expect, it } from "vitest";
import { steps } from "../steps";
import { emptyPart } from "./emptyGap";

const puzzleOf = (id: string) => {
  const step = steps.find((s) => s.id === id);
  if (!step) throw new Error(`No step ${id}`);
  return step.puzzle;
};

describe("an empty gap or slot", () => {
  it("names the first empty gap", () => {
    const puzzle = puzzleOf("2.1");
    expect(emptyPart(puzzle, "", ["distance", " ", ""])?.message).toBe("Fill gap 2 first.");
    expect(emptyPart(puzzle, puzzle.solution)).toBeNull();
  });
  it("trusts the editor's values over the source", () => {
    const puzzle = puzzleOf("2.1");
    expect(emptyPart(puzzle, "", ["x in 1..4", "", "x"])?.message).toBe("Fill gap 2 first.");
  });
  it("lets an empty walk() run, so that rustc's error shows", () => {
    expect(emptyPart(puzzleOf("1.1"), "walk();\nturn_left();")).toBeNull();
  });
});
