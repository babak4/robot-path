// Walks of the control-flow graph from cfg.ts, shared by the ownership checks.
import type { Graph, Point } from "./cfg";

export type At = { block: number; index: number }; // index of a point, or one past the last

// The local that a point writes, if it writes one.
export const writes = (point: Point) => ("to" in point ? point.to : null);

// The blocks that a run can reach, each before the blocks that only come after it, and in
// the same order as rustc takes them.
function order(graph: Graph): number[] {
  const seen = new Set([0]);
  const done: number[] = [];
  const stack = [{ block: 0, left: graph.blocks[0]?.next.length ?? 0 }];
  for (let top = stack.at(-1); top; top = stack.at(-1)) {
    if (top.left === 0) {
      stack.pop();
      done.push(top.block);
      continue;
    }
    top.left -= 1;
    const next = graph.blocks[top.block]?.next[top.left];
    if (next === undefined || seen.has(next)) continue;
    seen.add(next);
    stack.push({ block: next, left: graph.blocks[next]?.next.length ?? 0 });
  }
  return done.reverse();
}

// The ways through a graph.
export class Flow {
  readonly blocks: number[];
  private readonly before: number[][];
  // When a walk of the dominator tree enters and leaves each block.
  private readonly entered: number[] = [];
  private readonly left: number[] = [];
  private readonly starts = new Map<number, number>();
  private readonly ranks = new Map<number, number>();

  constructor(readonly graph: Graph) {
    this.blocks = order(graph);
    this.before = graph.blocks.map(() => []);
    for (const block of [...this.blocks].sort((a, b) => a - b)) {
      for (const next of this.next(block)) this.before[next]?.push(block);
    }
    this.number(this.dominators());
  }

  // The order in which rustc numbers what it finds in the blocks: all that the true way
  // out of a branch leads to, before the false way.
  numberingOrder(): number[] {
    const seen = new Set<number>();
    const found: number[] = [];
    const stack = [0];
    for (let block = stack.pop(); block !== undefined; block = stack.pop()) {
      if (seen.has(block)) continue;
      seen.add(block);
      found.push(block);
      for (const next of this.next(block)) stack.push(next);
    }
    return found;
  }

  // Where rustc comes to a place as it walks through the body.
  position({ block, index }: At): number {
    if (this.ranks.size === 0) this.blocks.forEach((of, rank) => this.ranks.set(of, rank));
    return (this.ranks.get(block) ?? 0) * 0x100000 + index;
  }

  next(block: number): number[] {
    return this.graph.blocks[block]?.next ?? [];
  }

  points(block: number): Point[] {
    return this.graph.blocks[block]?.points ?? [];
  }

  previous(block: number): number[] {
    return this.before[block] ?? [];
  }

  // Each block's closest block that every path to it goes through.
  private dominators(): number[] {
    const rank: number[] = [];
    this.blocks.forEach((block, index) => (rank[block] = index));
    const closest: number[] = [0];
    const meet = (first: number, second: number) => {
      let a = first;
      let b = second;
      while (a !== b) {
        while ((rank[a] ?? 0) > (rank[b] ?? 0)) a = closest[a] ?? 0;
        while ((rank[b] ?? 0) > (rank[a] ?? 0)) b = closest[b] ?? 0;
      }
      return a;
    };
    for (let changed = true; changed;) {
      changed = false;
      for (const block of this.blocks.slice(1)) {
        const known = this.previous(block).filter((from) => closest[from] !== undefined);
        const found = known.reduce(meet);
        if (closest[block] !== found) {
          closest[block] = found;
          changed = true;
        }
      }
    }
    return closest;
  }

  private number(closest: number[]): void {
    const under: number[][] = this.graph.blocks.map(() => []);
    for (const block of this.blocks.slice(1)) under[closest[block] ?? 0]?.push(block);
    let time = 0;
    const stack = [{ block: 0, next: 0 }];
    this.entered[0] = time;
    for (let top = stack.at(-1); top; top = stack.at(-1)) {
      const child = under[top.block]?.[top.next++];
      if (child === undefined) {
        this.left[top.block] = ++time;
        stack.pop();
      } else {
        this.entered[child] = ++time;
        stack.push({ block: child, next: 0 });
      }
    }
  }

  blockDominates(first: number, second: number): boolean {
    return (
      (this.entered[first] ?? 0) <= (this.entered[second] ?? 0) &&
      (this.left[second] ?? 0) <= (this.left[first] ?? 0)
    );
  }

  dominates(first: At, second: At): boolean {
    if (first.block === second.block) return first.index <= second.index;
    return this.blockDominates(first.block, second.block);
  }

  // The blocks from whose end some path leads to the start of this one.
  leadingTo(block: number): Set<number> {
    const found = new Set<number>();
    const stack = [block];
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      for (const from of this.previous(at)) {
        if (!found.has(from)) stack.push(from);
        found.add(from);
      }
    }
    return found;
  }

  // Whether two blocks are one to rustc, which joins a block to the only one that leads
  // to it by a plain jump.
  joined(first: number, second: number): boolean {
    return this.start(first) === this.start(second);
  }

  private start(block: number): number {
    let at = block;
    const passed = new Set([at]);
    let start = this.starts.get(at);
    while (start === undefined) {
      const [from, ...others] = this.previous(at);
      const before = from === undefined ? undefined : this.graph.blocks[from];
      const alone = from !== undefined && others.length === 0 && !passed.has(from);
      if (!alone || before?.called || before?.next.length !== 1) start = at;
      else {
        at = from;
        passed.add(at);
        start = this.starts.get(at);
      }
    }
    for (const found of passed) this.starts.set(found, start);
    return start;
  }

  // Whether a block is one way out of a branch, with no call or jump since.
  inArm(block: number): boolean {
    const [from, ...others] = this.previous(this.start(block));
    return from !== undefined && others.length === 0 && this.next(from).length === 2;
  }

  // Whether some path leads from the end of one block to the start of another. onward
  // leaves out the steps back to the start of a loop.
  leads(from: number, to: number, onward = false): boolean {
    const seen = new Set<number>();
    const stack = [from];
    for (let block = stack.pop(); block !== undefined; block = stack.pop()) {
      for (const next of this.next(block)) {
        if (onward && this.blockDominates(next, block)) continue;
        if (next === to) return true;
        if (!seen.has(next)) stack.push(next);
        seen.add(next);
      }
    }
    return false;
  }
}
