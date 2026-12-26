// What the screen is showing of a run. No timers and no page, so it can be tested alone.
import {
  IDEA_WORDS,
  ideasIn,
  run,
  type Diagnostic,
  type Holding,
  type Idea,
  type RunResult,
} from "../lang";
import { lineGroups, type LineGroup } from "../render/playback";
import type { Puzzle } from "../steps";
import {
  judge,
  startWorld,
  type CratePlace,
  type Frame,
  type MapSpec,
  type Outcome,
  type Robot,
} from "../world";

type Rejected = Extract<RunResult, { kind: "error" | "unsupported" }>;

// One go at the player's program: either it could not run, or all that it does.
export type Attempt =
  | { kind: "rejected"; result: Rejected }
  | { kind: "program"; frames: Frame[]; groups: LineGroup[]; outcome: Outcome };

// shown counts the frames on screen so far. target is where playback waits. from is how
// many were on screen at the latest press, so that its line can be marked at once.
export type PlaybackState = {
  attempt: Attempt | null;
  shown: number;
  target: number;
  from: number;
};

export type PlaybackAction =
  | { type: "run"; attempt: Attempt }
  | { type: "nextLine"; attempt: Attempt }
  | { type: "tick" }
  | { type: "reset" };

export type Showing = {
  robot: Robot;
  crates: CratePlace[];
  holdings: Holding[]; // who owns what, and who has borrowed it
  scanning: boolean; // only while the scan's own frame is on screen
  launched: boolean; // the ship has lifted off
  line: number | null; // the line being played
  diagnostics: Diagnostic[];
  unsupported: Omit<Extract<RunResult, { kind: "unsupported" }>, "kind"> | null;
  outcome: Outcome | null; // only once playback has ended
  said: string | null; // what the frame on screen says Ferro did, if anything
};

export const idle: PlaybackState = { attempt: null, shown: 0, target: 0, from: 0 };

// needs: the step's own ideas. They are part of the goal, so a run that gets there
// without one has not reached it, and is told what is left to use.
export function attempt(source: string, puzzle: Puzzle, needs: Idea[] = []): Attempt {
  // A fresh world for every run, so a sensor gives its first value again.
  const world = startWorld(puzzle.map);
  const result = run(source, puzzle.commands, {
    host: world.host,
    ...(puzzle.cloneable ? { cloneable: puzzle.cloneable } : {}),
  });
  if (result.kind !== "trace") return { kind: "rejected", result };
  const { frames } = world;
  const judged = judge(puzzle.map, puzzle.goal, frames, result.stopped, result.why);
  const used = ideasIn(source);
  const missing = needs.find((idea) => !used.has(idea));
  const there = puzzle.goal.kind === "reachBeacon" ? "Ferro got there." : "Ferro did every task.";
  const outcome: Outcome =
    judged.reached && missing
      ? { reached: false, message: `${there} This step also asks for ${IDEA_WORDS[missing]}.` }
      : judged;
  return { kind: "program", frames, groups: lineGroups(frames), outcome };
}

// Where the first line that has not finished playing ends.
function endOfLine(groups: LineGroup[], shown: number): number {
  return groups.find((group) => group.end > shown)?.end ?? 0;
}

function nextLine(state: PlaybackState, fresh: Attempt): PlaybackState {
  const current = state.attempt;
  if (current?.kind === "program" && state.shown < current.frames.length) {
    const target = endOfLine(current.groups, state.shown);
    return target === state.target ? state : { ...state, target, from: state.shown };
  }
  const target = fresh.kind === "program" ? endOfLine(fresh.groups, 0) : 0;
  return { attempt: fresh, shown: 0, target, from: 0 };
}

// Gives back the same state when nothing changes, so the timer is left alone.
export function playbackReducer(state: PlaybackState, action: PlaybackAction): PlaybackState {
  switch (action.type) {
    case "run": {
      const target = action.attempt.kind === "program" ? action.attempt.frames.length : 0;
      return { attempt: action.attempt, shown: 0, target, from: 0 };
    }
    case "nextLine":
      return nextLine(state, action.attempt);
    case "tick":
      return state.shown < state.target ? { ...state, shown: state.shown + 1 } : state;
    case "reset":
      return state.attempt ? idle : state;
  }
}

export function showing({ attempt, shown, from }: PlaybackState, map: MapSpec): Showing {
  const nothing: Showing = {
    robot: map.robot,
    crates: (map.crates ?? []).map(() => "ground"),
    holdings: [],
    scanning: false,
    launched: false,
    line: null,
    diagnostics: [],
    unsupported: null,
    outcome: null,
    said: null,
  };
  if (!attempt) return nothing;
  if (attempt.kind === "rejected") {
    const { result } = attempt;
    return result.kind === "error"
      ? { ...nothing, diagnostics: result.diagnostics }
      : { ...nothing, unsupported: result };
  }
  // Until a press has shown a frame, the line it is about to play is the current one.
  const line = attempt.frames[Math.max(shown - 1, from)]?.line ?? null;
  const frame = attempt.frames[shown - 1];
  return {
    ...nothing,
    robot: frame?.robot ?? map.robot,
    crates: frame?.crates ?? nothing.crates,
    // A thing that was not there, such as a crate from a failed pick_up, has the id 0.
    holdings: frame?.holdings.filter(({ item }) => item.id > 0) ?? [],
    scanning: frame?.action === "scanning",
    launched: attempt.frames
      .slice(0, shown)
      .some(({ command, problem }) => command === "launch" && problem === null),
    line,
    outcome: shown === attempt.frames.length ? attempt.outcome : null,
    said: frame?.said ?? null,
  };
}
