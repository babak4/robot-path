import type { TraceEvent } from "../lang";
import type { Blocker, Facing, Frame, MapSpec, Position, Robot } from "./types";

// Clockwise, so turning right moves one place on.
const FACINGS: Facing[] = ["north", "east", "south", "west"];
const QUARTER_TURNS: Record<string, number> = { turn_right: 1, turn_left: 3 };

const MOVE_TOWARDS: Record<Facing, Position> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

function ahead({ x, y, facing }: Robot): Position {
  const move = MOVE_TOWARDS[facing];
  return { x: x + move.x, y: y + move.y };
}

function blockerAt(map: MapSpec, { x, y }: Position): Blocker | null {
  const tile = map.tiles[y]?.[x];
  if (tile === undefined) return "edge";
  return tile === "grass" || tile === "path" ? null : tile;
}

function turned(robot: Robot, quarterTurns: number): Robot {
  const index = (FACINGS.indexOf(robot.facing) + quarterTurns) % FACINGS.length;
  return { ...robot, facing: FACINGS[index] ?? robot.facing };
}

// Every event gives at least one frame: one for each tile entered or turn made, or one
// with the robot unchanged for a line that ran without a command.
export function simulate(map: MapSpec, events: TraceEvent[]): Frame[] {
  const frames: Frame[] = [];
  let robot = map.robot;

  for (const { command, args, span, tick } of events) {
    const addFrame = (blockedBy: Blocker | null = null) =>
      frames.push({ robot, line: span.line, tick, command, blockedBy });

    if (command === null) {
      addFrame();
    } else if (command === "walk") {
      const tiles = args[0];
      // The interpreter checks the arguments, so this is our bug too.
      if (typeof tiles !== "number")
        throw new Error("Robot command walk came with no number of tiles.");
      if (tiles === 0) addFrame();
      for (let walked = 0; walked < tiles; walked++) {
        const next = ahead(robot);
        const blocker = blockerAt(map, next);
        if (blocker) {
          addFrame(blocker);
          break;
        }
        robot = { ...robot, ...next };
        addFrame();
      }
    } else {
      const quarterTurns = QUARTER_TURNS[command];
      // The interpreter only lets known commands through, so this is our bug.
      if (quarterTurns === undefined) throw new Error(`Unknown robot command: ${command}`);
      robot = turned(robot, quarterTurns);
      addFrame();
    }
  }
  return frames;
}
