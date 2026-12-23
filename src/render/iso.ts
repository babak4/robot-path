import type { Position, Tile } from "../world";

// The map is drawn at an angle: x grows down and to the right, y down and to the left.
// A tile is a diamond, twice HALF_WIDTH across and twice HALF_HEIGHT down.
export const HALF_WIDTH = 40;
export const HALF_HEIGHT = 20;
export const SIDE_HEIGHT = 20;
export const PATH_DROP = 6; // path tiles sit lower than the rest
const FIRST_TOP = { x: 300, y: 130 }; // top corner of tile (0, 0)

export function tileTop({ x, y }: Position): { x: number; y: number } {
  return {
    x: FIRST_TOP.x + HALF_WIDTH * (x - y),
    y: FIRST_TOP.y + HALF_HEIGHT * (x + y),
  };
}

// The middle of a tile's top face, where things on the tile stand.
export function groundCentre(position: Position, tile: Tile): { x: number; y: number } {
  const top = tileTop(position);
  return { x: top.x, y: top.y + HALF_HEIGHT + (tile === "path" ? PATH_DROP : 0) };
}

// Indexes of the items, back to front. Items on one tile keep the order they came in.
export function drawOrder(items: Position[]): number[] {
  return items
    .map((position, index) => ({ position, index }))
    .sort(({ position: a }, { position: b }) => a.x + a.y - (b.x + b.y) || a.x - b.x)
    .map(({ index }) => index);
}
