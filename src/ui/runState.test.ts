import { describe, expect, it } from "vitest";
import { step11 } from "../steps/step-1-1";
import { step43 } from "../steps/step-4-3";
import { command } from "../lang";
import type { Puzzle } from "../steps";
import { attempt, idle, playbackReducer, showing, type PlaybackState } from "./runState";

const puzzle = step11.puzzle;
const solution = attempt(puzzle.solution, puzzle);

const run = (state: PlaybackState, source = puzzle.solution) =>
  playbackReducer(state, { type: "run", attempt: attempt(source, puzzle) });
const nextLine = (state: PlaybackState, source = puzzle.solution) =>
  playbackReducer(state, { type: "nextLine", attempt: attempt(source, puzzle) });
const tick = (state: PlaybackState) => playbackReducer(state, { type: "tick" });

// Ticks until the timer would have nothing left to do.
function playOut(state: PlaybackState): PlaybackState {
  let now = state;
  for (let next = tick(now); next !== now; next = tick(now)) now = next;
  return now;
}

const at = (x: number, y: number, facing: string) => ({ x, y, facing });

describe("attempt", () => {
  it("turns a program into frames, line groups and an outcome", () => {
    expect(solution).toMatchObject({ kind: "program", outcome: { reached: true } });
    if (solution.kind !== "program") return;
    expect(solution.frames).toHaveLength(9);
    expect(solution.groups.map((group) => group.end)).toEqual([2, 3, 9]);
  });

  it("keeps errors and unsupported code as they are", () => {
    expect(attempt("turnleft();", puzzle)).toMatchObject({
      kind: "rejected",
      result: { kind: "error" },
    });
    expect(attempt("struct A;", puzzle)).toMatchObject({
      kind: "rejected",
      result: { kind: "unsupported" },
    });
  });
});

describe("Run", () => {
  it("starts with the robot at its start and nothing to say", () => {
    expect(showing(idle, puzzle.map)).toEqual({
      robot: puzzle.map.robot,
      crates: [],
      holdings: [],
      scanning: false,
      launched: false,
      line: null,
      diagnostics: [],
      unsupported: null,
      outcome: null,
      said: null,
    });
    expect(tick(idle)).toBe(idle);
  });

  it("highlights the first line before the first frame", () => {
    const shown = showing(run(idle), puzzle.map);
    expect(shown.robot).toEqual(puzzle.map.robot);
    expect(shown.line).toBe(1);
    expect(shown.outcome).toBeNull();
  });

  it("plays one frame for each tick, then gives the outcome", () => {
    let state = tick(run(idle));
    expect(showing(state, puzzle.map).robot).toEqual(at(1, 3, "south"));
    for (let i = 0; i < 7; i++) state = tick(state);
    expect(showing(state, puzzle.map).outcome).toBeNull();
    state = tick(state);
    expect(showing(state, puzzle.map)).toMatchObject({
      robot: at(7, 4, "east"),
      line: 3,
      outcome: { reached: true },
    });
    expect(tick(state)).toBe(state);
  });

  it("starts from the beginning every time", () => {
    const again = run(playOut(run(idle)));
    expect(showing(again, puzzle.map)).toMatchObject({ robot: puzzle.map.robot, outcome: null });
  });

  it("shows errors at once and moves nothing", () => {
    const state = run(playOut(run(idle)), "walk();");
    expect(showing(state, puzzle.map)).toMatchObject({ robot: puzzle.map.robot, line: null });
    expect(showing(state, puzzle.map).diagnostics.map((d) => d.code)).toEqual(["E0061"]);
    expect(tick(state)).toBe(state);
  });

  it("shows unsupported code at once", () => {
    const state = run(idle, "struct A;");
    expect(showing(state, puzzle.map).unsupported?.what).toBe("a struct with no named fields");
  });

  it("gives the outcome of an empty program at once", () => {
    expect(showing(run(idle, ""), puzzle.map)).toMatchObject({
      line: null,
      outcome: { reached: false, message: "Ferro did not move. The beacon is 8 tiles away." },
    });
  });
});

describe("Next line", () => {
  it("plays one line group, then waits", () => {
    let state = playOut(nextLine(idle));
    expect(showing(state, puzzle.map)).toMatchObject({
      robot: at(1, 4, "south"),
      line: 1,
      outcome: null,
    });
    state = playOut(nextLine(state));
    expect(showing(state, puzzle.map)).toMatchObject({ robot: at(1, 4, "east"), line: 2 });
    state = playOut(nextLine(state));
    expect(showing(state, puzzle.map)).toMatchObject({
      robot: at(7, 4, "east"),
      line: 3,
      outcome: { reached: true },
    });
  });

  it("highlights the new line at once on every press, before the robot moves", () => {
    let state = idle;
    for (const line of [1, 2, 3, 1, 2]) {
      const before = showing(state, puzzle.map).robot;
      state = nextLine(state);
      const shown = showing(state, puzzle.map);
      expect(shown.line).toBe(line);
      // A new go at the program puts the robot back at its start.
      if (state.shown > 0) expect(shown.robot).toEqual(before);
      state = playOut(state);
      expect(showing(state, puzzle.map).line).toBe(line);
    }
  });

  it("highlights the next line at once when a Run has just finished a line", () => {
    const state = nextLine(tick(tick(run(idle))));
    expect(showing(state, puzzle.map)).toMatchObject({ robot: at(1, 4, "south"), line: 2 });
  });

  it("starts again from the beginning after the last group", () => {
    const done = playOut(run(idle));
    const again = nextLine(done);
    expect(showing(again, puzzle.map)).toMatchObject({
      robot: puzzle.map.robot,
      line: 1,
      outcome: null,
    });
    expect(showing(playOut(again), puzzle.map).robot).toEqual(at(1, 4, "south"));
  });

  it("stops a Run at the end of the line being played", () => {
    const state = playOut(nextLine(tick(run(idle))));
    expect(showing(state, puzzle.map)).toMatchObject({ robot: at(1, 4, "south"), outcome: null });
  });

  it("changes nothing when pressed again while the same line plays", () => {
    const state = tick(nextLine(idle));
    expect(nextLine(state)).toBe(state);
  });

  it("lets Run start again from a pause", () => {
    const state = run(playOut(nextLine(idle)));
    expect(showing(state, puzzle.map).robot).toEqual(puzzle.map.robot);
    expect(showing(playOut(state), puzzle.map).outcome).toEqual({ reached: true });
  });

  it("shows errors at once", () => {
    const state = nextLine(idle, "turnleft();");
    expect(showing(state, puzzle.map).diagnostics).toHaveLength(1);
  });
});

describe("reset", () => {
  it("goes back to the start and clears everything", () => {
    const state = playbackReducer(tick(run(idle)), { type: "reset" });
    expect(state).toEqual(idle);
    expect(playbackReducer(idle, { type: "reset" })).toBe(idle);
  });
});

describe("a step with a crate", () => {
  const crates = step43.puzzle;

  it("shows the crate on the ground, carried, then held by the drone", () => {
    const played = attempt(crates.solution, crates);
    if (played.kind !== "program") throw new Error("expected a program");
    let state = playbackReducer(idle, { type: "run", attempt: played });
    expect(showing(state, crates.map).crates).toEqual(["ground"]);
    const seen: string[] = [];
    for (let next = tick(state); next !== state; next = tick(state)) {
      state = next;
      const now = showing(state, crates.map);
      seen.push(`${now.crates.join()}${now.scanning ? " scanning" : ""}`);
    }
    expect(seen[0]).toBe("robot");
    expect(seen[1]).toBe("robot scanning");
    expect(seen.at(-1)).toBe("drone");
    expect(showing(state, crates.map).outcome).toEqual({ reached: true });
  });
});

describe("a step's own ideas", () => {
  const outcomeOf = (source: string, needs: Parameters<typeof attempt>[2]) => {
    const tried = attempt(source, puzzle, needs);
    return tried.kind === "program" ? tried.outcome : null;
  };

  it("is reached when the solution uses them", () => {
    expect(outcomeOf(puzzle.solution, ["let"])).toEqual({
      reached: false,
      message: "Ferro got there. This step also asks for a variable made with let.",
    });
    const withLet = "let far = 6;\nwalk(2);\nturn_left();\nwalk(far);";
    expect(outcomeOf(withLet, ["let"])).toEqual({ reached: true });
  });

  it("names what is left in a goal of tasks", () => {
    const tasks = step43.puzzle;
    const tried = attempt(tasks.solution, tasks, ["mutRef"]);
    expect(tried.kind === "program" && tried.outcome).toEqual({
      reached: false,
      message: "Ferro did every task. This step also asks for a borrow that can change, with &mut.",
    });
  });

  it("says nothing of ideas when the goal is not met", () => {
    expect(outcomeOf("walk(2);", ["for"])).toEqual({
      reached: false,
      message: "Ferro followed every line. The beacon is 6 tiles away.",
    });
  });
});

describe("a command with inputs", () => {
  // next_beep gives 1, then 2, and 2 again after that.
  const beeps: Puzzle = {
    ...puzzle,
    commands: [...puzzle.commands, command("fn next_beep() -> u32")],
    map: { ...puzzle.map, inputs: { next_beep: [1, 2] } },
  };
  const source = "walk(next_beep());\nturn_left();\nwalk(next_beep());";
  const runBeeps = (state: PlaybackState) =>
    playbackReducer(state, { type: "run", attempt: attempt(source, beeps) });
  const nextBeepLine = (state: PlaybackState) =>
    playbackReducer(state, { type: "nextLine", attempt: attempt(source, beeps) });
  const reset = (state: PlaybackState) => playbackReducer(state, { type: "reset" });
  // Everything Ferro is said to do, frame by frame, in what playback holds.
  const saidAll = (state: PlaybackState) =>
    state.attempt?.kind === "program"
      ? state.attempt.frames.flatMap((frame) => (frame.said ? [frame.said] : []))
      : [];
  const first = ["Ferro gets 1 from next_beep.", "Ferro gets 2 from next_beep."];

  it("gives its first value again when Run is pressed during playback", () => {
    let state = runBeeps(idle);
    expect(saidAll(state)).toEqual(first);
    state = tick(tick(state));
    expect(showing(state, beeps.map).said).toBeNull(); // the walk after the first beep
    state = runBeeps(state);
    expect(state.shown).toBe(0);
    expect(saidAll(state)).toEqual(first);
    expect(showing(tick(state), beeps.map).said).toBe("Ferro gets 1 from next_beep.");
  });

  it("gives its first value again after an edit during playback, which resets it", () => {
    let state = tick(runBeeps(idle));
    expect(showing(state, beeps.map).said).toBe("Ferro gets 1 from next_beep.");
    state = reset(state); // what the screen does on every edit
    expect(state).toBe(idle);
    state = runBeeps(state);
    expect(saidAll(state)).toEqual(first);
    expect(showing(tick(state), beeps.map).said).toBe("Ferro gets 1 from next_beep.");
  });

  it("gives its first value again when Run follows Next line", () => {
    let state = playOut(nextBeepLine(idle));
    expect(state.shown).toBeGreaterThan(0);
    state = runBeeps(state);
    expect(saidAll(state)).toEqual(first);
    expect(showing(tick(state), beeps.map).said).toBe("Ferro gets 1 from next_beep.");
  });
});
