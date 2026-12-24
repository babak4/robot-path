// Which moves of one variable may be why it has no value at a place. A walk back from
// there stops at each move and each new value. As in rustc, the steps back round a loop
// are taken only if no other way shows a move, and the value was there on every way in.
//
// One answer is worked out for all the places at once, block by block, so that a value
// used thousands of times is not walked back from thousands of times. Past the first few
// variables, it is worked out for the rest at once too, so that thousands of values are
// not walked through the blocks one by one.
import type { Graph, Local, Point } from "./cfg";
import { writes, type At, type Flow } from "./flow";
import { Unsupported } from "./lexer";
import type { Span } from "./types";

type Move = Point & { kind: "move" };

// Whether a point takes the value out of its variable. What a reference refers to, or a
// list holds, cannot be given away at all, which is an error of its own.
export const leaves = (point: Point): point is Move =>
  point.kind === "move" && !/[*[]/.test(point.path);

export type Site = { point: Move; at: At; back: boolean };

// A point that moves the variable or gives it a value. move numbers the moves.
type Touch = { index: number; move: number | null };

// A set of bits for the start of each block.
type Sets = bigint[];

// A set of thousands of bits is large. Most blocks change nothing, so one that says the
// same as another is kept as the same set and not as a copy of it.
const union = (a: bigint, b: bigint) => (a === 0n ? b : b === 0n || a === b ? a : a | b);
const without = (set: bigint, taken: bigint) => {
  const gone = set === 0n ? set : set & taken;
  return gone === 0n ? set : set ^ gone;
};

// What each block does. A set of moves loses the bits in kill on its way through, and then
// gains those in gen. touched has a bit for each variable that the block does things to.
type Effects = { kill: bigint[]; gen: bigint[]; touched: bigint[] };

// The moves that may reach the start of each block, one bit for each, and the bits that
// changed in each pass over the blocks.
type Reach = { sets: Sets; changed: bigint[] };

// Walks of the blocks for some variables together. A bit in onward and any stands for one
// of their moves, and a bit in clean for one of the variables.
type Group = {
  effects: Effects;
  onward: Reach | null; // without the steps back round a loop
  any: Reach | null; // by any way
  clean: Sets | null; // the variables that a way from the start leaves alone
};

// Past these, a program takes too long to check. No player writes one.
const MOST_MOVES_AT_ONCE = 64;
const MOST_BLOCKS_LOOKED_AT = 20_000_000;

// The first variables asked about are each walked alone, which is all that most programs
// need. Each block costs more the more variables are walked at once, so only the rest are
// walked together.
const MOST_WALKED_ALONE = 8;

class Variable {
  readonly touches = new Map<number, Touch[]>(); // by block, in order
  readonly moves: { point: Move; at: At }[] = [];
  // Where the variable was found moved, by block, in order.
  readonly uses = new Map<number, number[]>();
  // The blocks of touches and of uses, each list in the order of flow.blocks.
  touchedIn: number[] | null = null;
  readonly usedIn: number[] = [];
  // The walks it is part of, once it is, and where its moves and its own bit are there.
  group: Group | null = null;
  offset = 0;
  number = 0;
  // The walks that have been counted against the limit for this variable.
  readonly counted = new Set<"onward" | "clean" | "any">();

  // The bits for its moves, among those of its group.
  mask(): bigint {
    return ((1n << BigInt(this.moves.length)) - 1n) << BigInt(this.offset);
  }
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
  private alone = 0; // the variables walked by themselves
  private looked = 0;

  constructor(private readonly flow: Flow) {
    for (const block of flow.blocks) {
      flow.points(block).forEach((point, index) => {
        // Only a variable with a name is ever asked about. Values on their way somewhere
        // are many, and would make every set of bits far larger.
        if (leaves(point) && point.from.name !== null) {
          const variable = this.of(point.from);
          this.touch(variable, block, { index, move: variable.moves.length });
          variable.moves.push({ point, at: { block, index } });
        }
        // A storageEnd forgets the value too, but nothing can use it after that.
        const written = writes(point);
        if (written && written.name !== null) {
          this.touch(this.of(written), block, { index, move: null });
        }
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

  private groupOf(variable: Variable): Group {
    if (variable.group) return variable.group;
    if (this.alone++ < MOST_WALKED_ALONE) return this.group([variable]);
    return this.group([...this.variables.values()].filter((other) => !other.group));
  }

  // Gets walks ready for these variables. The last thing done to a variable in a block is
  // what is left of it at the end.
  private group(variables: Variable[]): Group {
    const effects: Effects = { kill: [], gen: [], touched: [] };
    const group: Group = { effects, onward: null, any: null, clean: null };
    const { kill, gen, touched } = effects;
    let offset = 0;
    variables.forEach((variable, number) => {
      variable.group = group;
      variable.number = number;
      variable.offset = offset;
      offset += variable.moves.length;
      const mask = variable.mask();
      const bit = 1n << BigInt(number);
      for (const [block, touches] of variable.touches) {
        touched[block] = union(touched[block] ?? 0n, bit);
        kill[block] = union(kill[block] ?? 0n, mask);
        const move = touches.at(-1)?.move ?? null;
        if (move !== null) {
          gen[block] = union(gen[block] ?? 0n, 1n << BigInt(variable.offset + move));
        }
      }
    });
    return group;
  }

  private count(blocks: number, span: Span): void {
    this.looked += blocks;
    if (this.looked > MOST_BLOCKS_LOOKED_AT) {
      throw new Unsupported(span, "this many values given away in one program");
    }
  }

  private spread({ kill, gen }: Effects, onward: boolean): Reach {
    const { flow } = this;
    const sets: Sets = [];
    const changed: bigint[] = [];
    for (let again = true; again;) {
      again = false;
      let moved = 0n;
      for (const block of flow.blocks) {
        const before = sets[block] ?? 0n;
        let found = before;
        for (const from of flow.previous(block)) {
          // A step back to a block that the one we are in always comes before goes round
          // a loop.
          if (onward && flow.blockDominates(block, from)) continue;
          let out = sets[from] ?? 0n;
          const killed = kill[from];
          if (killed !== undefined) out = without(out, killed) | (gen[from] ?? 0n);
          found = union(found, out);
        }
        if (found === before) continue;
        sets[block] = found;
        // Without the steps back, each block comes after all that lead to it.
        if (onward) continue;
        moved |= found ^ before;
        again = true;
      }
      changed.push(moved);
    }
    return { sets, changed };
  }

  // The moves of one variable in the set for a block. The limit counts the blocks that a
  // walk for this variable alone would look at: a walk is over once a pass changes nothing
  // of the variable's.
  private reached(variable: Variable, walk: "onward" | "any", block: number, span: Span): bigint {
    const first = !variable.counted.has(walk);
    variable.counted.add(walk);
    // Nothing is done to it, so there is no move to find, and one pass would show that.
    if (variable.touches.size === 0) {
      if (first) this.count(this.flow.blocks.length, span);
      return 0n;
    }
    const group = this.groupOf(variable);
    const reach = (group[walk] ??= this.spread(group.effects, walk === "onward"));
    const mask = variable.mask();
    if (first) {
      let passes = 1;
      while (((reach.changed[passes - 1] ?? 0n) & mask) !== 0n) passes++;
      this.count(passes * this.flow.blocks.length, span);
    }
    return ((reach.sets[block] ?? 0n) & mask) >> BigInt(variable.offset);
  }

  private cleanSets({ touched }: Effects): Sets {
    const { flow } = this;
    const clean: Sets = [];
    for (const block of flow.blocks) {
      // At the start every variable has been left alone, so every bit is set.
      let found = block === 0 ? -1n : 0n;
      for (const from of flow.previous(block)) {
        if (flow.blockDominates(block, from)) continue;
        const taken = touched[from];
        const out = clean[from] ?? 0n;
        found = union(found, taken === undefined ? out : without(out, taken));
      }
      clean[block] = found;
    }
    return clean;
  }

  // Whether a way from the start to this block leaves the variable alone.
  private cleanFromStart(variable: Variable, block: number, span: Span): boolean {
    if (!variable.counted.has("clean")) {
      variable.counted.add("clean");
      this.count(this.flow.blocks.length, span);
    }
    // There is a way to every block, and it does nothing to a variable never touched.
    if (variable.touches.size === 0) return true;
    const group = this.groupOf(variable);
    const clean = (group.clean ??= this.cleanSets(group.effects));
    return ((clean[block] ?? 0n) & (1n << BigInt(variable.number))) !== 0n;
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
    const onward = this.reached(variable, "onward", use.block, span);
    if (onward !== 0n) return this.sites(variable, onward, false, span);
    if (!parameters.includes(local) && this.cleanFromStart(variable, use.block, span)) return [];
    return this.sites(variable, this.reached(variable, "any", use.block, span), true, span);
  }

  // Remembers a place where the variable was found moved. The places are noted in the
  // order of flow.blocks, and in the order of each block.
  note(local: Local, { block, index }: At): void {
    const { uses, usedIn } = this.of(local);
    const list = uses.get(block);
    if (list) list.push(index);
    else {
      uses.set(block, [index]);
      usedIn.push(block);
    }
  }

  // Whether the only way to a use leads from one of the places noted, with nothing done
  // to the variable and no other way in between. Then a walk back from either finds the
  // same moves in the same order.
  follows(local: Local, use: At): boolean {
    const variable = this.of(local);
    if (variable.uses.size === 0) return false;
    const here = this.last(variable, use.block, use.index);
    if (here !== null) return here;
    const above = this.above(variable, use.block);
    return above !== null && this.last(variable, above, this.flow.points(above).length) === true;
  }

  // Whether the last thing before a place in its block, if anything, is one of the places
  // noted and not something done to the variable.
  private last(variable: Variable, block: number, index: number): boolean | null {
    const touches = variable.touches.get(block) ?? [];
    const touch = touches[lastBefore(touches, index, (item) => item.index)];
    const noted = variable.uses.get(block) ?? [];
    const seen = noted[lastBefore(noted, index, (item) => item)];
    // A move that is itself a place noted is looked at before it is noted.
    if (seen !== undefined && (!touch || seen > touch.index)) return true;
    return touch ? false : null;
  }

  // The nearest block that has a touch or a place noted, going back from a block for as
  // long as there is one way in. A variable is moved in one block and used thousands of
  // blocks on, so this looks through the variable's own blocks, not the ones between.
  private above(variable: Variable, block: number): number | null {
    const { flow } = this;
    const rank = (of: number) => flow.rank(of);
    const top = rank(flow.onlyWayFrom(block));
    variable.touchedIn ??= [...variable.touches.keys()].sort((a, b) => rank(a) - rank(b));
    let nearest: number | null = null;
    for (const list of [variable.touchedIn, variable.usedIn]) {
      for (let i = lastBefore(list, rank(block), rank); i >= 0; i--) {
        const other = list[i] ?? 0;
        if (rank(other) < top) break;
        // One that does not dominate the block is on another way, out of a branch.
        if (!flow.blockDominates(other, block)) continue;
        if (nearest === null || rank(other) > rank(nearest)) nearest = other;
        break;
      }
    }
    return nearest;
  }
}
