// Shapes and colours copied from docs/design/style-c.html.
import type { Facing, Tile } from "../world";
import { HALF_HEIGHT, HALF_WIDTH, PATH_DROP, SIDE_HEIGHT, tileTop } from "./iso";

// The colours of the three faces of a block that can be seen.
type Paint = { left: string; right: string; top: string };

const SKY = "#152b46";
const STAR = "#9fb9d6";
const PLANET = "#f2a65a";
const PLANET_SHADE = "#d9813f";
const PLANET_RING = "#ffe0b0";
const UNDERSIDE_LEFT = "#7a4a3c";
const UNDERSIDE_RIGHT = "#5b342f";
const GRASS = ["#61b480", "#6cc08b"] as const; // alternate, like a chess board
const EARTH: Paint = { left: "#a8674a", right: "#84493a", top: GRASS[0] };
const PATH: Paint = { left: "#c99a62", right: "#a97a4c", top: "#f3d9a4" };
const SAND = ["#e8c77d", "#efd08a"] as const; // dunes, alternate like grass
const TRACKS = "#cfa45c"; // sand pressed down by the crew's treads
const SLEEPER = "#9a6f3a"; // the cross pieces of the tracks
const RAIL = "#5b4a3c"; // the two lines along the tracks
const HOLE = "#7a5326"; // a hole dug in the sand
const MOUND = "#d4ab5e"; // the sand thrown up beside a hole

const WHITE = "#ffffff";
const RED = "#ee5d4c";
const RED_PAINT: Paint = { left: RED, right: "#c43f38", top: "#ff8a75" };
const HULL: Paint = { left: "#d5deec", right: "#aebbd2", top: WHITE };
const ROCK: Paint = { left: "#7f8aa3", right: "#606a86", top: "#aab4c8" };
const CRYSTAL_LIGHT = "#52cfe6";
const CRYSTAL_DARK = "#279fc0";
const GLOW = "#a6f4ff"; // crystal shine and robot eyes
const YELLOW: Paint = { left: "#f7bd35", right: "#d99618", top: "#ffdf7a" };
const NAVY_DARK = "#1c273c";
const NAVY: Paint = { left: "#2a3852", right: NAVY_DARK, top: "#3b4b68" };
const SHADOW = "#8a6a2a"; // see-through, so it works on grass and path
const SUCCESS = "#1f7a4a"; // dark enough for a white tick
const SUCCESS_LIGHT = "#9df0b8";

const STARS: [number, number, number][] = [
  [586, 56, 2],
  [195, 34, 2],
  [505, 341, 1.5],
  [58, 129, 1.5],
  [52, 411, 1.5],
  [381, 254, 1.5],
  [448, 375, 1.5],
  [590, 27, 1.5],
  [131, 141, 1.5],
  [416, 257, 1],
  [455, 542, 1.5],
  [376, 105, 1],
  [151, 311, 2],
  [526, 156, 1],
  [504, 39, 2],
  [286, 205, 1],
  [441, 416, 1.5],
  [511, 170, 1],
  [111, 139, 1.5],
  [280, 462, 1],
  [332, 265, 2],
  [449, 175, 1],
  [349, 259, 1.5],
  [267, 396, 1.5],
  [61, 181, 1.5],
  [271, 103, 1],
  [587, 105, 1],
  [507, 283, 1.5],
  [126, 398, 1.5],
  [479, 534, 2],
  [458, 167, 2],
  [487, 527, 1],
  [292, 358, 1.5],
  [72, 451, 2],
  [530, 536, 2],
  [196, 302, 2],
  [545, 395, 1.5],
  [544, 479, 2],
  [342, 62, 1.5],
  [635, 472, 1.5],
  [561, 355, 1],
  [225, 238, 2],
  [376, 77, 1.5],
  [431, 459, 1.5],
  [426, 516, 1],
  [601, 410, 1],
  [399, 289, 1.5],
  [142, 261, 1.5],
  [219, 206, 1.5],
  [103, 506, 2],
  [161, 64, 1.5],
  [620, 17, 1],
  [325, 407, 1.5],
  [375, 143, 1],
  [609, 522, 1],
  [479, 379, 1],
  [354, 372, 1],
  [366, 520, 2],
  [111, 477, 2],
  [450, 512, 2],
];

// The left, right and top faces, as polygon points.
function Block({ faces, paint }: { faces: Faces; paint: Paint }) {
  const [left, right, top] = faces;
  return (
    <>
      <polygon points={left} fill={paint.left} />
      <polygon points={right} fill={paint.right} />
      <polygon points={top} fill={paint.top} />
    </>
  );
}

export function Backdrop() {
  return (
    <>
      <rect width="640" height="560" rx="12" fill={SKY} />
      <circle cx="545" cy="80" r="52" fill={PLANET} />
      <path d="M493 80a52 52 0 0 0 104 0q-52 26-104 0" fill={PLANET_SHADE} />
      <ellipse cx="545" cy="82" rx="84" ry="13" fill="none" stroke={PLANET_RING} stroke-width="5" />
      <path d="M493 80a52 52 0 0 1 104 0z" fill={PLANET} />
      {STARS.map(([x, y, r]) => (
        <circle cx={x} cy={y} r={r} fill={STAR} />
      ))}
    </>
  );
}

// The rock hanging under a map of this many tiles.
export function Underside({ width, height }: { width: number; height: number }) {
  const west = tileTop({ x: 0, y: height - 1 });
  const south = tileTop({ x: width - 1, y: height - 1 });
  const east = tileTop({ x: width - 1, y: 0 });
  // The lowest corner of the tiles' sides at each end and at the front.
  const drop = HALF_HEIGHT + SIDE_HEIGHT;
  const w = { x: west.x - HALF_WIDTH, y: west.y + drop };
  const s = { x: south.x, y: south.y + HALF_HEIGHT + drop };
  const e = { x: east.x + HALF_WIDTH, y: east.y + drop };
  const at = (from: { x: number; y: number }, x = 0, y = 0) => `${from.x + x},${from.y + y}`;
  const tip = at(s, -40, 38);
  return (
    <>
      <polygon
        points={[at(w), at(s), tip, at(s, -160, 24), at(w, 52, 64)].join(" ")}
        fill={UNDERSIDE_LEFT}
      />
      <polygon
        points={[at(e), at(s), tip, at(s, 128, -16), at(e, -64, 56)].join(" ")}
        fill={UNDERSIDE_RIGHT}
      />
    </>
  );
}

// Rails and sleepers on a tracks tile, so that it differs from sand by shape, not only by
// colour. along is the map's direction they run in. top is the tile's top corner.
function TrackMarks({ top, along }: { top: { x: number; y: number }; along: "x" | "y" }) {
  // A point on the top face: a share of the way along the tracks, and a share across.
  const at = (run: number, across: number) => {
    const [u, v] = along === "x" ? [run, across] : [across, run];
    return {
      x: top.x + HALF_WIDTH * (u - v),
      y: top.y + HALF_HEIGHT * (u + v),
    };
  };
  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x1: a.x,
    y1: a.y,
    x2: b.x,
    y2: b.y,
  });
  return (
    <g data-part="track-marks" stroke-linecap="round">
      {[0.125, 0.375, 0.625, 0.875].map((run) => (
        <line key={run} {...line(at(run, 0.22), at(run, 0.78))} stroke={SLEEPER} stroke-width={4} />
      ))}
      {[0.32, 0.68].map((across) => (
        <line key={across} {...line(at(0, across), at(1, across))} stroke={RAIL} stroke-width={2} />
      ))}
    </g>
  );
}

// Two holes, each with a mound of sand beside it, on a tile that has been dug. They are a
// shape, so they differ from plain sand by more than colour. top is the tile's top corner.
function DigMarks({ top }: { top: { x: number; y: number } }) {
  // A point on the top face, as shares of the way along x and along y.
  const at = (u: number, v: number) => ({
    x: top.x + HALF_WIDTH * (u - v),
    y: top.y + HALF_HEIGHT * (u + v),
  });
  return (
    <g data-part="dig-marks">
      {[
        [0.35, 0.4],
        [0.68, 0.62],
      ].map(([u = 0, v = 0]) => {
        const hole = at(u, v);
        const mound = at(u - 0.12, v - 0.14);
        return (
          <g key={`${u}-${v}`}>
            <ellipse cx={mound.x} cy={mound.y} rx={9} ry={4} fill={MOUND} />
            <ellipse cx={hole.x} cy={hole.y} rx={8} ry={4} fill={HOLE} />
          </g>
        );
      })}
    </g>
  );
}

// The ground of one tile. Things that stand on it are drawn separately. along: which
// way tracks run, for a tracks tile.
export function TileBlock({
  x,
  y,
  tile,
  along = "x",
}: {
  x: number;
  y: number;
  tile: Tile;
  along?: "x" | "y";
}) {
  const drop = tile === "path" ? PATH_DROP : 0;
  const top = tileTop({ x, y });
  const ty = top.y + drop;
  const west = `${top.x - HALF_WIDTH},${ty + HALF_HEIGHT}`;
  const east = `${top.x + HALF_WIDTH},${ty + HALF_HEIGHT}`;
  const south = `${top.x},${ty + 2 * HALF_HEIGHT}`;
  const side = SIDE_HEIGHT - drop;
  const westBelow = `${top.x - HALF_WIDTH},${ty + HALF_HEIGHT + side}`;
  const eastBelow = `${top.x + HALF_WIDTH},${ty + HALF_HEIGHT + side}`;
  const southBelow = `${top.x},${ty + 2 * HALF_HEIGHT + side}`;
  const even = (x + y) % 2 === 0 ? 0 : 1;
  const sand = tile === "sand" || tile === "dug";
  const paint =
    tile === "path"
      ? PATH
      : { ...EARTH, top: tile === "tracks" ? TRACKS : sand ? SAND[even] : GRASS[even] };
  const kind = tile === "path" || sand || tile === "tracks" ? tile : "grass";
  return (
    <g data-tile={kind}>
      <Block
        faces={[
          [westBelow, southBelow, south, west].join(" "),
          [eastBelow, southBelow, south, east].join(" "),
          [`${top.x},${ty}`, east, south, west].join(" "),
        ]}
        paint={paint}
      />
      {tile === "tracks" && <TrackMarks top={{ x: top.x, y: ty }} along={along} />}
      {tile === "dug" && <DigMarks top={{ x: top.x, y: ty }} />}
    </g>
  );
}

// Drawn from the middle of the tile it stands on.
export function Rock() {
  return (
    <>
      <Block
        faces={[
          "-30.4,0 0,15.2 0,-4.8 -30.4,-20",
          "30.4,0 0,15.2 0,-4.8 30.4,-20",
          "0,-35.2 30.4,-20 0,-4.8 -30.4,-20",
        ]}
        paint={ROCK}
      />
      <Block
        faces={[
          "-18,-21 0,-12 0,-28 -18,-37",
          "20,-22 0,-12 0,-28 20,-38",
          "2,-47 20,-38 0,-28 -18,-37",
        ]}
        paint={ROCK}
      />
    </>
  );
}

// Three spikes, each with a light face, a dark face and a shine.
const SPIKES: [string, string, string][] = [
  ["-16,-8 0,0 0,-50", "0,0 16,-8 0,-50", "-16,-8 0,-50 -9.6,-25.9"],
  ["2,-1 16,6 16,-31", "16,6 30,-1 16,-31", "2,-1 16,-31 7.6,-14.3"],
  ["-24,4 -8,12 -8,-50", "-8,12 8,4 -8,-50", "-24,4 -8,-50 -17.6,-18.1"],
];

// Drawn from the middle of the tile it stands on.
export function Crystal() {
  return (
    <>
      {SPIKES.map(([light, dark, shine]) => (
        <Block
          faces={[light, dark, shine]}
          paint={{ left: CRYSTAL_LIGHT, right: CRYSTAL_DARK, top: GLOW }}
        />
      ))}
    </>
  );
}

// The crashed ship, 2 tiles by 2. Drawn from the top corner of its first tile.
// Once launched, it stands on its flames, this far up.
export const LIFT = 95;

export function Ship({ launched = false }: { launched?: boolean }) {
  return (
    <g
      class={launched ? "ship launched" : "ship"}
      style={launched ? { transform: `translateY(-${LIFT}px)` } : undefined}
    >
      {launched && (
        <>
          <polygon points="-40,42 0,62 -20,112" fill={YELLOW.left} />
          <polygon points="8,62 46,42 28,112" fill={YELLOW.left} />
          <polygon points="-22,52 26,52 4,132" fill={RED} />
        </>
      )}
      <Block
        faces={["-62,37 6,71 6,55 -62,21", "20,64 6,71 6,55 20,48", "-48,14 20,48 6,55 -62,21"]}
        paint={RED_PAINT}
      />
      <Block
        faces={["-50,37 4,64 4,18 -50,-9", "52,40 4,64 4,18 52,-6", "-2,-33 52,-6 4,18 -50,-9"]}
        paint={HULL}
      />
      <Block
        faces={[
          "-36,-10 4,10 4,-10 -36,-30",
          "38,-7 4,10 4,-10 38,-27",
          "-2,-47 38,-27 4,-10 -36,-30",
        ]}
        paint={HULL}
      />
      <Block
        faces={[
          "-24.8,-29.6 3.2,-15.6 3.2,-29.6 -24.8,-43.6",
          "27.2,-27.6 3.2,-15.6 3.2,-29.6 27.2,-41.6",
          "-0.8,-55.6 27.2,-41.6 3.2,-29.6 -24.8,-43.6",
        ]}
        paint={RED_PAINT}
      />
      <polygon points="44,32 16,46 16,26 44,12" fill={CRYSTAL_DARK} />
      <polygon points="-38,29 -10,43 -10,23 -38,9" fill={CRYSTAL_LIGHT} />
      <Block
        faces={["-14,63 6,73 6,49 -14,39", "22,65 6,73 6,49 22,41", "2,31 22,41 6,49 -14,39"]}
        paint={RED_PAINT}
      />
    </g>
  );
}

// The yellow pad and flag. Drawn from the middle of the tile it stands on.
export function Beacon() {
  return (
    <>
      <Block
        faces={["-24,0 0,12 0,6 -24,-6", "24,0 0,12 0,6 24,-6", "0,-18 24,-6 0,6 -24,-6"]}
        paint={YELLOW}
      />
      <path d="M0 -6v-64" stroke={WHITE} stroke-width="5" />
      <path d="M2 -70l34 10l-34 14z" fill={RED} />
    </>
  );
}

// Success. A glow round the beacon tile, drawn from the middle of it, under the robot.
export function ReachedGlow() {
  return (
    <g class="reached-fade">
      <ellipse rx="44" ry="22" fill={SUCCESS_LIGHT} fill-opacity="0.45" />
      <ellipse rx="36" ry="18" fill="none" stroke={SUCCESS} stroke-width="5" />
    </g>
  );
}

// Success. A round badge with a tick, drawn from its own middle.
export function ReachedBadge() {
  return (
    <g class="reached-pop">
      <circle r="17" fill={SUCCESS} stroke={WHITE} stroke-width="3" />
      <path
        d="M-8 0.5l5.5 5.5 11-12"
        fill="none"
        stroke={WHITE}
        stroke-width="4.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </g>
  );
}

// The flat top of the head: its middle, and the way from there to its east and south edges.
const HEAD_TOP = {
  middle: { x: -0.4, y: -65.8 },
  east: { x: 13.6, y: 6.8 },
  south: { x: -12.4, y: 6.2 },
};

// The arrow's corners as [along, across], where 1 reaches the edge of the head:
// tail, neck, barb, tip, barb, neck, tail.
const ARROW: [number, number][] = [
  [-0.9, -0.17],
  [0.05, -0.17],
  [0.05, -0.6],
  [0.92, 0],
  [0.05, 0.6],
  [0.05, 0.17],
  [-0.9, 0.17],
];

// Each facing as [how far east, how far south] on the map.
const HEADINGS: Record<Facing, [number, number]> = {
  north: [0, -1],
  east: [1, 0],
  south: [0, 1],
  west: [-1, 0],
};

// The arrow lies flat on the head and points the way the robot faces on the map.
function arrowPoints(facing: Facing): string {
  const [e, s] = HEADINGS[facing];
  const { middle, east, south } = HEAD_TOP;
  return ARROW.map(([along, across]) => {
    const eastward = along * e - across * s;
    const southward = along * s + across * e;
    const x = middle.x + eastward * east.x + southward * south.x;
    const y = middle.y + eastward * east.y + southward * south.y;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}

// The face of the head that the player can see when the robot looks that way.
// North and west are turned away, so they have none.
const VISORS: Partial<Record<Facing, { glass: string; eyes: [number, number][] }>> = {
  east: {
    glass: "22.8,-43.8 3.6,-34.2 3.6,-49.2 22.8,-58.8",
    eyes: [
      [8.4, -43.6],
      [17.6, -48.2],
    ],
  },
  south: {
    glass: "-21.2,-43.8 -2,-34.2 -2,-49.2 -21.2,-58.8",
    eyes: [
      [-6.8, -43.6],
      [-16, -48.2],
    ],
  },
};

type Faces = [string, string, string];

// The same block seen in a mirror. Its sides swap places, so the light stays on the left.
function mirrored([left, right, top]: Faces): Faces {
  const flip = (points: string) =>
    points
      .split(" ")
      .map((point) => {
        const [x, y] = point.split(",");
        return `${-Number(x)},${y}`;
      })
      .join(" ");
  return [flip(right), flip(left), flip(top)];
}

// The robot's feet as it faces east or west.
const FEET: Faces[] = [
  [
    "-8.8,-7.6 15.2,4.4 15.2,-7.6 -8.8,-19.6",
    "23.2,0.4 15.2,4.4 15.2,-7.6 23.2,-11.6",
    "-0.8,-23.6 23.2,-11.6 15.2,-7.6 -8.8,-19.6",
  ],
  ["-24,0 0,12 0,0 -24,-12", "8,8 0,12 0,0 8,-4", "-16,-16 8,-4 0,0 -24,-12"],
];

// Ferro. Drawn from the middle of the tile it stands on.
export function RobotSprite({ facing }: { facing: Facing }) {
  const visor = VISORS[facing];
  // The feet are side by side, so they swing round for north and south.
  const feetTurned = facing === "north" || facing === "south";
  return (
    <>
      <ellipse rx="26" ry="13" fill={SHADOW} fill-opacity="0.35" />
      <g data-part="feet">
        {FEET.map((foot) => (
          <Block faces={feetTurned ? mirrored(foot) : foot} paint={NAVY} />
        ))}
      </g>
      <Block
        faces={[
          "-22.4,-12 0,-0.8 0,-26.8 -22.4,-38",
          "21.6,-11.6 0,-0.8 0,-26.8 21.6,-37.6",
          "-0.8,-48.8 21.6,-37.6 0,-26.8 -22.4,-38",
        ]}
        paint={YELLOW}
      />
      <Block
        faces={[
          "-26.4,-40.4 0.8,-26.8 0.8,-52.8 -26.4,-66.4",
          "25.6,-39.2 0.8,-26.8 0.8,-52.8 25.6,-65.2",
          "-1.6,-78.8 25.6,-65.2 0.8,-52.8 -26.4,-66.4",
        ]}
        paint={YELLOW}
      />
      {visor && (
        <g data-part="visor">
          <polygon points={visor.glass} fill={NAVY_DARK} />
          {visor.eyes.map(([x, y]) => (
            <circle cx={x} cy={y} r="3.4" fill={GLOW} />
          ))}
        </g>
      )}
      <polygon data-part="arrow" points={arrowPoints(facing)} fill={NAVY_DARK} />
      {/* The antenna stands at the back corner of the head, clear of the arrow. */}
      <path d="M-1.3 -75.6v-14" stroke={NAVY_DARK} stroke-width="3" />
      <circle cx="-1.3" cy="-92.6" r="5" fill={RED} stroke={NAVY_DARK} stroke-width="1.5" />
    </>
  );
}

const CRATE: Paint = { left: "#c98748", right: "#a0652f", top: "#e9b06f" };
const CRATE_STRAPS = ["#f3d9a4", "#d9b67c"] as const;
const DRONE: Paint = { left: "#8d6bea", right: "#6a4ac2", top: "#b79bff" };
const ROTOR = "#e4edf8";
const DRONE_SHADOW = "#c9a86e";

// A wooden crate with two straps. Drawn from the middle of its base.
export function Crate() {
  return (
    <>
      <Block
        faces={[
          "-20.8,-10.4 0,0 0,-24 -20.8,-34.4",
          "20.8,-10.4 0,0 0,-24 20.8,-34.4",
          "0,-44.8 20.8,-34.4 0,-24 -20.8,-34.4",
        ]}
        paint={CRATE}
      />
      <polygon points="-12.8,-6.4 -8,-4 -8,-28 -12.8,-30.4" fill={CRATE_STRAPS[0]} />
      <polygon points="12.8,-6.4 8,-4 8,-28 12.8,-30.4" fill={CRATE_STRAPS[1]} />
    </>
  );
}

// The middle of a crate's left edge, from its foot. A line can end here and cross no crate.
export const CRATE_SIDE = { x: -20, y: -22.4 };

// Where the foot of a crate is, from the middle of the tile: on the ground, or under the drone.
export const GROUND_CRATE = { x: 0, y: 6 };
export const DRONE_CRATE = { x: 0, y: -3.6 };

// Where the foot of a carried crate is, from the middle of Ferro's tile. Each one more is
// held above the last.
export const carriedAt = (level: number) => ({ x: -30, y: -14 - level * 24, scale: 0.62 });

// A crate on the ground. Drawn from the middle of the tile it stands on.
export function GroundCrate() {
  return (
    <>
      <ellipse rx="24" ry="12" fill={SHADOW} fill-opacity="0.35" />
      <g transform={`translate(${GROUND_CRATE.x} ${GROUND_CRATE.y})`}>
        <Crate />
      </g>
    </>
  );
}

// Ferro's claw holds the crate at its side. Drawn from the middle of Ferro's tile.
export function CarriedCrate({ id, level }: { id: number; level: number }) {
  const { x, y, scale } = carriedAt(level);
  return (
    <g data-part="carried-crate" data-crate={id} transform={`translate(${x} ${y}) scale(${scale})`}>
      <Crate />
    </g>
  );
}

const ROTORS: [number, number][] = [
  [0, -86],
  [32, -70],
  [-32, -70],
  [0, -54],
];

// A cargo drone, as in style C, holding the crate under it when it has been given one.
// Drawn from the middle of the tile it hovers over.
export function Drone({ holding }: { holding: boolean }) {
  return (
    <>
      <ellipse rx="24" ry="12" fill={DRONE_SHADOW} />
      {holding && (
        <g data-part="held-crate" transform={`translate(${DRONE_CRATE.x} ${DRONE_CRATE.y})`}>
          <Crate />
        </g>
      )}
      <Block
        faces={[
          "-22.4,-48 0,-36.8 0,-54.8 -22.4,-66",
          "22.4,-48 0,-36.8 0,-54.8 22.4,-66",
          "0,-77.2 22.4,-66 0,-54.8 -22.4,-66",
        ]}
        paint={DRONE}
      />
      {ROTORS.map(([x, y]) => (
        <>
          <ellipse cx={x} cy={y} rx="16" ry="6" fill={ROTOR} />
          <ellipse cx={x} cy={y} rx="3" ry="3" fill={NAVY_DARK} />
        </>
      ))}
      <circle cx="-11.2" cy="-51.4" r="5" fill={WHITE} />
      <circle cx="-11.2" cy="-51.4" r="2.4" fill={NAVY_DARK} />
    </>
  );
}

// Ferro's scanner at work: a ring of light round its tile, drawn from the middle of it.
// The dashes mean it is not shown by colour alone.
export function ScanRing() {
  return (
    <ellipse
      data-part="scan-ring"
      rx="38"
      ry="19"
      fill={GLOW}
      fill-opacity="0.25"
      stroke={CRYSTAL_DARK}
      stroke-width="3"
      stroke-dasharray="6 4"
    />
  );
}

const CACHE: Paint = { left: "#6f8a6a", right: "#556e52", top: "#91ad8b" }; // a supply box
const CACHE_BAND = "#3f4f3d";
const DIAL = "#e6e9ef";
const MAST: Paint = { left: "#b8c2d4", right: "#8e9ab0", top: "#dbe2ee" };
const MAST_LINE = "#5d6880";

// Bo's buried supplies: a box half sunk in the sand, with a band round it and a dial on
// its lid, which open_cache turns. Drawn from the middle of the tile it stands on.
export function Cache() {
  return (
    <>
      <ellipse rx="30" ry="15" fill={SHADOW} fill-opacity="0.35" />
      <Block
        faces={["-28,-2 0,12 0,-6 -28,-20", "28,-2 0,12 0,-6 28,-20", "0,-34 28,-20 0,-6 -28,-20"]}
        paint={CACHE}
      />
      <polygon points="-28,-10 0,4 0,0 -28,-14" fill={CACHE_BAND} />
      <polygon points="28,-10 0,4 0,0 28,-14" fill={CACHE_BAND} />
      <ellipse cy="-20" rx="10" ry="5" fill={DIAL} stroke={CACHE_BAND} stroke-width="2" />
      <path d="M0 -20l6 -3" stroke={CACHE_BAND} stroke-width="2.5" stroke-linecap="round" />
    </>
  );
}

// The radio mast of the signal tower: a tall frame on a footing, with cross pieces, a dish
// and a red light on top. Drawn from the middle of the tile it stands on.
export function RadioMast() {
  const rungs = [-30, -52, -74, -96];
  return (
    <>
      <ellipse rx="24" ry="12" fill={SHADOW} fill-opacity="0.35" />
      <Block
        faces={["-18,0 0,9 0,1 -18,-8", "18,0 0,9 0,1 18,-8", "0,-17 18,-8 0,1 -18,-8"]}
        paint={MAST}
      />
      <g stroke={MAST_LINE} stroke-width="3" stroke-linecap="round" fill="none">
        <path d="M-12 -6L-3 -118M12 -6L3 -118" />
        {rungs.map((y, index) => {
          // The legs come together towards the top, so each rung is a little shorter.
          const half = 12 - (9 * (-y - 6)) / 112;
          const next = rungs[index + 1];
          const nextHalf = next === undefined ? half : 12 - (9 * (-next - 6)) / 112;
          return (
            <g key={y}>
              <path d={`M${-half} ${y}H${half}`} />
              {next !== undefined && <path d={`M${-half} ${y}L${nextHalf} ${next}`} />}
            </g>
          );
        })}
      </g>
      <path
        d="M4 -92q16 -2 18 14q-14 4 -18 -14z"
        fill={MAST.top}
        stroke={MAST_LINE}
        stroke-width="2"
      />
      <circle cy="-122" r="5" fill={RED} stroke={NAVY_DARK} stroke-width="1.5" />
    </>
  );
}
