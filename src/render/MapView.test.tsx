import { render } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import { step11 } from "../steps/step-1-1";
import { step43 } from "../steps/step-4-3";
import { step46 } from "../steps/step-4-6";
import { attempt } from "../ui/runState";
import { mapFromText, type Facing, type MapSpec, type Robot } from "../world";
import { describeMap, MapView } from "./MapView";

const { map } = step11.puzzle;
const beacon = map.beacon ?? { x: 0, y: 0 };
const facings: Facing[] = ["north", "east", "south", "west"];

function draw(spec: MapSpec, robot: Robot = spec.robot, reached?: boolean): string {
  return render(
    <MapView map={spec} robot={robot} {...(reached === undefined ? {} : { reached })} />,
  );
}

// Where the badge is drawn, and how far it reaches from there.
function badge(svg: string) {
  const found =
    /<g data-part="reached-badge" transform="translate\((\S+) (\S+)\)">(.*?)<\/g>/s.exec(svg);
  const [, x, y, shapes] = found ?? [];
  const circle = /<circle r="([\d.]+)"[^>]* stroke-width="([\d.]+)"/.exec(shapes ?? "");
  if (!circle) throw new Error("No badge was drawn.");
  return { x: Number(x), y: Number(y), reach: Number(circle[1]) + Number(circle[2]) / 2 };
}

// Everything drawn for the robot, without the attributes of its group.
function robotShapes(facing: Facing): string {
  const svg = draw(map, { ...map.robot, facing });
  const found = /<g data-testid="robot"[^>]*>(.*?)<\/g><\/g>/s.exec(svg);
  if (!found?.[1]) throw new Error("No robot was drawn.");
  return found[1];
}

const count = (text: string, part: string) => text.split(part).length - 1;

type Point = { x: number; y: number };

function polygons(markup: string): { points: Point[]; fill: string; tag: string }[] {
  return [...markup.matchAll(/<polygon[^>]*>/g)].map(([tag]) => ({
    points: (/ points="([^"]+)"/.exec(tag)?.[1] ?? "").split(" ").map((pair) => {
      const [x = NaN, y = NaN] = pair.split(",").map(Number);
      return { x, y };
    }),
    fill: / fill="([^"]+)"/.exec(tag)?.[1] ?? "",
    tag,
  }));
}

const middle = (points: Point[]): Point => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// The arrow's corners are listed from one tail corner round to the other:
// tail, neck, barb, tip, barb, neck, tail.
function arrow(facing: Facing) {
  const found = polygons(robotShapes(facing)).find((p) => p.tag.includes('data-part="arrow"'));
  const points = found?.points ?? [];
  const [tailA, , barbA, tip, barbB, , tailB] = points;
  if (!tailA || !barbA || !tip || !barbB || !tailB) throw new Error("No arrow was drawn.");
  return {
    points,
    tip,
    tail: middle([tailA, tailB]),
    tailWidth: distance(tailA, tailB),
    barbWidth: distance(barbA, barbB),
    barbMiddle: middle([barbA, barbB]),
  };
}

// The flat top of the head: the higher of the two yellow tops.
function headTop(facing: Facing): Point[] {
  const tops = polygons(robotShapes(facing)).filter((p) => p.fill === "#ffdf7a");
  const [head] = tops.sort((a, b) => middle(a.points).y - middle(b.points).y);
  if (!head) throw new Error("No head was drawn.");
  return head.points;
}

// For a shape with no dents: inside means on the same side of every edge.
function isInside(point: Point, shape: Point[]): boolean {
  const sides = shape.map((from, i) => {
    const to = shape[(i + 1) % shape.length] ?? from;
    return Math.sign((to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x));
  });
  return new Set(sides).size === 1;
}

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

  it("says when Ferro has reached the beacon", () => {
    expect(describeMap(map, { ...beacon, facing: "east" }, true)).toBe(
      "Map: Ferro is at column 8, row 5, facing east. The beacon is at column 8, row 5." +
        " Ferro has reached the beacon.",
    );
  });
});

describe("MapView when the beacon is reached", () => {
  const there: Robot = { ...beacon, facing: "east" };

  it("shows no sign of success unless told to", () => {
    for (const svg of [draw(map, there), draw(map, there, false)]) {
      expect(svg).not.toContain("reached-badge");
      expect(svg).not.toContain("reached-glow");
      expect(svg).not.toContain("has reached");
    }
  });

  it("labels the picture with the success", () => {
    expect(draw(map, there, true)).toContain(`aria-label="${describeMap(map, there, true)}"`);
  });

  it("draws the glow on the beacon tile, over the beacon and under the robot", () => {
    const svg = draw(map, there, true);
    const at = (part: string) => svg.indexOf(part);
    expect(at('data-object="beacon"')).toBeLessThan(at('data-part="reached-glow"'));
    expect(at('data-part="reached-glow"')).toBeLessThan(at('data-testid="robot"'));
  });

  it("draws the badge over everything, even what stands in front of the robot", () => {
    const column = mapFromText(["g", "c"], { x: 0, y: 0, facing: "south" }, { x: 0, y: 0 });
    const svg = draw(column, column.robot, true);
    expect(svg.indexOf('data-part="reached-badge"')).toBeGreaterThan(
      svg.indexOf('data-object="crystal"'),
    );
  });

  it("floats the badge above the antenna, inside the picture, on every tile", () => {
    map.tiles.forEach((row, y) =>
      row.forEach((_, x) => {
        const svg = draw(map, { x, y, facing: "south" }, true);
        const spot = /transform:translate\((\S+)px, (\S+)px\)/.exec(svg);
        const { x: bx, y: by, reach } = badge(svg);
        expect(bx).toBeCloseTo(Number(spot?.[1]) - 1.3);
        // The top of the antenna is 97.6 above where the robot stands.
        expect(by + reach).toBeLessThan(Number(spot?.[2]) - 97.6);
        expect(by - reach).toBeGreaterThanOrEqual(0);
        expect(bx - reach).toBeGreaterThanOrEqual(0);
        expect(bx + reach).toBeLessThanOrEqual(640);
      }),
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

  it("stands a rock in the dunes on sand, and a rock in a field on grass", () => {
    const dunes = mapFromText(["ddd", "drd", "ddg"], { x: 0, y: 0, facing: "east" }, null);
    expect(count(draw(dunes), 'data-tile="sand"')).toBe(8);
    expect(count(draw(dunes), 'data-tile="grass"')).toBe(1);
    // Two sand and two grass beside it: grass, as before.
    const edge = mapFromText(["gdg", "drg", "ggg"], { x: 0, y: 0, facing: "east" }, null);
    expect(count(draw(edge), 'data-tile="grass"')).toBe(7);
  });

  it("draws rails and sleepers on tracks, so they differ from sand by shape", () => {
    const tracks = mapFromText(["ttt", "ddd"], { x: 0, y: 1, facing: "east" }, null);
    const svg = draw(tracks);
    expect(count(svg, 'data-part="track-marks"')).toBe(3);
    // Four sleepers and two rails on each tracks tile, and nothing on sand.
    expect(count(svg, "<line")).toBe(3 * 6);
    const sand = draw(mapFromText(["ddd"], { x: 0, y: 0, facing: "east" }, null));
    expect(count(sand, 'data-part="track-marks"')).toBe(0);
  });

  it("draws holes and mounds on dig marks, on sand", () => {
    const dug = mapFromText(["hhd"], { x: 2, y: 0, facing: "east" }, null);
    const svg = draw(dug);
    expect(count(svg, 'data-tile="dug"')).toBe(2);
    expect(count(svg, 'data-part="dig-marks"')).toBe(2);
    const sand = draw(mapFromText(["ddd"], { x: 2, y: 0, facing: "east" }, null));
    expect(count(sand, 'data-part="dig-marks"')).toBe(0);
    // Two holes, each with a mound, on each dug tile.
    expect(count(svg, "<ellipse") - count(sand, "<ellipse")).toBe(2 * 4);
  });

  it("draws a cache and a radio mast on the ground beside them, and names them", () => {
    const tower = mapFromText(["dkd", "ddg", "gmg"], { x: 0, y: 0, facing: "east" }, null);
    const svg = draw(tower);
    expect(count(svg, 'data-object="cache"')).toBe(1);
    expect(count(svg, 'data-object="mast"')).toBe(1);
    // The cache stands on sand, as most tiles beside it are sand, and the mast on grass.
    expect(count(svg, 'data-tile="sand"')).toBe(5);
    expect(count(svg, 'data-tile="grass"')).toBe(4);
    expect(describeMap(tower, tower.robot)).toBe(
      "Map: Ferro is at column 1, row 1, facing east. The cache is at column 2, row 1. " +
        "The radio mast is at column 2, row 3.",
    );
  });

  it("turns the rails to follow tracks that run north to south", () => {
    const rails = (rows: string[]) => {
      const svg = draw(mapFromText(rows, { x: 0, y: 0, facing: "east" }, null));
      const marks = /<g data-part="track-marks"[^>]*>(.*?)<\/g>/s.exec(svg)?.[1] ?? "";
      // The last line is a rail: from its start to its end, which way does it go?
      const found = [...marks.matchAll(/x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)"/g)].at(-1);
      return Math.sign(Number(found?.[3]) - Number(found?.[1]));
    };
    expect(rails(["tt"])).toBe(1); // along x: down and to the right
    expect(rails(["t", "t"])).toBe(-1); // along y: down and to the left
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

  it.each<[Facing, string, number, number]>([
    ["east", "down and to the right", 1, 1],
    ["south", "down and to the left", -1, 1],
    ["west", "up and to the left", -1, -1],
    ["north", "up and to the right", 1, -1],
  ])("points the arrow on the head %s: %s", (facing, _, right, down) => {
    const { tail, tip } = arrow(facing);
    expect(Math.sign(tip.x - tail.x)).toBe(right);
    expect(Math.sign(tip.y - tail.y)).toBe(down);
    // Along a line of the map, which falls or rises 1 for every 2 across.
    expect(Math.abs(tip.x - tail.x)).toBeCloseTo(2 * Math.abs(tip.y - tail.y), 1);
  });

  it.each(facings)("draws the %s arrow with its wide head at the tip, on the head", (facing) => {
    const { points, tail, tip, barbWidth, tailWidth, barbMiddle } = arrow(facing);
    expect(barbWidth).toBeGreaterThan(2 * tailWidth);
    expect(distance(barbMiddle, tip)).toBeLessThan(distance(barbMiddle, tail));
    const top = headTop(facing);
    for (const point of points) expect(isInside(point, top)).toBe(true);
  });

  it("lights the feet from the left, whichever way the robot faces", () => {
    for (const facing of facings) {
      const feet = /<g data-part="feet">(.*?)<\/g>/s.exec(robotShapes(facing))?.[1] ?? "";
      const faces = polygons(feet);
      expect(faces).toHaveLength(6);
      for (const foot of [faces.slice(0, 3), faces.slice(3)]) {
        const [left, right] = foot;
        if (!left || !right) throw new Error("A foot has no sides.");
        expect([left.fill, right.fill]).toEqual(["#2a3852", "#1c273c"]);
        expect(middle(left.points).x).toBeLessThan(middle(right.points).x);
      }
    }
  });

  it("swings the feet round for north and south", () => {
    const feet = (facing: Facing) =>
      /<g data-part="feet">(.*?)<\/g>/s.exec(robotShapes(facing))?.[1];
    expect(feet("north")).toBe(feet("south"));
    expect(feet("east")).toBe(feet("west"));
    expect(feet("north")).not.toBe(feet("east"));
  });

  it("outlines the antenna tip, so it shows against the red of the ship", () => {
    expect(robotShapes("south")).toMatch(/<circle[^>]*fill="#ee5d4c" stroke="#1c273c"/);
  });
});

describe("MapView with a crate and a drone", () => {
  const crates = step43.puzzle.map;

  it("draws the crate on the ground and the drone, and describes them", () => {
    const svg = draw(crates);
    expect(svg).toContain('data-object="crate"');
    expect(svg).toContain('data-object="drone"');
    expect(svg).not.toContain("held-crate");
    expect(describeMap(crates, crates.robot)).toBe(
      "Map: Ferro is at column 2, row 4, facing east. The crate is at column 1, row 4. " +
        "The drone is at column 6, row 4.",
    );
  });

  it("moves the crate to Ferro, then to the drone", () => {
    const carried = render(<MapView map={crates} robot={crates.robot} crates={["robot"]} />);
    expect(carried).toContain("carried-crate");
    expect(carried).not.toContain('data-object="crate"');
    const given = render(<MapView map={crates} robot={crates.robot} crates={["drone"]} />);
    expect(given).toContain("held-crate");
    expect(given).not.toContain("carried-crate");
    expect(describeMap(crates, crates.robot, false, ["drone"])).toContain(
      "The drone is at column 6, row 4, holding the crate.",
    );
  });

  it("shows the scan with a dashed ring", () => {
    const svg = render(<MapView map={crates} robot={crates.robot} crates={["robot"]} scanning />);
    expect(svg).toContain("scan-ring");
    expect(svg).toContain("stroke-dasharray");
  });
});

describe("MapView with things that are held and lent", () => {
  const map = { ...step11.puzzle.map, beacon: null };
  const lamp = { type: "Lamp", id: 1 };
  const lent = (mutable: boolean) => [
    { item: lamp, owner: "lamp", given: false, borrowedBy: [{ name: "helper", mutable }] },
  ];

  it("draws a dotted tether for & and a solid one for &mut", () => {
    const looking = render(<MapView map={map} robot={map.robot} holdings={lent(false)} />);
    expect(looking).toContain('data-part="tether" data-mutable="false"');
    expect(looking).toContain('stroke-dasharray="0.5 9"');
    const changing = render(<MapView map={map} robot={map.robot} holdings={lent(true)} />);
    expect(changing).toContain('data-part="tether" data-mutable="true"');
    expect(changing).not.toContain('stroke-dasharray="0.5 9"');
  });

  it("says who holds what in its description", () => {
    expect(describeMap(map, map.robot, false, [], lent(true))).toContain(
      "Lamp belongs to lamp, and is borrowed by helper, changing.",
    );
  });

  it("does not draw what has been given away", () => {
    const given = [{ item: lamp, owner: "the pack", given: true, borrowedBy: [] }];
    const svg = render(<MapView map={map} robot={map.robot} holdings={given} />);
    expect(svg).not.toContain("held-item");
  });
});

// Where each tether ends, and where each crate is drawn: the box that it fills.
function tetherEnds(svg: string): Point[] {
  const paths = svg.matchAll(/<g data-part="tether"[^>]*><path d="M\S+ \S+L(\S+) ([\d.-]+)"/g);
  return [...paths].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
}

// A crate is 41.6 wide and 44.8 tall, drawn upwards from its foot.
const box = (x: number, y: number, scale: number) => ({
  left: x - 20.8 * scale,
  right: x + 20.8 * scale,
  top: y - 44.8 * scale,
  bottom: y,
});

function carriedCrates(svg: string) {
  const spot = /transform:translate\((\S+)px, (\S+)px\)/.exec(svg);
  const found = svg.matchAll(
    /data-part="carried-crate" data-crate="(\d+)" transform="translate\((\S+) (\S+)\) scale\((\S+)\)"/g,
  );
  return new Map(
    [...found].map(([, id, x, y, scale]) => [
      Number(id),
      box(Number(spot?.[1]) + Number(x), Number(spot?.[2]) + Number(y), Number(scale)),
    ]),
  );
}

const onBox = (point: Point | undefined, within: ReturnType<typeof box> | undefined) =>
  point !== undefined &&
  within !== undefined &&
  point.x >= within.left &&
  point.x <= within.right &&
  point.y >= within.top &&
  point.y <= within.bottom;

// The picture of each frame of a program that lends a crate.
function lending(source: string, puzzle: typeof step43.puzzle) {
  const played = attempt(source, puzzle);
  if (played.kind !== "program") throw new Error("The program was refused.");
  return played.frames
    .filter((frame) => frame.holdings.some((holding) => holding.borrowedBy.length > 0))
    .map((frame) => ({
      lent: frame.holdings.filter((holding) => holding.borrowedBy.length > 0),
      svg: render(
        <MapView
          map={puzzle.map}
          robot={frame.robot}
          crates={frame.crates}
          holdings={frame.holdings}
        />,
      ),
    }));
}

describe("a tether to a crate of the map", () => {
  const remix = step43.remix ?? step43.puzzle;

  it.each([
    ["the puzzle", step43.puzzle, 1],
    ["the remix", remix, 2],
  ])("ends on the carried crate that is lent, in %s", (_, puzzle, scans) => {
    const found = lending(puzzle.solution, puzzle);
    expect(found).toHaveLength(scans);
    for (const { lent, svg } of found) {
      const [end] = tetherEnds(svg);
      expect(onBox(end, carriedCrates(svg).get(lent[0]?.item.id ?? 0))).toBe(true);
    }
  });

  it("ends at its own crate for each of two that are lent at once", () => {
    const source =
      "let crate_a = pick_up();\nlet crate_b = pick_up();\nlet a = &crate_a;\n" +
      "let b = &crate_b;\nscan(a);\nscan(b);";
    const both = lending(source, remix).find(({ lent }) => lent.length === 2);
    if (!both) throw new Error("No frame lends both crates.");
    const crates = carriedCrates(both.svg);
    const [first, second] = tetherEnds(both.svg);
    expect(crates.size).toBe(2);
    expect(first).not.toEqual(second);
    expect(onBox(first, crates.get(1))).toBe(true);
    expect(onBox(second, crates.get(2))).toBe(true);
    // Neither end is on the other crate.
    expect(onBox(first, crates.get(2))).toBe(false);
    expect(onBox(second, crates.get(1))).toBe(false);
  });

  it("ends on a crate that is still on the ground", () => {
    const { map } = step43.puzzle;
    const holdings = [
      {
        item: { type: "Crate", id: 1 },
        owner: "crate_a",
        given: false,
        borrowedBy: [{ name: "helper", mutable: false }],
      },
    ];
    const svg = render(<MapView map={map} robot={map.robot} holdings={holdings} />);
    const at = /data-object="crate" transform="translate\((\S+) (\S+)\)"/.exec(svg);
    // A crate on the ground stands 6 below the middle of its tile.
    const ground = box(Number(at?.[1]), Number(at?.[2]) + 6, 1);
    expect(onBox(tetherEnds(svg)[0], ground)).toBe(true);
  });
});

describe("the name of an item", () => {
  const holding = [{ item: { type: "Crate", id: 1 }, owner: "base", given: false, borrowedBy: [] }];
  const remix = step43.remix ?? step43.puzzle;

  // The puzzle has several, so this one is numbered even while it is the only one held.
  it.each([
    ["a bay of crates", step46.puzzle.map],
    ["two crates on the map", remix.map],
  ])("is numbered from the start with %s", (_, map) => {
    expect(describeMap(map, map.robot, false, [], holding)).toContain("Crate 1 belongs to base.");
  });

  it("has no number when the puzzle has one of its kind", () => {
    const { map } = step43.puzzle;
    expect(describeMap(map, map.robot, false, [], holding)).toContain("Crate belongs to base.");
  });
});
