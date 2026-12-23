// Which moves of one variable may be why it has no value at a place. A walk back from
// there stops at each move and each new value. As in rustc, the steps back round a loop
// are taken only if no other way shows a move, and the value was there on every way in.
//
// One answer is worked out for all the places at once, block by block, so that a value
// used thousands of times is not walked back from thousands of times.
import type { Graph, Local, Point } from "./cfg";
import { writes, type At, type Flow } from "./flow";
import { Unsupported } from "./lexer";
import type { Span } from "./types";

type Move = Point & { kind: "move" };

export type Site = { point: Move; at: At; back: boolean };

// A point that moves the variable or gives it a value. move numbers the moves.
type Touch = { index: number; move: number | null };

// The moves of one variable that may reach the start of each block, one bit for each.
type Reach = bigint[];

// Past these, a program takes too long to check. No player writes one.
const MOST_MOVES_AT_ONCE = 64;
const MOST_BLOCKS_LOOKED_AT = 20_000_000;

class Variable {
  readonly touches = new Map<number, Touch[]>(); // by block, in order
  readonly moves: { point: Move; at: At }[] = [];
  // Where the variable was found moved, by block, in order.
  readonly uses = new Map<number, number[]>();
  onward: Reach | null = null; // without the steps back round a loop
  any: Reach | null = null; // by any way
  clean: boolean[] | null = null; // whether a way from the start leaves it alone
}

// The number of the last thing in an ordered list that comes before index, or -1.
function lastBefore<T>(list: T[], index: number, of: (item: T) => number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const item = list[middle];
    if (item !== undefined && of(item) < index) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export class Moves {
  private readonly variables = new Map<Local, Variable>();
  private looked = 0;

  constructor(private readonly flow: Flow) {
    for (const block of flow.blocks) {
      flow.points(block).forEach((point, index) => {
        if (point.kind === "move") {
          const variable = this.of(point.from);
          this.touch(variable, block, { index, move: variable.moves.length });
          variable.moves.push({ point, at: { block, index } });
        }
        // A storageEnd forgets the value too, but nothing can use it after that.
        const written = writes(point);
        if (written) this.touch(this.of(written), block, { index, move: null });
      });
    }
  }

  private of(local: Local): Variable {
    let variable = this.variables.get(local);
    if (!variable) this.variables.set(local, (variable = new Variable()));
    return variable;
  }

  private touch(variable: Variable, block: number, touch: Touch): void {
    const list = variable.touches.get(block);
    if (list) list.push(touch);
    else variable.touches.set(block, [touch]);
  }

  private count(blocks: number, span: Span): void {
    this.looked += blocks;
    if (this.looked > MOST_BLOCKS_LOOKED_AT) {
      throw new Unsupported(span, "this many values given away in one program");
    }
  }

  // What is left of a set of moves at the end of a block.
  private out(variable: Variable, block: number, start: bigint): bigint {
    const last = variable.touches.get(block)?.at(-1);
    if (!last) return start;
    return last.move === null ? 0n : 1n << BigInt(last.move);
  }

  private spread(variable: Variable, onward: boolean, span: Span): Reach {
    const { flow } = this;
    const reach: Reach = [];
    for (let changed = true; changed;) {
      changed = false;
      this.count(flow.blocks.length, span);
      for (const block of flow.blocks) {
        let found = reach[block] ?? 0n;
        const before = found;
        for (const from of flow.previous(block)) {
          // A step back to a block that the one we are in always comes before goes round
          // a loop.
          if (onward && flow.blockDominates(block, from)) continue;
          found |= this.out(variable, from, reach[from] ?? 0n);
        }
        if (found === before) continue;
        reach[block] = found;
        // Without the steps back, each block comes after all that lead to it.
        changed = !onward;
      }
    }
    return reach;
  }

  private cleanFromStart(variable: Variable, span: Span): boolean[] {
    const { flow } = this;
    const clean: boolean[] = [];
    this.count(flow.blocks.length, span);
    for (const block of flow.blocks) {
      clean[block] =
        block === 0 ||
        flow
          .previous(block)
          .some(
            (from) =>
              !flow.blockDominates(block, from) && clean[from] && !variable.touches.has(from),
          );
    }
    return clean;
  }

  private sites(variable: Variable, set: bigint, back: boolean, span: Span): Site[] {
    const found: Site[] = [];
    let left = set;
    while (left !== 0n) {
      const lowest = left & -left;
      left ^= lowest;
      const move = variable.moves[lowest.toString(2).length - 1];
      if (move) found.push({ ...move, back });
      if (found.length > MOST_MOVES_AT_ONCE) {
        throw new Unsupported(span, "a value given away on this many different paths");
      }
    }
    return found;
  }

  // The moves that may be why the variable has no value at this place.
  before(local: Local, use: At, span: Span, parameters: Graph["parameters"]): Site[] {
    const variable = this.of(local);
    const inBlock = variable.touches.get(use.block) ?? [];
    const last = inBlock[lastBefore(inBlock, use.index, ({ index }) => index)];
    if (last) {
      const move = last.move === null ? undefined : variable.moves[last.move];
      return move ? [{ ...move, back: false }] : [];
    }
    variable.onward ??= this.spread(variable, true, span);
    const onward = variable.onward[use.block] ?? 0n;
    if (onward !== 0n) return this.sites(variable, onward, false, span);
    if (!parameters.includes(local)) {
      variable.clean ??= this.cleanFromStart(variable, span);
      if (variable.clean[use.block]) return [];
    }
    variable.any ??= this.spread(variable, false, span);
    return this.sites(variable, variable.any[use.block] ?? 0n, true, span);
  }

  // Remembers a place where the variable was found moved.
  note(local: Local, { block, index }: At): void {
    const { uses } = this.of(local);
    const list = uses.get(block);
    // The places are noted in the order of each block.
    if (list) list.push(index);
    else uses.set(block, [index]);
  }

  // Whether the only way to a use leads from one of the places noted, with nothing done
  // to the variable and no other way in between. Then a walk back from either finds the
  // same moves in the same order.
  follows(local: Local, use: At): boolean {
    const variable = this.of(local);
    if (variable.uses.size === 0) return false;
    let { block, index } = use;
    for (;;) {
      const touches = variable.touches.get(block) ?? [];
      const touch = touches[lastBefore(touches, index, (item) => item.index)];
      const noted = variable.uses.get(block) ?? [];
      const seen = noted[lastBefore(noted, index, (item) => item)];
      // A move that is itself a place noted is looked at before it is noted.
      if (seen !== undefined && (!touch || seen > touch.index)) return true;
      if (touch) return false;
      const [from, ...others] = this.flow.previous(block);
      // Every block that can be reached leads back to the first, so this ends.
      if (from === undefined || others.length > 0) return false;
      block = from;
      index = this.flow.points(from).length;
    }
  }
}
