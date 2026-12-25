// Works out which things on the map hide something the player needs to see, so that they can
// be drawn see-through. Sizes are of the shapes in sprites.tsx, from the point each is
// drawn from.
import type { Position } from "../world";

type Box = { left: number; right: number; top: number; bottom: number };
const box = (left: number, right: number, top: number, bottom: number): Box => ({
  left,
  right,
  top,
  bottom,
});

export type Kind =
  "rock" | "crystal" | "cache" | "mast" | "ship" | "beacon" | "crate" | "drone" | "robot" | "path";

const SHAPES: Record<Kind, Box[]> = {
  rock: [box(-30, 30, -28, 8), box(-18, 20, -44, -28)],
  crystal: [box(-20, 24, -24, 8), box(-13, 6, -48, -24)],
  cache: [box(-28, 28, -26, 8)],
  mast: [box(-18, 18, -14, 6), box(-10, 10, -122, -14)],
  ship: [box(-50, 52, -18, 54), box(-36, 38, -40, -18), box(-25, 27, -53, -40)],
  beacon: [box(-24, 24, -14, 8), box(-3, 3, -56, -14), box(-3, 36, -70, -56)],
  crate: [box(-20, 20, -34, 2)],
  drone: [box(-22, 22, -72, -40), box(-48, 48, -76, -64)],
  robot: [box(-24, 24, -73, 6)],
  path: [box(-16, 16, 0, 8)], // the middle of its top face: round a foot is enough to see it
};

// A thing on the map. spot is the point it is drawn from.
export type Thing = { kind: Kind; spot: Position };

const STEP = 4;

// The share of thing that is behind cover, from 0 to 1.
export function hiddenShare(thing: Thing, cover: Thing): number {
  let all = 0;
  let hidden = 0;
  const dx = thing.spot.x - cover.spot.x;
  const dy = thing.spot.y - cover.spot.y;
  for (const { left, right, top, bottom } of SHAPES[thing.kind]) {
    for (let x = left + STEP / 2; x < right; x += STEP) {
      for (let y = top + STEP / 2; y < bottom; y += STEP) {
        all += 1;
        const at = { x: x + dx, y: y + dy };
        const inside = SHAPES[cover.kind].some(
          (b) => at.x > b.left && at.x < b.right && at.y > b.top && at.y < b.bottom,
        );
        if (inside) hidden += 1;
      }
    }
  }
  return all === 0 ? 0 : hidden / all;
}

const SCENERY = new Set<Kind>(["rock", "crystal", "ship", "cache", "mast"]);
const MOST_HIDDEN = 0.15;

// things are back to front. Gives the indexes of those to draw see-through: each one that
// hides more than a little of something behind it. Scenery is not itself worth seeing, and
// only scenery gives way to the path, so that the beacon and the crates stay solid there.
export function seeThrough(things: Thing[]): Set<number> {
  const found = new Set<number>();
  things.forEach((cover, front) => {
    if (cover.kind === "robot" || cover.kind === "path") return;
    const hides = things.slice(0, front).some((thing) => {
      if (thing.kind === "rock" || thing.kind === "crystal" || thing.kind === "ship") return false;
      if (thing.kind === "path" && !SCENERY.has(cover.kind)) return false;
      return hiddenShare(thing, cover) > MOST_HIDDEN;
    });
    if (hides) found.add(front);
  });
  return found;
}
