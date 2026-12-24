import type { Holding } from "../lang";
import { itemName, type MapSpec, type Position } from "../world";
import { Crate } from "./sprites";

const NAVY = "#1c2b4a";
const WHITE = "#ffffff";
const TETHER = "#ffe08a";
const STACK = 24; // how far apart the things that Ferro holds are, one above the other
const LETTER = 7.2; // the width of one letter of a label
const WIDTH = 640; // of the picture

// Where the thing at this place in the stack is, from the middle of Ferro's tile.
const heldAt = (index: number) => ({ x: -34, y: -22 - index * STACK });
const labelWidth = (text: string) => text.length * LETTER + 14;

function Label({ text, borrower = false }: { text: string; borrower?: boolean }) {
  const width = labelWidth(text);
  return (
    <>
      <rect
        x={-width / 2}
        y={-10}
        width={width}
        height={20}
        rx={borrower ? 10 : 4}
        fill={borrower ? TETHER : WHITE}
        stroke={NAVY}
        stroke-width="1.5"
      />
      <text class="map-label" text-anchor="middle" y="4" fill={NAVY}>
        {text}
      </text>
    </>
  );
}

// What Ferro holds, one above the other at its side. Drawn from the middle of its tile.
export function HeldItems({ holdings, map }: { holdings: Holding[]; map: MapSpec }) {
  return (
    <>
      {holdings.map((holding, index) => {
        const { x, y } = heldAt(index);
        const name = itemName(holding, map);
        return (
          <g key={name} data-part="held-item" transform={`translate(${x} ${y})`}>
            {holding.item.type === "Crate" ? (
              <>
                <g transform="translate(0 12) scale(0.5)">
                  <Crate />
                </g>
                <text class="map-label" text-anchor="middle" x="-20" y="6" fill={NAVY}>
                  {holding.item.id}
                </text>
              </>
            ) : (
              <Label text={name} />
            )}
          </g>
        );
      })}
    </>
  );
}

type Props = {
  holdings: Holding[];
  map: MapSpec;
  held: Holding[]; // those that HeldItems draws
  spot: Position; // the middle of Ferro's tile
  crateEnd: (holding: Holding) => Position | null; // where a line to a crate of the map ends
};

// A line from each borrower to what it has borrowed: solid if it may change it, and dotted
// if it only looks.
export function Tethers({ holdings, map, held, spot, crateEnd }: Props) {
  // To the left of the item and its words, so that the line crosses neither.
  const endOf = (holding: Holding): Position | null => {
    const index = held.indexOf(holding);
    if (index < 0) return crateEnd(holding);
    const { x, y } = heldAt(index);
    const side = holding.item.type === "Crate" ? 30 : labelWidth(itemName(holding, map)) / 2;
    return { x: spot.x + x - side, y: spot.y + y };
  };
  const lines = holdings
    .flatMap((holding) => {
      const to = endOf(holding);
      return to ? holding.borrowedBy.map((borrower) => ({ ...borrower, to })) : [];
    })
    .map((line, index) => {
      const half = labelWidth(line.name) / 2;
      const x = Math.min(Math.max(spot.x - 110, half + 4), WIDTH - half - 4);
      return { ...line, key: `${line.name} ${index}`, from: { x, y: spot.y - 92 - index * 26 } };
    });
  return (
    <>
      {/* A dark line under a light one, so that it shows on the sky and on the ground. */}
      {lines.map(({ key, mutable, from, to }) => (
        <g key={key} data-part="tether" data-mutable={mutable}>
          {[
            { color: NAVY, width: 7 },
            { color: TETHER, width: 3.5 },
          ].map(({ color, width }) => (
            <path
              key={color}
              d={`M${from.x} ${from.y}L${to.x} ${to.y}`}
              stroke={color}
              stroke-width={width}
              stroke-linecap="round"
              stroke-dasharray={mutable ? undefined : "0.5 9"}
            />
          ))}
        </g>
      ))}
      {lines.map(({ key, name, from }) => (
        <g key={key} transform={`translate(${from.x} ${from.y})`}>
          <Label text={name} borrower />
        </g>
      ))}
    </>
  );
}
