import { useEffect, useReducer } from "preact/hooks";
import type { Idea } from "../lang";
import type { Puzzle } from "../steps";
import { attempt, idle, playbackReducer, showing } from "./runState";

const FRAME_MS = 300;

export function usePlayback(puzzle: Puzzle, needs: Idea[] = []) {
  const [state, dispatch] = useReducer(playbackReducer, idle);

  // The only timer. A change of state clears it, and so does leaving the step.
  useEffect(() => {
    if (state.shown >= state.target) return;
    const timer = setTimeout(() => dispatch({ type: "tick" }), FRAME_MS);
    return () => clearTimeout(timer);
  }, [state]);

  return {
    showing: showing(state, puzzle.map),
    attempt: state.attempt,
    shown: state.shown,
    sliding: state.shown > 0, // nothing shown yet means the robot is at its start
    run: (source: string) => dispatch({ type: "run", attempt: attempt(source, puzzle, needs) }),
    nextLine: (source: string) =>
      dispatch({ type: "nextLine", attempt: attempt(source, puzzle, needs) }),
    reset: () => dispatch({ type: "reset" }),
  };
}
