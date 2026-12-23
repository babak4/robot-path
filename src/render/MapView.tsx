import type { JSX } from "preact";
import type { MapSpec, Position, Robot, Tile } from "../world";
import { drawOrder, groundCentre, tileTop } from "./iso";
import {
  Backdrop,
  Beacon,
  Crystal,
  ReachedBadge,
  ReachedGlow,
  Rock,
  RobotSprite,
  Ship,
  TileBlock,
  Underside,
} from "./sprites";

// The picture's text for someone who cannot see it. Columns and rows count from 1.
export function describeMap(map: MapSpec, robot: Robot, reached = false): string {
  const place = ({ x, y }: Position) => `column ${x + 1}, row ${y + 1}`;
  return (
    `Map: Ferro is at ${place(robot)}, facing ${robot.facing}. ` +
    `The beacon is at ${place(map.beacon)}.` +
    (reached ? " Ferro has reached the beacon." : "")
  );
}

// Off the map counts as grass.
function tileAt(map: MapSpec, { x, y }: Position): Tile {
  return map.tiles[y]?.[x] ?? "grass";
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

function standingOn(map: MapSpec): Standing[] {
  const isShip = (x: number, y: number) => map.tiles[y]?.[x] === "ship";
  const onTile = (at: Position, tile: Tile): Standing[] => {
    const key = `${tile}-${at.x}-${at.y}`;
    if (tile === "rock") {
      return [{ at, node: placed(key, tile, groundCentre(at, tile), <Rock />) }];
    }
    if (tile === "crystal") {
      return [{ at, node: placed(key, tile, groundCentre(at, tile), <Crystal />) }];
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
  const spot = groundCentre(map.beacon, tileAt(map, map.beacon));
  return [...scenery, { at: map.beacon, node: placed("beacon", "beacon", spot, <Beacon />) }];
}

type Props = {
  map: MapSpec;
  robot: Robot;
  sliding?: boolean; // false when the robot is put back, so that it does not glide there
  reached?: boolean; // the run is over and the robot is on the beacon
};

export function MapView({ map, robot, sliding = false, reached = false }: Props): JSX.Element {
  const tiles = map.tiles.flatMap((row, y) => row.map((tile, x) => ({ x, y, tile })));
  const standing = standingOn(map);
  // The robot goes last, so it is drawn over anything on its own tile.
  const order = drawOrder([...standing.map((thing) => thing.at), robot]);
  const robotPlace = order.indexOf(standing.length);
  const nodes = (indexes: number[]) => indexes.map((index) => standing[index]?.node);
  const spot = groundCentre(robot, tileAt(map, robot));

  return (
    <svg
      class="map-view"
      viewBox="0 0 640 560"
      role="img"
      aria-label={describeMap(map, robot, reached)}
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
          <RobotSprite facing={robot.facing} />
        </g>
      </g>
      <g>{nodes(order.slice(robotPlace + 1))}</g>
      {/* Last, so nothing covers it. It floats above the antenna, clear of the head. */}
      {reached && (
        <g data-part="reached-badge" transform={`translate(${spot.x - 1.3} ${spot.y - 122})`}>
          <ReachedBadge />
        </g>
      )}
    </svg>
  );
}
