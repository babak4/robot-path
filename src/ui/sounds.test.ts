import { describe, expect, it } from "vitest";
import { codeSteps } from "../steps";
import { attempt } from "./runState";
import { soundFor } from "./sounds";

const puzzle = codeSteps[0]?.puzzle;
if (!puzzle) throw new Error("There is no first step.");

const sounds = (source: string, finishesLevel = false) => {
  const made = attempt(source, puzzle);
  const count = made.kind === "program" ? made.frames.length : 0;
  return Array.from({ length: count + 1 }, (_, shown) =>
    soundFor({ attempt: made, shown }, puzzle.map.robot, finishesLevel),
  );
};

describe("soundFor", () => {
  it("is silent before anything has run", () => {
    expect(soundFor({ attempt: null, shown: 0 }, puzzle.map.robot, false)).toBeNull();
  });
  it("gives a step for each tile, a turn for each turn, and the result at the end", () => {
    const heard = sounds(puzzle.solution);
    expect(heard[0]).toBeNull();
    expect(new Set(heard.slice(1, -1))).toEqual(new Set(["step", "turn"]));
    expect(heard.at(-1)).toBe("success");
  });
  it("marks the end of a level", () => {
    expect(sounds(puzzle.solution, true).at(-1)).toBe("level");
  });
  it("gives an error for code that is wrong, and for a goal that is missed", () => {
    expect(sounds("walk(2)\nwalk(1);")).toEqual(["error"]);
    expect(sounds("turn_left();")).toEqual([null, "error"]);
  });
});
