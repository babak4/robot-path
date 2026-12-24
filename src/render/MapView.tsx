import type { JSX } from "preact";
import type { Holding } from "../lang";
import { borrowWords, itemName } from "../world";
import type { CratePlace, MapSpec, Position, Robot, Tile } from "../world";
import { drawOrder, groundCentre, tileTop } from "./iso";
import { HeldItems, Tethers } from "./Tethers";
import {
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
): string {
  const place = ({ x, y }: Position) => `column ${x + 1}, row ${y + 1}`;
  const parts = [`Map: Ferro is at ${place(robot)}, facing ${robot.facing}.`];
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
type Standing = { at: Position; node: JSX.Element };

function placed(key: string, object: string, spot: { x: number; y: number }, shape: JSX.Element) {
  return (
    <g key={key} data-object={object} transform={`translate(${spot.x} ${spot.y})`}>
      {shape}
    </g>
  );
}

function standingOn(map: MapSpec, crates: CratePlace[]): Standing[] {
  const isShip = (x: number, y: number) => map.tiles[y]?.[x] === "ship";
  const onTile = (at: Position, tile: Tile): Standing[] => {
    const key = `${tile}-${at.x}-${at.y}`;
    if (tile === "rock") {
      return [{ at, node: placed(key, tile, groundCentre(at, tile), <Rock />) }];
    }
    if (tile === "crystal") {
      return [{ at, node: placed(key, tile, groundCentre(at, tile), <Crystal />) }];
    }
    if (tile === "cache") {
      return [{ at, node: placed(key, tile, groundCentre(at, tile), <Cache />) }];
    }
    if (tile === "mast") {
      return [{ at, node: placed(key, tile, groundCentre(at, tile), <RadioMast />) }];
    }
    // One ship covers a 2 by 2 block, so only its first tile draws it.
    if (tile === "ship" && !isShip(at.x - 1, at.y) && !isShip(at.x, at.y - 1)) {
      // Sorted as the middle of its block: behind all that is south or east of it.
      const middle = { x: at.x + 1, y: at.y };
      return [{ at: middle, node: placed(key, tile, tileTop(at), <Ship />) }];
    }
    return [];
  };
  const scenery = map.tiles.flatMap((row, y) => row.flatMap((tile, x) => onTile({ x, y }, tile)));
  const things: Standing[] = [];
  const add = (key: string, at: Position, shape: JSX.Element) =>
    things.push({ at, node: placed(key, key, groundCentre(at, tileAt(map, at)), shape) });
  if (map.beacon) add("beacon", map.beacon, <Beacon />);
  map.crates?.forEach((at, index) => {
    if (crates[index] !== "ground") return;
    const node = placed(
      `crate-${index}`,
      "crate",
      groundCentre(at, tileAt(map, at)),
      <GroundCrate />,
    );
    things.push({ at, node });
  });
  if (map.drone) add("drone", map.drone, <Drone holding={crates.includes("drone")} />);
  return [...scenery, ...things];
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
};

export function MapView({
  map,
  robot,
  sliding = false,
  reached = false,
  crates = onGround(map),
  holdings = [],
  scanning = false,
}: Props): JSX.Element {
  const tiles = map.tiles.flatMap((row, y) => row.map((_, x) => ({ x, y, ...ground(map, x, y) })));
  const standing = standingOn(map, crates);
  // The robot goes last, so it is drawn over anything on its own tile.
  const order = drawOrder([...standing.map((thing) => thing.at), robot]);
  const robotPlace = order.indexOf(standing.length);
  const nodes = (indexes: number[]) => indexes.map((index) => standing[index]?.node);
  const spot = groundCentre(robot, tileAt(map, robot));
  // The map's own crates have a drawing already.
  const held = holdings.filter(
    ({ item, given }) => !given && !(map.crates && item.type === "Crate"),
  );

  return (
    <svg
      class="map-view"
      viewBox="0 0 640 560"
      role="img"
      aria-label={describeMap(map, robot, reached, crates, holdings)}
    >
      <Backdrop />
      <Underside width={map.tiles[0]?.length ?? 0} height={map.tiles.length} />
      {drawOrder(tiles).map((index) => {
        const tile = tiles[index];
        return tile && <TileBlock key={`${tile.x}-${tile.y}`} {...tile} />;
      })}
      {/* The robot's wrapper never changes place in the page, so it can slide. */}
      <g>{nodes(order.slice(0, robotPlace))}</g>
      {reached && (
        <g data-part="reached-glow" transform={`translate(${spot.x} ${spot.y})`}>
          <ReachedGlow />
        </g>
      )}
      <g
        class={sliding ? "robot-mover sliding" : "robot-mover"}
        style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}
      >
        <g data-testid="robot" data-x={robot.x} data-y={robot.y} data-facing={robot.facing}>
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
        <g data-part="reached-badge" transform={`translate(${spot.x - 1.3} ${spot.y - 122})`}>
          <ReachedBadge />
        </g>
      )}
    </svg>
  );
}
