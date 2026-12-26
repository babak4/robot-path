import { describe, expect, it } from "vitest";
import { fromSource, toSource, valuesFrom } from "../blocks";
import { ideasIn, run } from "../lang";
import { judge, startWorld } from "../world";
import { codeSteps, nextStep, steps } from "./index";

// npm run verify:rust checks the same samples against the real rustc.
const puzzles = codeSteps.flatMap((step) =>
  [step.puzzle, step.remix].flatMap((puzzle, index) =>
    puzzle ? [{ name: index === 0 ? step.id : `${step.id} remix`, puzzle }] : [],
  ),
);

describe.each(steps)("step $id", (step) => {
  it("links to the Rust documentation", () => {
    expect(step.docsUrl).toMatch(
      // The Book, or the rustup book, which has a site of its own.
      /^https:\/\/(doc\.rust-lang\.org|rust-lang\.github\.io\/rustup)\//,
    );
  });
});

describe.each(codeSteps)("step $id", (step) => {
  it("has a briefing of at most 80 words", () => {
    expect(step.briefing.split(/\s+/).length).toBeLessThanOrEqual(80);
  });

  it("uses its own ideas in its solution and remix", () => {
    for (const puzzle of [step.puzzle, step.remix ?? step.puzzle]) {
      const used = ideasIn(puzzle.solution);
      for (const idea of step.needs ?? []) expect(used.has(idea), idea).toBe(true);
    }
  });

  it("has the data its editor needs, on the puzzle and the remix", () => {
    for (const puzzle of [step.puzzle, step.remix ?? step.puzzle]) {
      expect(puzzle.blocks !== undefined).toBe(step.mode === "blocks");
      expect(puzzle.gaps !== undefined).toBe(step.mode === "gaps");
    }
  });
});

describe.each(puzzles)("puzzle $name", ({ puzzle }) => {
  it("is solved by its solution", () => {
    // A live world, as in the game, so that sensors and inputs answer.
    const world = startWorld(puzzle.map);
    const result = run(puzzle.solution, puzzle.commands, {
      host: world.host,
      cloneable: puzzle.cloneable ?? [],
    });
    if (result.kind !== "trace") throw new Error(`The solution gave: ${result.kind}`);
    expect(judge(puzzle.map, puzzle.goal, world.frames, result.stopped)).toEqual({
      reached: true,
    });
  });

  it("can be entered with its own editor, solution and mistakes alike", () => {
    for (const source of [puzzle.solution, ...puzzle.mistakes.map((m) => m.source)]) {
      if (puzzle.blocks) {
        const nodes = fromSource(source, puzzle.blocks);
        expect(nodes && toSource(nodes, puzzle.blocks), source).toBe(source);
      }
      if (puzzle.gaps !== undefined) expect(valuesFrom(source, puzzle.gaps), source).not.toBeNull();
    }
  });

  it("has at least 3 mistakes", () => {
    expect(puzzle.mistakes.length).toBeGreaterThanOrEqual(3);
  });

  it.each(puzzle.mistakes)("gives $code on line $line for $source", ({ source, code, line }) => {
    const result = run(source, puzzle.commands, { cloneable: puzzle.cloneable ?? [] });
    if (result.kind !== "error") throw new Error(`The mistake gave: ${result.kind}`);
    const [first] = result.diagnostics;
    expect({ code: first?.code, line: first?.span.line }).toEqual({ code, line });
  });

  // The words for the player. Each was read beside its program when the snapshot was made, so
  // read a changed one before it is accepted.
  it("explains each mistake in plain words", () => {
    const words = puzzle.mistakes.map(({ source }) => {
      const result = run(source, puzzle.commands, { cloneable: puzzle.cloneable ?? [] });
      return result.kind === "error" ? result.diagnostics[0]?.plain : result.kind;
    });
    expect(words).toMatchSnapshot();
  });
});

describe("steps", () => {
  it("has step 0 first, so a new player starts there", () => {
    expect(steps[0]?.id).toBe("0");
  });

  it("has the steps in order", () => {
    expect(steps.map((step) => step.id)).toEqual([
      "0",
      "1.1",
      "1.2",
      "1.3",
      "1.4",
      "1.5",
      "1.6",
      "2.1",
      "2.2",
      "2.3",
      "2.4",
      "2.5",
      "2.6",
      "3.1",
      "3.2",
      "3.3",
      "3.4",
      "3.5",
      "3.6",
      "4.1",
      "4.2",
      "4.3",
      "4.4",
      "4.5",
      "4.6",
      "5.1",
      "5.2",
      "5.3",
      "5.4",
      "5.5",
      "5.6",
      "6.1",
      "6.2",
      "6.3",
      "6.4",
      "6.5",
      "6.6",
      "7.1",
      "7.2",
      "7.3",
      "7.4",
    ]);
  });

  it("gives the next step, or null after the last one or for an unknown id", () => {
    steps.forEach((step, index) => expect(nextStep(step.id)).toBe(steps[index + 1] ?? null));
    expect(nextStep("9.9")).toBeNull();
  });
});
