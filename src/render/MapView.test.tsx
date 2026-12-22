import { render } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import { step11 } from "../steps/step-1-1";
import { mapFromText, type Facing, type MapSpec, type Robot } from "../world";
import { describeMap, MapView } from "./MapView";

const { map } = step11.puzzle;
const facings: Facing[] = ["north", "east", "south", "west"];

function draw(spec: MapSpec, robot: Robot = spec.robot): string {
  return render(<MapView map={spec} robot={robot} />);
}

// Everything drawn for the robot, without the attributes of its group.
function robotShapes(facing: Facing): string {
  const svg = draw(map, { ...map.robot, facing });
  const found = /<g data-testid="robot"[^>]*>(.*?)<\/g><\/g>/s.exec(svg);
  if (!found?.[1]) throw new Error("No robot was drawn.");
  return found[1];
}

const count = (text: string, part: string) => text.split(part).length - 1;

describe("describeMap", () => {
  it("counts columns and rows from 1", () => {
    expect(describeMap(map, map.robot)).toBe(
      "Map: Ferro is at column 2, row 3, facing south. The beacon is at column 8, row 5.",
    );
  });

  it("describes where the robot is now, not where it started", () => {
    expect(describeMap(map, { x: 4, y: 0, facing: "west" })).toBe(
      "Map: Ferro is at column 5, row 1, facing west. The beacon is at column 8, row 5.",
    );
  });
});

describe("MapView", () => {
  it("is a picture labelled with the description", () => {
    const svg = draw(map);
    expect(svg).toMatch(/^<svg[^>]* viewBox="0 0 640 560"/);
    expect(svg).toContain('role="img"');
    expect(svg).toContain(`aria-label="${describeMap(map, map.robot)}"`);
  });

  it("marks the robot with its place and facing", () => {
    expect(draw(map, { x: 3, y: 4, facing: "east" })).toContain(
      '<g data-testid="robot" data-x="3" data-y="4" data-facing="east">',
    );
  });

  it("moves the robot with a CSS transform on a wrapper", () => {
    // Tile (1, 2) is a path tile, so the robot stands 6 lower.
    expect(draw(map)).toMatch(
      /<g[^>]* style="transform:translate\(260px, 216px\);?"><g data-testid="robot"/,
    );
  });

  it("draws one tile for each tile of the map", () => {
    const small = mapFromText(["gpr", "csg"], map.robot, { x: 0, y: 0 });
    const svg = draw(small, { x: 0, y: 0, facing: "east" });
    expect(count(svg, 'data-tile="grass"')).toBe(5);
    expect(count(svg, 'data-tile="path"')).toBe(1);
  });

  it("draws the 2 by 2 ship once, and every rock, crystal and the beacon", () => {
    const svg = draw(map);
    const letters = (tile: string) => map.tiles.flat().filter((t) => t === tile).length;
    expect(count(svg, 'data-object="ship"')).toBe(1);
    expect(count(svg, 'data-object="rock"')).toBe(letters("rock"));
    expect(count(svg, 'data-object="crystal"')).toBe(letters("crystal"));
    expect(count(svg, 'data-object="beacon"')).toBe(1);
  });

  it("draws the robot after what is behind it and before what is in front", () => {
    const column = mapFromText(["r", "g", "c"], { x: 0, y: 1, facing: "south" }, { x: 0, y: 1 });
    const svg = draw(column);
    const at = (part: string) => svg.indexOf(part);
    expect(at('data-object="rock"')).toBeLessThan(at('data-testid="robot"'));
    expect(at('data-object="beacon"')).toBeLessThan(at('data-testid="robot"'));
    expect(at('data-testid="robot"')).toBeLessThan(at('data-object="crystal"'));
  });

  it.each([
    [1, 0, false],
    [0, 1, false],
    [3, 1, true],
    [1, 3, true],
    [3, 3, true],
  ])("draws a robot at (%i, %i) on the right side of the ship", (x, y, inFront) => {
    const yard = mapFromText(
      ["gggg", "gssg", "gssg", "gggg"],
      { x, y, facing: "east" },
      { x: 3, y: 0 },
    );
    const svg = draw(yard);
    expect(svg.indexOf('data-object="ship"') < svg.indexOf('data-testid="robot"')).toBe(inFront);
  });

  it("draws each of the four facings differently", () => {
    expect(new Set(facings.map(robotShapes)).size).toBe(4);
  });

  it("shows the visor only when the robot faces east or south", () => {
    const visible = facings.filter((facing) => robotShapes(facing).includes('data-part="visor"'));
    expect(visible).toEqual(["east", "south"]);
  });

  it("shows a different ground arrow for each of the four facings", () => {
    const arrows = facings.map(
      (facing) => /data-part="arrow" points="([^"]+)"/.exec(robotShapes(facing))?.[1],
    );
    expect(arrows).not.toContain(undefined);
    expect(new Set(arrows).size).toBe(4);
  });
});
