import { TICK_LIMIT, type RunResult } from "../lang";
import type { Blocker, Frame, Goal, MapSpec, Outcome } from "./types";

type Stopped = Extract<RunResult, { kind: "trace" }>["stopped"];

const BLOCKERS: Record<Blocker, string> = {
  rock: "a rock",
  crystal: "a crystal",
  ship: "the ship",
  edge: "the edge of the map",
};

function whatHappened(frames: Frame[], stopped: Stopped): string {
  if (stopped === "tickLimit") {
    return `Ferro stopped after ${TICK_LIMIT.toLocaleString("en-GB")} instructions.`;
  }
  if (frames.every((frame) => frame.command === null)) return "Ferro did not move.";

  const blocked = [...frames].reverse().find((frame) => frame.blockedBy);
  if (blocked?.blockedBy) {
    const blocker = BLOCKERS[blocked.blockedBy];
    return `Ferro met ${blocker} on line ${blocked.line} and could not go further.`;
  }
  return "Ferro followed every line.";
}

export function judge(map: MapSpec, goal: Goal, frames: Frame[], stopped: Stopped): Outcome {
  // reachBeacon is the only kind of goal so far. It asks where the robot ends.
  const robot = frames.at(-1)?.robot ?? map.robot;
  const away = Math.abs(map.beacon.x - robot.x) + Math.abs(map.beacon.y - robot.y);
  if (away === 0) return { reached: true };

  const distance = `The beacon is ${away} ${away === 1 ? "tile" : "tiles"} away.`;
  return { reached: false, message: `${whatHappened(frames, stopped)} ${distance}` };
}
