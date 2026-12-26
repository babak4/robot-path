import type { JSX } from "preact";
import { render } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import { codeSteps } from "../steps";
import { mapFromText, type MapSpec, type Position, type Robot } from "../world";
import { groundCentre } from "./iso";
import { MapView } from "./MapView";
import * as sprites from "./sprites";

// Measured from the shapes that are really drawn, and not from the boxes in cover.ts.
type Point = { x: number; y: number };

const shapesOf = (sprite: JSX.Element): Point[][] =>
  [...render(sprite).matchAll(/ points="([^"]+)"/g)].map(([, points = ""]) =>
    points.split(" ").map((pair) => {
      const [x = NaN, y = NaN] = pair.split(",").map(Number);
      return { x, y };
    }),
  );

const SHAPES: Record<string, Point[][]> = {
  rock: shapesOf(<sprites.Rock />),
  crystal: shapesOf(<sprites.Crystal />),
  cache: shapesOf(<sprites.Cache />),
  mast: shapesOf(<sprites.RadioMast />),
  ship: shapesOf(<sprites.Ship />),
  beacon: shapesOf(<sprites.Beacon />),
  crate: shapesOf(<sprites.GroundCrate />),
  drone: shapesOf(<sprites.Drone holding={false} />),
  robot: shapesOf(<sprites.RobotSprite facing="south" />),
};

// Whether the point is inside the polygon, by counting the edges to its right.
function inside({ x, y }: Point, polygon: Point[]): boolean {
  let odd = false;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length] ?? a;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  });
  return odd;
}

const covers = (kind: string, point: Point) =>
  (SHAPES[kind] ?? []).some((polygon) => inside(point, polygon));

// The points of a thing, 4 apart, from the point it is drawn from.
const pointsOf = (kind: string): Point[] => {
  const found: Point[] = [];
  for (let x = -60; x <= 60; x += 4) {
    for (let y = -130; y <= 80; y += 4) if (covers(kind, { x, y })) found.push({ x, y });
  }
  return found;
};
const POINTS = Object.fromEntries(Object.keys(SHAPES).map((kind) => [kind, pointsOf(kind)]));

type Drawn = { kind: string; spot: Position; faint: boolean };

// Everything that stands on the map, back to front, as the picture has it.
function drawn(map: MapSpec, robot: Robot): Drawn[] {
  const svg = render(<MapView map={map} robot={robot} />);
  const parts = svg.matchAll(
    /<g class="standing"[^>]*data-object="(\w+)"([^>]*)transform="translate\((\S+) (\S+)\)"|data-testid="robot"/g,
  );
  return [...parts].map(([, kind, rest = "", x, y]) =>
    kind === undefined
      ? {
          kind: "robot",
          spot: groundCentre(robot, map.tiles[robot.y]?.[robot.x] ?? "grass"),
          faint: false,
        }
      : { kind, spot: { x: Number(x), y: Number(y) }, faint: rest.includes("data-see-through") },
  );
}

function hidden(thing: Drawn, cover: Drawn): number {
  const points = POINTS[thing.kind] ?? [];
  const dx = thing.spot.x - cover.spot.x;
  const dy = thing.spot.y - cover.spot.y;
  return (
    points.filter(({ x, y }) => covers(cover.kind, { x: x + dx, y: y + dy })).length / points.length
  );
}

const CROSSABLE = new Set(["grass", "path", "sand", "tracks", "dug"]);
const WORTH_SEEING = new Set(["robot", "beacon", "crate", "drone", "cache", "mast"]);

const maps = codeSteps.flatMap(({ id, puzzle, remix }) => [
  { name: id, map: puzzle.map },
  ...(remix ? [{ name: `${id} remix`, map: remix.map }] : []),
]);

describe("nothing hides Ferro, the goal, an item or the path", () => {
  it.each(maps)("in $name", ({ map }) => {
    map.tiles.forEach((row, y) =>
      row.forEach((tile, x) => {
        const taken = [...(map.crates ?? []), ...(map.drone ? [map.drone] : [])];
        if (!CROSSABLE.has(tile) || taken.some((at) => at.x === x && at.y === y)) return;
        const things = drawn(map, { x, y, facing: "south" });
        things.forEach((cover, front) => {
          if (cover.kind === "robot" || cover.faint) return;
          for (const thing of things.slice(0, front)) {
            if (!WORTH_SEEING.has(thing.kind)) continue;
            const what = `${cover.kind} over ${thing.kind}, Ferro at ${x}, ${y}`;
            expect(hidden(thing, cover), what).toBeLessThan(0.3);
          }
        });
      }),
    );
  });

  it.each(maps)("nor the middle of a path tile in $name", ({ map }) => {
    const things = drawn(map, map.robot).filter(({ kind }) =>
      ["rock", "crystal", "ship", "cache", "mast"].includes(kind),
    );
    map.tiles.forEach((row, y) =>
      row.forEach((tile, x) => {
        if (tile !== "path" && tile !== "tracks") return;
        const spot = groundCentre({ x, y }, tile);
        for (const cover of things) {
          const over = covers(cover.kind, { x: spot.x - cover.spot.x, y: spot.y - cover.spot.y });
          if (over) expect(cover.faint, `${cover.kind} over the path at ${x}, ${y}`).toBe(true);
        }
      }),
    );
  });

  it("nor does anything stay see-through for Ferro once the ship has gone", () => {
    // The mast is in front of Ferro, and there is no path.
    const map = mapFromText(
      ["ssgg", "ssgg", "gggg", "gggm"],
      { x: 2, y: 2, facing: "north" },
      null,
    );
    const picture = (launched: boolean) =>
      render(<MapView map={map} robot={map.robot} launched={launched} />);
    expect(picture(false)).toContain('data-object="mast" data-see-through');
    expect(picture(true)).not.toContain("data-see-through");
  });

  it("but scenery that hides nothing stays solid", () => {
    const things = maps.flatMap(({ map }) => drawn(map, map.robot));
    const scenery = things.filter(({ kind }) => kind === "rock" || kind === "crystal");
    expect(scenery.filter(({ faint }) => !faint).length).toBeGreaterThan(scenery.length / 2);
  });
});
