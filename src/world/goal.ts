import { sameValue, TICK_LIMIT, type RunResult, type Value } from "../lang";
import type { Blocker, Frame, Goal, MapSpec, Outcome, Task } from "./types";

type Stopped = Extract<RunResult, { kind: "trace" }>["stopped"];

const BLOCKERS: Record<Blocker, string> = {
  rock: "a rock",
  crystal: "a crystal",
  ship: "the ship",
  cache: "the cache",
  mast: "the radio mast",
  crate: "the crate",
  drone: "the drone",
  edge: "the edge of the map",
};

function whatHappened(frames: Frame[], stopped: Stopped): string {
  if (stopped === "tickLimit") {
    return `Ferro stopped after ${TICK_LIMIT.toLocaleString("en-GB")} instructions.`;
  }
  if (frames.every((frame) => frame.command === null)) return "Ferro did not move.";

  const troubled = frames.find((frame) => frame.problem);
  if (troubled) return `On line ${troubled.line}, ${troubled.problem}.`;

  const blocked = [...frames].reverse().find((frame) => frame.blockedBy);
  if (blocked?.blockedBy) {
    const blocker = BLOCKERS[blocked.blockedBy];
    return `Ferro met ${blocker} on line ${blocked.line} and could not go further.`;
  }
  return "Ferro followed every line.";
}

// A run stopped by the tick limit never reaches its goal, even with Ferro on the beacon,
// because the program did not come to an end.
const UNFINISHED = " The program must come to an end to count.";

// Two values are the same if they are equal, or are the same item.
const same = (wanted: Value, given: Value | undefined) => sameValue(wanted, given);

// The problem of a label that does not name its crate's owner. Who owns a crate is known only
// when the program has ended, so this is looked at here and not while it runs.
function labelProblem({ command, args, holdings }: Frame): string | null {
  if (command !== "label") return null;
  const [item, name] = args;
  const holding = holdings.find((held) => same(held.item, item));
  // A variable inside a function is "item in tag", and its name alone is enough.
  const owner = holding?.owner.split(" in ")[0];
  return owner === undefined || owner === name
    ? null
    : `the label said "${String(name)}", but the variable that owns the crate is ${owner}`;
}

export function judge(map: MapSpec, goal: Goal, played: Frame[], stopped: Stopped): Outcome {
  const frames = played.map((frame) => {
    const problem = frame.problem ?? labelProblem(frame);
    return problem === frame.problem ? frame : { ...frame, problem };
  });
  // A panic stops the program, so its goal is never reached.
  if (stopped === "panic") {
    const line = frames.at(-1)?.line;
    const where = line === undefined ? "" : ` on line ${line}`;
    return {
      reached: false,
      message: `The program stopped${where}, because Rust could not go on there (a panic). For example, .unwrap() found no value.`,
    };
  }
  const outcome = judgeFinished(map, goal, frames, stopped);
  if (stopped !== "tickLimit" || !outcome.reached) return outcome;
  return { reached: false, message: `${whatHappened(frames, stopped)}${UNFINISHED}` };
}

function judgeFinished(map: MapSpec, goal: Goal, frames: Frame[], stopped: Stopped): Outcome {
  if (goal.kind === "all") {
    // The first goal not met says what is left.
    for (const part of goal.goals) {
      const outcome = judgeFinished(map, part, frames, stopped);
      if (!outcome.reached) return outcome;
    }
    return { reached: true };
  }
  if (goal.kind === "tasks") {
    const works = (task: Task, frame: Frame) =>
      frame.command === task.command &&
      !frame.problem &&
      (task.args ?? []).every((arg, i) => arg === null || same(arg, frame.args[i]));
    const worked = (task: Task, from: number) => {
      const { times } = task;
      if (times !== undefined && frames.filter((f) => works(task, f)).length !== times) return -1;
      return frames.findIndex((frame, index) => index >= from && works(task, frame));
    };
    let from = 0;
    const first = goal.tasks.find((task) => {
      const at = worked(task, goal.inOrder ? from : 0);
      if (at < 0) return true;
      from = at + 1;
      return false;
    });
    // Every command must work, not only the tasks' own: a crate from a failed pick_up
    // is not one Ferro holds.
    const troubled = frames.some((frame) => frame.problem);
    if (!first && !troubled) return { reached: true };
    const still = first ? ` Ferro still needs to ${first.missing}.` : "";
    return { reached: false, message: `${whatHappened(frames, stopped)}${still}` };
  }

  // A goal of reaching the beacon asks where the robot ends.
  const { beacon } = map;
  // The step's data pairs this goal with a map that has a beacon, so this is our bug.
  if (!beacon) throw new Error("The goal is to reach the beacon, but the map has none.");
  const robot = frames.at(-1)?.robot ?? map.robot;
  const away = Math.abs(beacon.x - robot.x) + Math.abs(beacon.y - robot.y);
  if (away === 0) return { reached: true };

  const distance = `The beacon is ${away} ${away === 1 ? "tile" : "tiles"} away.`;
  return { reached: false, message: `${whatHappened(frames, stopped)} ${distance}` };
}
