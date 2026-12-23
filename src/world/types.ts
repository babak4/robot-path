// y grows south, x grows east.
export type Facing = "north" | "east" | "south" | "west";
export type Position = { x: number; y: number };
export type Robot = Position & { facing: Facing };
export type Tile = "grass" | "path" | "rock" | "crystal" | "ship";
export type MapSpec = { tiles: Tile[][]; robot: Robot; beacon: Position }; // tiles[y][x]

export type Blocker = "rock" | "crystal" | "ship" | "edge";
// What the map looks like after one move, turn or line. line and tick are those of the
// instruction. blockedBy is set on the frame where a walk could not go further.
export type Frame = {
  robot: Robot;
  line: number;
  tick: number;
  command: string | null; // null: a line that ran without a command
  blockedBy: Blocker | null;
};

export type Goal = { kind: "reachBeacon" };
export type Outcome = { reached: true } | { reached: false; message: string };

const TILES: Record<string, Tile> = {
  g: "grass",
  p: "path",
  r: "rock",
  c: "crystal",
  s: "ship",
};

// Builds a map from one string for each row, north first, one letter for each tile.
export function mapFromText(rows: string[], robot: Robot, beacon: Position): MapSpec {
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
  return { tiles, robot, beacon };
}
