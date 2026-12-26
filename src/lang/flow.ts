// Walks of the control-flow graph from cfg.ts, shared by the ownership checks.
import type { Graph, Point } from "./cfg";

export type At = { block: number; index: number }; // index of a point, or one past the last

// The local that a point writes, if it writes one. A new value for a part of one is not
// one for the local.
export const writes = (point: Point) =>
  "to" in point && !(point.kind === "assign" && point.path !== "") ? point.to : null;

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
  private readonly ranks: number[] = []; // the place of each block in blocks
  private readonly closest: number[];
  private readonly under: number[][]; // the blocks that each block is the closest to
  private heads: number[] | null = null; // the start of the outermost loop around each
  // For climbing the dominator tree in a few steps: how far down each block is in it, and
  // a block some way above to jump to.
  private readonly depth: number[] = [0];
  private readonly jumps: number[] = [0];
  private readonly leading = new Map<number, Set<number>>(); // see onwardTo
  private readonly tops: number[] = []; // see onlyWayFrom

  constructor(readonly graph: Graph) {
    this.blocks = order(graph);
    this.blocks.forEach((block, rank) => (this.ranks[block] = rank));
    this.before = graph.blocks.map(() => []);
    for (const block of [...this.blocks].sort((a, b) => a - b)) {
      for (const next of this.next(block)) this.before[next]?.push(block);
    }
    this.closest = this.dominators();
    this.under = graph.blocks.map(() => []);
    for (const block of this.blocks.slice(1)) this.under[this.closest[block] ?? 0]?.push(block);
    this.number();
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
    return this.rank(block) * 0x100000 + index;
  }

  // Its place in blocks.
  rank(block: number): number {
    return this.ranks[block] ?? 0;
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
    const closest: number[] = [0];
    const meet = (first: number, second: number) => {
      let a = first;
      let b = second;
      while (a !== b) {
        while (this.rank(a) > this.rank(b)) a = closest[a] ?? 0;
        while (this.rank(b) > this.rank(a)) b = closest[b] ?? 0;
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

  private number(): void {
    let time = 0;
    const stack = [{ block: 0, next: 0 }];
    this.entered[0] = time;
    for (let top = stack.at(-1); top; top = stack.at(-1)) {
      const child = this.under[top.block]?.[top.next++];
      if (child === undefined) {
        this.left[top.block] = ++time;
        stack.pop();
      } else {
        this.entered[child] = ++time;
        this.hang(child, top.block);
        stack.push({ block: child, next: 0 });
      }
    }
  }

  // Sets the jump of a block under above. Two jumps of one length in a row make one of
  // twice that and one more, so that a climb of n blocks takes about log n steps.
  private hang(block: number, above: number): void {
    const depth = (of: number) => this.depth[of] ?? 0;
    const near = this.jumps[above] ?? 0;
    const far = this.jumps[near] ?? 0;
    this.depth[block] = depth(above) + 1;
    this.jumps[block] = depth(above) - depth(near) === depth(near) - depth(far) ? far : above;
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

  // The first of the run of blocks that ends with this one, where each is the only way to
  // the next.
  onlyWayFrom(block: number): number {
    if (this.tops.length === 0) {
      // The only way to a block comes before it in blocks.
      for (const at of this.blocks) {
        const [from, ...others] = this.previous(at);
        this.tops[at] = from === undefined || others.length > 0 ? at : (this.tops[from] ?? at);
      }
    }
    return this.tops[block] ?? block;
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

  // Whether some path leads from the end of one block to the start of another. onward
  // leaves out the steps back to the start of a loop.
  leads(from: number, to: number, onward = false): boolean {
    if (this.leadsOnward(from, to)) return true;
    if (onward) return false;
    // Any other way goes back to the start of a loop that `from` is in, and the start of
    // the outermost of those leads on to wherever the start of an inner one does.
    const head = this.head(from);
    return head !== undefined && (head === to || this.leadsOnward(head, to));
  }

  // leads, without the steps back. Each step on goes to a block later in blocks. This is
  // asked once for each use of a value that has moved and each place that gives a value,
  // so it must not walk the way from one block to the other each time.
  private leadsOnward(from: number, to: number): boolean {
    if (this.rank(from) >= this.rank(to)) return false;
    if (this.blockDominates(from, to)) return true;
    // Every way from `from` to `to` goes through the block that is just under the fork
    // of the two, on the side of `to`.
    return this.onwardTo(this.childAbove(this.fork(from, to), to)).has(from);
  }

  // The lowest block above `from` in the dominator tree that dominates `to` too.
  private fork(from: number, to: number): number {
    let at = from;
    for (;;) {
      const above = this.closest[at] ?? 0;
      if (this.blockDominates(above, to)) return above;
      const far = this.jumps[at] ?? 0;
      at = this.blockDominates(far, to) ? above : far;
    }
  }

  // The blocks with a way to the goal that takes no step back, as far up as the closest
  // block that every way to the goal goes through. Worked out once for each goal.
  private onwardTo(goal: number): Set<number> {
    let found = this.leading.get(goal);
    if (found) return found;
    found = new Set();
    const top = this.closest[goal];
    const stack = [goal];
    for (let block = stack.pop(); block !== undefined; block = stack.pop()) {
      for (const from of this.previous(block)) {
        if (this.rank(from) >= this.rank(block) || found.has(from)) continue;
        found.add(from);
        if (from !== top) stack.push(from);
      }
    }
    this.leading.set(goal, found);
    return found;
  }

  // Which of the blocks just under `above` dominates `block`. They are in the order that
  // the walk of the dominator tree enters them.
  private childAbove(above: number, block: number): number {
    const children = this.under[above] ?? [];
    let low = 0;
    let high = children.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((this.entered[children[middle] ?? 0] ?? 0) <= (this.entered[block] ?? 0)) low = middle;
      else high = middle - 1;
    }
    return children[low] ?? 0;
  }

  hasLoop(): boolean {
    return this.blocks.some((block) => this.head(block) !== undefined);
  }

  // Where the outermost loop around a block starts, if one is around it.
  private head(block: number): number | undefined {
    if (this.heads) return this.heads[block];
    const heads: number[] = [];
    // A loop around another starts earlier, so it is met first here.
    for (const start of this.blocks) {
      const back = this.previous(start).filter((from) => this.blockDominates(start, from));
      if (back.length === 0) continue;
      const head = (heads[start] ??= start);
      for (let at = back.pop(); at !== undefined; at = back.pop()) {
        if (heads[at] !== undefined) continue;
        heads[at] = head;
        back.push(...this.previous(at));
      }
    }
    this.heads = heads;
    return heads[block];
  }
}
