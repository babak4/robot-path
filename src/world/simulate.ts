import type { Host, Item, TraceArg, TraceEvent } from "../lang";
import type { Blocker, CratePlace, Facing, Frame, MapSpec, Position, Robot, Tile } from "./types";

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

const same = (a: Position | undefined, b: Position) => a?.x === b.x && a.y === b.y;

// One of the four tiles that share a side with Ferro's.
function beside(robot: Position, place: Position | undefined): boolean {
  return place !== undefined && Math.abs(robot.x - place.x) + Math.abs(robot.y - place.y) === 1;
}

const CROSSABLE = new Set<Tile>(["grass", "path", "sand", "tracks", "dug"]);

function blockerAt(map: MapSpec, crates: CratePlace[], at: Position): Blocker | null {
  if (crates.some((place, index) => place === "ground" && same(map.crates?.[index], at))) {
    return "crate";
  }
  if (same(map.drone, at)) return "drone";
  const tile = map.tiles[at.y]?.[at.x];
  if (tile === undefined) return "edge";
  return CROSSABLE.has(tile) ? null : (tile as Blocker);
}

function turned(robot: Robot, quarterTurns: number): Robot {
  const index = (FACINGS.indexOf(robot.facing) + quarterTurns) % FACINGS.length;
  return { ...robot, facing: FACINGS[index] ?? robot.facing };
}

const NO_CRATE = "there was no crate beside Ferro";

const moved = (crates: CratePlace[], index: number, to: CratePlace) =>
  crates.map((place, at) => (at === index ? to : place));

// What the crate commands do. Each gives where the crates are afterwards, or a problem.
// result is the crate that pick_up gives. A crate that was not there has the id 0.
function handle(
  command: string,
  item: TraceArg | undefined,
  map: MapSpec,
  robot: Robot,
  crates: CratePlace[],
): { crates: CratePlace[]; action?: "scanning"; problem?: string; result?: Item } | null {
  const carrying = crates.includes("robot");
  // The crate that the command was given, by its id.
  const index = typeof item === "object" && "id" in item ? item.id - 1 : -1;
  if (command === "pick_up") {
    const near = crates.findIndex(
      (place, at) => place === "ground" && beside(robot, map.crates?.[at]),
    );
    if (near >= 0) {
      return { crates: moved(crates, near, "robot"), result: { type: "Crate", id: near + 1 } };
    }
    const problem = carrying ? "Ferro was already carrying the crate" : NO_CRATE;
    return { crates, problem, result: { type: "Crate", id: 0 } };
  }
  if (command === "scan" && map.crates) {
    if (crates[index] === "robot") return { crates, action: "scanning" };
    return { crates, problem: NO_CRATE };
  }
  if (command === "give_to_drone" && map.drone) {
    if (!beside(robot, map.drone)) return { crates, problem: "there was no drone beside Ferro" };
    if (crates[index] !== "robot") return { crates, problem: "Ferro was not carrying the crate" };
    return { crates: moved(crates, index, "drone") };
  }
  return null;
}

// A world that plays a program as it runs. host is given each event as it happens, adds
// its frames, and answers what the command gives back, such as what a sensor sees.
export type World = { frames: Frame[]; host: Host };

// Sensors look at the tile ahead of Ferro.
const SENSORS: Record<string, (tile: Tile | undefined) => boolean> = {
  rock_ahead: (tile) => tile === "rock",
  tracks_ahead: (tile) => tile === "tracks",
};

// A command's said line from the map's words for it, or from fallback.
function sayFor(
  map: MapSpec,
  command: string,
  args: TraceArg[],
  result: TraceArg | null,
  fallback: string | null,
): string | null {
  const words = map.says?.[command];
  if (words === undefined) return fallback;
  // A tuple or array shows its values with commas between, such as "4, 3".
  const show = (value: TraceArg | null | undefined): string =>
    typeof value === "object" && value !== null
      ? "list" in value
        ? value.list.map(show).join(", ")
        : "the item"
      : String(value ?? "nothing");
  return words.replace(/\{(\d+|result)\}/g, (_, key: string) =>
    show(key === "result" ? result : args[Number(key)]),
  );
}

export function startWorld(map: MapSpec): World {
  const frames: Frame[] = [];
  let robot = map.robot;
  let crates: CratePlace[] = (map.crates ?? []).map(() => "ground");
  const given: Record<string, number> = {}; // how many of each command's inputs are used

  const host: Host = ({ command, args, span, tick, holdings }) => {
    const addFrame = (
      blockedBy: Blocker | null = null,
      action: "scanning" | null = null,
      problem: string | null = null,
      said: string | null = null,
    ) =>
      frames.push({
        robot,
        line: span.line,
        tick,
        command,
        blockedBy,
        crates,
        holdings,
        action,
        problem,
        said,
        args,
      });

    const place = command === null ? undefined : map.near?.[command];
    if (command !== null && place && !same(robot, place) && !beside(robot, place)) {
      addFrame(null, null, `Ferro was too far away to use ${command}`);
      return null;
    }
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
        const blocker = blockerAt(map, crates, next);
        if (blocker) {
          addFrame(blocker);
          break;
        }
        robot = { ...robot, ...next };
        addFrame();
      }
    } else if (SENSORS[command]) {
      const next = ahead(robot);
      const seen = SENSORS[command](map.tiles[next.y]?.[next.x]);
      const said = sayFor(map, command, args, seen, `Ferro looks ahead: ${seen ? "yes" : "no"}.`);
      addFrame(null, null, null, said);
      return seen;
    } else if (map.inputs?.[command]) {
      // What the command gives, in order, with the last one repeating.
      const inputs = map.inputs[command];
      const used = given[command] ?? 0;
      given[command] = used + 1;
      const value = inputs[Math.min(used, inputs.length - 1)] ?? null;
      const said = sayFor(
        map,
        command,
        args,
        value,
        `Ferro gets ${String(value)} from ${command}.`,
      );
      addFrame(null, null, null, said);
      return value;
    } else {
      const handled = handle(command, args[0], map, robot, crates);
      if (handled) {
        crates = handled.crates;
        addFrame(null, handled.action ?? null, handled.problem ?? null);
        return handled.result ?? null;
      }
      const quarterTurns = QUARTER_TURNS[command];
      if (quarterTurns !== undefined) {
        robot = turned(robot, quarterTurns);
        addFrame();
      } else {
        // Any other command a step declares, such as tune or show_battery. The map has
        // nothing to draw for it, so its said line shows it was used.
        addFrame(null, null, null, sayFor(map, command, args, null, `Ferro uses ${command}.`));
      }
    }
    return null;
  };
  return { frames, host };
}

// Every event gives at least one frame: one for each tile entered or turn made, or one
// with the robot unchanged for a line that ran without a command or a crate command.
export function simulate(map: MapSpec, events: TraceEvent[]): Frame[] {
  const world = startWorld(map);
  for (const event of events) world.host(event);
  return world.frames;
}
