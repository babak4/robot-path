import { describe, expect, it } from "vitest";
import { codeSteps } from "../steps";
import { emptyPart } from "./emptyGap";
import { emptyInner, ifPuzzle } from "./emptySlotFixture";

const puzzleOf = (id: string) => {
  const step = codeSteps.find((s) => s.id === id);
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
  it("names the first block, counted down the program, with a slot to fill", () => {
    expect(emptyPart(ifPuzzle, emptyInner)).toEqual({
      message: "Fill the empty space in block 3 first.",
      selector: '[data-block-number="3"] > div > .block-row [data-slot="test"]',
    });
    const filled = emptyInner.replace("  if  {", "  if near {");
    expect(emptyPart(ifPuzzle, filled)?.message).toBe("Fill the empty space in block 5 first.");
    expect(emptyPart(ifPuzzle, filled.replaceAll("if  {", "if x {"))).toBeNull();
  });
  it("lets an empty walk() run, so that rustc's error shows", () => {
    expect(emptyPart(puzzleOf("1.1"), "walk();\nturn_left();")).toBeNull();
  });
});
