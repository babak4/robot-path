import type { JSX } from "preact";
import type { Holding } from "../lang";
import { borrowWords, itemName } from "../world";
import type { CratePlace, MapSpec, Position, Robot, Tile } from "../world";
import { seeThrough, type Kind, type Thing } from "./cover";
import { drawOrder, groundCentre, tileTop } from "./iso";
import { HeldItems, Tethers } from "./Tethers";
import {
  LIFT,
  Backdrop,
  Beacon,
  Cache,
  CarriedCrate,
  carriedAt,
  CRATE_SIDE,
  Crystal,
  Drone,
  DRONE_CRATE,
  GROUND_CRATE,
  GroundCrate,
  RadioMast,
  ReachedBadge,
  ReachedGlow,
  Rock,
  RobotSprite,
  ScanRing,
  Ship,
  TileBlock,
  Underside,
} from "./sprites";

const onGround = (map: MapSpec): CratePlace[] => (map.crates ?? []).map(() => "ground");

// The picture's text for someone who cannot see it. Columns and rows count from 1.
export function describeMap(
  map: MapSpec,
  robot: Robot,
  reached = false,
  crates = onGround(map),
  holdings: Holding[] = [],
  launched = false,
): string {
  const place = ({ x, y }: Position) => `column ${x + 1}, row ${y + 1}`;
  const parts = launched
    ? ["Map: the Wren is in the air, with Ferro on board."]
    : [`Map: Ferro is at ${place(robot)}, facing ${robot.facing}.`];
  const named = (index: number) => (crates.length > 1 ? `crate ${index + 1}` : "the crate");
  const held = (by: CratePlace) =>
    crates.flatMap((where, index) => (where === by ? [named(index)] : [])).join(" and ");
  if (held("robot")) parts.push(`Ferro is carrying ${held("robot")}.`);
  map.crates?.forEach((at, index) => {
    if (crates[index] !== "ground") return;
    const name = named(index);
    parts.push(`${name.charAt(0).toUpperCase()}${name.slice(1)} is at ${place(at)}.`);
  });
  if (map.drone) {
    const holding = held("drone") ? `, holding ${held("drone")}` : "";
    parts.push(`The drone is at ${place(map.drone)}${holding}.`);
  }
  for (const holding of holdings) {
    const lent = borrowWords(holding);
    const borrowed = lent ? `, and is borrowed by ${lent}` : "";
    parts.push(`${itemName(holding, map)} belongs to ${holding.owner}${borrowed}.`);
  }
  const tilesOf = (wanted: Tile) =>
    map.tiles.flatMap((row, y) => row.flatMap((tile, x) => (tile === wanted ? [{ x, y }] : [])));
  for (const at of tilesOf("cache")) parts.push(`The cache is at ${place(at)}.`);
  for (const at of tilesOf("mast")) parts.push(`The radio mast is at ${place(at)}.`);
  if (map.beacon) parts.push(`The beacon is at ${place(map.beacon)}.`);
  if (reached) parts.push(map.beacon ? "Ferro has reached the beacon." : "Ferro has done it.");
  return parts.join(" ");
}

// Off the map counts as grass.
function tileAt(map: MapSpec, { x, y }: Position): Tile {
  return map.tiles[y]?.[x] ?? "grass";
}

const sandy = (tile: Tile | undefined) => tile === "sand" || tile === "tracks" || tile === "dug";
const grassy = (tile: Tile | undefined) => tile === "grass" || tile === "path";

// Things that stand on a tile, with the ground under them chosen from the tiles beside.
const STANDING = new Set<Tile>(["rock", "crystal", "cache", "mast"]);

// The ground drawn under a tile. A rock, a crystal, a cache or a mast stands on sand when more of the
// tiles beside it are sand than grass, so that rocks in the dunes do not sit on grass.
// Tracks run along the map's x unless only the tiles north or south of them are tracks.
function ground(map: MapSpec, x: number, y: number): { tile: Tile; along?: "x" | "y" } {
  const tile = tileAt(map, { x, y });
  const beside = [
    map.tiles[y]?.[x - 1],
    map.tiles[y]?.[x + 1],
    map.tiles[y - 1]?.[x],
    map.tiles[y + 1]?.[x],
  ];
  if (STANDING.has(tile)) {
    const sand = beside.filter(sandy).length;
    return { tile: sand > beside.filter(grassy).length ? "sand" : "grass" };
  }
  if (tile === "tracks") {
    const [west, east, north, south] = beside.map((t) => t === "tracks");
    return { tile, along: !west && !east && (north || south) ? "y" : "x" };
  }
  return { tile };
}

// Something standing on the ground. at decides what it is drawn in front of.
type Standing = Thing & { at: Position; key: string; shape: JSX.Element };

function Placed({ thing, faint }: { thing: Standing; faint: boolean }) {
  const { kind, spot, shape } = thing;
  return (
    <g
      class="standing"
      data-object={kind}
      data-see-through={faint ? "" : undefined}
      opacity={faint ? 0.6 : undefined}
      transform={`translate(${spot.x} ${spot.y})`}
    >
      {shape}
    </g>
  );
}

const SCENERY: Partial<Record<Tile, { kind: Kind; shape: JSX.Element }>> = {
  rock: { kind: "rock", shape: <Rock /> },
  crystal: { kind: "crystal", shape: <Crystal /> },
  cache: { kind: "cache", shape: <Cache /> },
  mast: { kind: "mast", shape: <RadioMast /> },
};

function standingOn(map: MapSpec, crates: CratePlace[], launched: boolean): Standing[] {
  const isShip = (x: number, y: number) => map.tiles[y]?.[x] === "ship";
  const onTile = (at: Position, tile: Tile): Standing[] => {
    const key = `${tile}-${at.x}-${at.y}`;
    const scenery = SCENERY[tile];
    if (scenery) return [{ at, key, ...scenery, spot: groundCentre(at, tile) }];
    // One ship covers a 2 by 2 block, so only its first tile draws it.
    if (tile === "ship" && !isShip(at.x - 1, at.y) && !isShip(at.x, at.y - 1)) {
      // Sorted as the middle of its block: behind all that is south or east of it.
      const middle = { x: at.x + 1, y: at.y };
      const shape = <Ship launched={launched} />;
      return [{ at: middle, key, kind: "ship", shape, spot: tileTop(at) }];
    }
    return [];
  };
  const scenery = map.tiles.flatMap((row, y) => row.flatMap((tile, x) => onTile({ x, y }, tile)));
  const things: Standing[] = [];
  const add = (key: string, kind: Kind, at: Position, shape: JSX.Element) =>
    things.push({ at, key, kind, shape, spot: groundCentre(at, tileAt(map, at)) });
  if (map.beacon) add("beacon", "beacon", map.beacon, <Beacon />);
  map.crates?.forEach((at, index) => {
    if (crates[index] === "ground") add(`crate-${index}`, "crate", at, <GroundCrate />);
  });
  if (map.drone) {
    add("drone", "drone", map.drone, <Drone holding={crates.includes("drone")} />);
  }
  return [...scenery, ...things];
}

// The things that hide Ferro, the path, the goal or an item from the player.
// Once the ship has lifted off, neither it nor Ferro is on the ground any more.
function hiding(
  map: MapSpec,
  standing: Standing[],
  robot: Robot,
  launched: boolean,
): Set<Standing> {
  const way = map.tiles.flatMap((row, y) =>
    row.flatMap((tile, x) => {
      const at = { x, y };
      const spot = groundCentre(at, tile);
      return tile === "path" || tile === "tracks" ? [{ kind: "path" as const, at, spot }] : [];
    }),
  );
  const ferro = {
    kind: "robot" as const,
    at: robot,
    spot: groundCentre(robot, tileAt(map, robot)),
  };
  const all: (Thing & { at: Position })[] = launched
    ? [...way, ...standing.filter(({ kind }) => kind !== "ship")]
    : [...way, ...standing, ferro];
  const sorted = drawOrder(all.map(({ at }) => at)).flatMap((index) => all[index] ?? []);
  const found = seeThrough(sorted);
  return new Set(standing.filter((thing) => found.has(sorted.indexOf(thing))));
}

// The ids of the crates that Ferro carries, the lowest one first.
const carriedIds = (crates: CratePlace[]) =>
  crates.flatMap((where, index) => (where === "robot" ? [index + 1] : []));

// Where a line to a crate of the map ends: on the crate, wherever it is now. spot is the
// middle of Ferro's tile. Null for anything that is not one of the map's crates.
function crateEnd(
  map: MapSpec,
  crates: CratePlace[],
  spot: Position,
  { item }: Holding,
): Position | null {
  const at = map.crates?.[item.id - 1];
  if (item.type !== "Crate" || !at) return null;
  const onCrate = (tile: Position, foot: Position, scale = 1) => ({
    x: tile.x + foot.x + CRATE_SIDE.x * scale,
    y: tile.y + foot.y + CRATE_SIDE.y * scale,
  });
  const where = crates[item.id - 1];
  if (where === "robot") {
    const foot = carriedAt(carriedIds(crates).indexOf(item.id));
    return onCrate(spot, foot, foot.scale);
  }
  if (where === "drone") {
    return map.drone ? onCrate(groundCentre(map.drone, tileAt(map, map.drone)), DRONE_CRATE) : null;
  }
  return onCrate(groundCentre(at, tileAt(map, at)), GROUND_CRATE);
}

type Props = {
  map: MapSpec;
  robot: Robot;
  sliding?: boolean; // false when the robot is put back, so that it does not glide there
  reached?: boolean; // the run is over and the goal is met
  crates?: CratePlace[]; // where the map's crates are now
  holdings?: Holding[]; // drawn as what Ferro holds, with a line to whoever borrows it
  scanning?: boolean;
  launched?: boolean; // the ship has lifted off
};

export function MapView({
  map,
  robot,
  sliding = false,
  reached = false,
  crates = onGround(map),
  holdings = [],
  scanning = false,
  launched = false,
}: Props): JSX.Element {
  const tiles = map.tiles.flatMap((row, y) => row.map((_, x) => ({ x, y, ...ground(map, x, y) })));
  const standing = standingOn(map, crates, launched);
  const faint = hiding(map, standing, robot, launched);
  // The robot goes last, so it is drawn over anything on its own tile.
  const order = drawOrder([...standing.map((thing) => thing.at), robot]);
  const robotPlace = order.indexOf(standing.length);
  const nodes = (indexes: number[]) =>
    indexes.map((index) => {
      const thing = standing[index];
      return thing && <Placed key={thing.key} thing={thing} faint={faint.has(thing)} />;
    });
  const spot = groundCentre(robot, tileAt(map, robot));
  // Over Ferro, or over the ship once Ferro has left in it.
  const ship = launched ? standing.find(({ kind }) => kind === "ship") : undefined;
  const badge = ship
    ? { x: ship.spot.x, y: ship.spot.y - LIFT - 78 }
    : { x: spot.x - 1.3, y: spot.y - 122 };
  // The map's own crates have a drawing already.
  const held = holdings.filter(
    ({ item, given }) => !given && !(map.crates && item.type === "Crate"),
  );

  return (
    <svg
      class="map-view"
      viewBox="0 0 640 560"
      preserveAspectRatio="xMinYMin meet"
      role="img"
      aria-label={describeMap(map, robot, reached, crates, holdings, launched)}
    >
      <Backdrop />
      <Underside width={map.tiles[0]?.length ?? 0} height={map.tiles.length} />
      {drawOrder(tiles).map((index) => {
        const tile = tiles[index];
        return tile && <TileBlock key={`${tile.x}-${tile.y}`} {...tile} />;
      })}
      {/* The robot's wrapper never changes place in the page, so it can slide. */}
      <g>{nodes(order.slice(0, robotPlace))}</g>
      {reached && !launched && (
        <g data-part="reached-glow" transform={`translate(${spot.x} ${spot.y})`}>
          <ReachedGlow />
        </g>
      )}
      <g
        class={sliding ? "robot-mover sliding" : "robot-mover"}
        style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}
      >
        <g
          data-testid="robot"
          data-x={robot.x}
          data-y={robot.y}
          data-facing={robot.facing}
          visibility={launched ? "hidden" : undefined}
        >
          {scanning && <ScanRing />}
          <RobotSprite facing={robot.facing} />
          {carriedIds(crates).map((id, level) => (
            <CarriedCrate key={id} id={id} level={level} />
          ))}
          <HeldItems holdings={held} map={map} />
        </g>
      </g>
      <g>{nodes(order.slice(robotPlace + 1))}</g>
      <Tethers
        holdings={holdings}
        map={map}
        held={held}
        spot={spot}
        crateEnd={(holding) => crateEnd(map, crates, spot, holding)}
      />
      {/* Last, so nothing covers it. It floats above the antenna, clear of the head. */}
      {reached && (
        <g data-part="reached-badge" transform={`translate(${badge.x} ${badge.y})`}>
          <ReachedBadge />
        </g>
      )}
    </svg>
  );
}
