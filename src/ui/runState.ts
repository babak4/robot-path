// What the screen is showing of a run. No timers and no page, so it can be tested alone.
import { run, type Diagnostic, type RunResult, type Span } from "../lang";
import { lineGroups, type LineGroup } from "../render/playback";
import type { Puzzle } from "../steps";
import { judge, simulate, type Frame, type MapSpec, type Outcome, type Robot } from "../world";

type Rejected = Extract<RunResult, { kind: "error" | "unsupported" }>;

// One go at the player's program: either it could not run, or all that it does.
export type Attempt =
  | { kind: "rejected"; result: Rejected }
  | { kind: "program"; frames: Frame[]; groups: LineGroup[]; outcome: Outcome };

// shown counts the frames on screen so far. target is where playback waits.
export type PlaybackState = { attempt: Attempt | null; shown: number; target: number };

export type PlaybackAction =
  | { type: "run"; attempt: Attempt }
  | { type: "nextLine"; attempt: Attempt }
  | { type: "tick" }
  | { type: "reset" };

export type Showing = {
  robot: Robot;
  line: number | null; // the line being played
  diagnostics: Diagnostic[];
  unsupported: { span: Span; what: string } | null;
  outcome: Outcome | null; // only once playback has ended
};

export const idle: PlaybackState = { attempt: null, shown: 0, target: 0 };

export function attempt(source: string, puzzle: Puzzle): Attempt {
  const result = run(source, puzzle.commands);
  if (result.kind !== "trace") return { kind: "rejected", result };
  const frames = simulate(puzzle.map, result.events);
  const outcome = judge(puzzle.map, puzzle.goal, frames, result.stopped);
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
    return target === state.target ? state : { ...state, target };
  }
  const target = fresh.kind === "program" ? endOfLine(fresh.groups, 0) : 0;
  return { attempt: fresh, shown: 0, target };
}

// Gives back the same state when nothing changes, so the timer is left alone.
export function playbackReducer(state: PlaybackState, action: PlaybackAction): PlaybackState {
  switch (action.type) {
    case "run": {
      const target = action.attempt.kind === "program" ? action.attempt.frames.length : 0;
      return { attempt: action.attempt, shown: 0, target };
    }
    case "nextLine":
      return nextLine(state, action.attempt);
    case "tick":
      return state.shown < state.target ? { ...state, shown: state.shown + 1 } : state;
    case "reset":
      return state.attempt ? idle : state;
  }
}

export function showing({ attempt, shown }: PlaybackState, map: MapSpec): Showing {
  const nothing: Showing = {
    robot: map.robot,
    line: null,
    diagnostics: [],
    unsupported: null,
    outcome: null,
  };
  if (!attempt) return nothing;
  if (attempt.kind === "rejected") {
    const { result } = attempt;
    return result.kind === "error"
      ? { ...nothing, diagnostics: result.diagnostics }
      : { ...nothing, unsupported: { span: result.span, what: result.what } };
  }
  // Before the first frame, the line about to be played is the current one.
  const frame = attempt.frames[Math.max(shown, 1) - 1];
  return {
    ...nothing,
    robot: shown > 0 && frame ? frame.robot : map.robot,
    line: frame?.line ?? null,
    outcome: shown === attempt.frames.length ? attempt.outcome : null,
  };
}
