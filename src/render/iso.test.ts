import { describe, expect, it } from "vitest";
import { drawOrder, groundCentre, tileTop } from "./iso";

describe("tileTop", () => {
  it.each([
    [0, 0, 300, 130],
    [7, 4, 420, 350],
    [1, 2, 260, 190],
  ])("puts the top corner of tile (%i, %i) at (%i, %i)", (x, y, left, top) => {
    expect(tileTop({ x, y })).toEqual({ x: left, y: top });
  });
});

describe("groundCentre", () => {
  it("is the middle of the top of the tile", () => {
    expect(groundCentre({ x: 0, y: 0 }, "grass")).toEqual({ x: 300, y: 150 });
  });

  it("is 6 lower on a path tile", () => {
    expect(groundCentre({ x: 0, y: 0 }, "path")).toEqual({ x: 300, y: 156 });
  });
});

describe("drawOrder", () => {
  it("goes back to front, and left to right along one row of the screen", () => {
    const items = [
      { x: 2, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 2 },
      { x: 1, y: 0 },
    ];
    expect(drawOrder(items)).toEqual([1, 3, 2, 0]);
  });

  it("keeps the given order for two things on one tile", () => {
    expect(
      drawOrder([
        { x: 1, y: 1 },
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ]),
    ).toEqual([1, 0, 2]);
  });
});
