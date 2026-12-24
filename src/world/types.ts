import type { Holding, Item, Value } from "../lang";
// y grows south, x grows east.
export type Facing = "north" | "east" | "south" | "west";
export type Position = { x: number; y: number };
export type Robot = Position & { facing: Facing };
// Ferro can cross grass, path, sand, tracks and dig marks (sand already dug). A cache (Bo's
// buried supplies) and a radio mast stand in the way, as a rock does.
export type Tile =
  "grass" | "path" | "sand" | "tracks" | "dug" | "rock" | "crystal" | "ship" | "cache" | "mast";
// tiles[y][x]. beacon is null on a map whose goal is not a place. crates and drone are
// where they start, on maps that have them. pick_up gives the crates the ids 1, 2 and so on.
export type MapSpec = {
  tiles: Tile[][];
  robot: Robot;
  beacon: Position | null;
  crates?: Position[];
  drone?: Position;
  // What a command gives, in order, with the last one repeating, such as next_beep.
  inputs?: Record<string, Value[]>; // any value, such as the text that receive gives
  // What a command gives for the first value it is given, such as the log with that name. An
  // item is given only once. For anything else an Option is None, and find_part has it so
  // that an empty list means that nothing is there.
  answers?: Record<string, Record<string, Value>>;
  // The ship of a step that ends with launch(): who must be on board, what is in the tank
  // at the start, and what it must hold.
  launch?: { crew: string[]; fuel: number; fullTank: number };
  // A command that works only on this tile or beside it. Anywhere else it has a problem.
  near?: Record<string, Position>;
  // The words of a command's said line, such as "Ferro tunes to {0}." {0}, {1} and so on
  // are what it was given, and {result} is what it gave back. A command with no words
  // here has its own, such as "Ferro looks ahead: yes.", or says it was used.
  says?: Record<string, string>;
};

export type Blocker = "rock" | "crystal" | "ship" | "cache" | "mast" | "crate" | "drone" | "edge";
// Where a crate of the map is: on the ground, carried by Ferro or held by the drone.
export type CratePlace = "ground" | "robot" | "drone";
// What the map looks like after one move, turn or line. line and tick are those of the
// instruction. blockedBy is set on the frame where a walk could not go further. problem
// says why a command did not work, such as "there was no crate beside Ferro".
export type Frame = {
  robot: Robot;
  line: number;
  tick: number;
  command: string | null; // null: a line that ran without a command
  blockedBy: Blocker | null;
  crates: CratePlace[]; // in the order of the map's crates
  // Who owns each item in the player's program, and who has borrowed it.
  holdings: Holding[];
  action: "scanning" | null;
  problem: string | null;
  // One short line about what the command did, such as "Ferro hears 2.", for a command
  // with no drawing of its own. It shows under the map.
  said: string | null;
  args: Value[]; // what the command was given, so that a task can ask for a value
  atEnd?: true; // a drop that a block or function did at its }
};

// tasks: every task's command must have worked at least once. missing says what is
// left to do, and reads on after "Ferro still needs to ".
// inOrder: each task must first work after the one before it. all: every goal at once.
// args: what the command must be given, with null for anything.
// times: exactly how often it must work, if that matters.
// after: how often another command must have worked before this one is used at all.
// atEnd: a drop that must happen at the } of a block or function.
// owner: whose the item it is given must be: "first" is the variable that owned it first,
// "another" is any other, and an item stands for the name that owned that item first.
export type Task = {
  command: string;
  args?: (Value | null)[];
  times?: number;
  after?: { command: string; times: number };
  atEnd?: true;
  owner?: "first" | "another" | Item;
  missing: string;
};
export type Goal =
  | { kind: "reachBeacon" }
  | { kind: "tasks"; tasks: Task[]; inOrder?: true }
  | { kind: "all"; goals: Goal[] };
export type Outcome = { reached: true } | { reached: false; message: string };

const TILES: Record<string, Tile> = {
  g: "grass",
  p: "path",
  d: "sand",
  t: "tracks",
  r: "rock",
  c: "crystal",
  s: "ship",
  h: "dug",
  k: "cache",
  m: "mast",
};

// Builds a map from one string for each row, north first, one letter for each tile.
export function mapFromText(
  rows: string[],
  robot: Robot,
  beacon: Position | null,
  things: { crates?: Position[]; drone?: Position } = {},
): MapSpec {
  const width = rows[0]?.length;
  const tiles = rows.map((row, y) => {
    if (row.length !== width) {
      throw new Error(`Map row ${y + 1} is ${row.length} tiles wide, but row 1 is ${width}.`);
    }
    return [...row].map((letter) => {
      const tile = TILES[letter];
      if (!tile) throw new Error(`Map row ${y + 1} has an unknown letter "${letter}".`);
      return tile;
    });
  });
  return { tiles, robot, beacon, ...things };
}
