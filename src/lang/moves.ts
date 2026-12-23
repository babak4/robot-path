// The ownership errors that need only to know what may have happened before: a value used
// after it was moved (E0382) or before it has one (E0381), a second value for a variable
// that is not mut (E0384) and a &mut of one (E0596). It does this as rustc's borrow
// checker does, on the graph from cfg.ts.
import { forEachChild, type Expr } from "./ast";
import type { Choice, Graph, Local, Point } from "./cfg";
import { Unsupported } from "./lexer";
import type { Diagnostic, Span } from "./types";

type At = { block: number; index: number }; // index of a point, or one past the last

type Site = { point: Point & { kind: "move" }; at: At; back: boolean };

// One bit for each variable.
type State = { empty: bigint; given: bigint }; // may have no value; may have had one

const writes = (point: Point): Local | null => ("to" in point ? point.to : null);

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

class Flow {
  readonly blocks: number[];
  private readonly before: number[][];
  // When a walk of the dominator tree enters and leaves each block.
  private readonly entered: number[] = [];
  private readonly left: number[] = [];

  constructor(readonly graph: Graph) {
    this.blocks = order(graph);
    this.before = graph.blocks.map(() => []);
    for (const block of [...this.blocks].sort((a, b) => a - b)) {
      for (const next of this.next(block)) this.before[next]?.push(block);
    }
    this.number(this.dominators());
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

// What a point does to the variables.
function apply(state: State, point: Point, bit: Map<Local, bigint>): void {
  if (point.kind === "move") state.empty |= bit.get(point.from) ?? 0n;
  if (point.kind === "storageEnd") {
    state.empty |= bit.get(point.local) ?? 0n;
    state.given &= ~(bit.get(point.local) ?? 0n);
  }
  const written = writes(point);
  const mask = written && bit.get(written);
  if (mask) {
    state.empty &= ~mask;
    state.given |= mask;
  }
}

// The state at the start of each block: what holds on any way there.
function states(flow: Flow, bit: Map<Local, bigint>): State[] {
  let all = 0n;
  let given = 0n;
  for (const mask of bit.values()) all |= mask;
  for (const parameter of flow.graph.parameters) given |= bit.get(parameter) ?? 0n;

  const starts: State[] = [];
  starts[0] = { empty: all & ~given, given };
  for (let changed = true; changed;) {
    changed = false;
    for (const block of flow.blocks) {
      const start = starts[block];
      if (!start) continue;
      const end = { ...start };
      for (const point of flow.points(block)) apply(end, point, bit);
      for (const next of flow.next(block)) {
        const old = starts[next];
        const merged = {
          empty: end.empty | (old?.empty ?? 0n),
          given: end.given | (old?.given ?? 0n),
        };
        if (old && old.empty === merged.empty && old.given === merged.given) continue;
        starts[next] = merged;
        changed = true;
      }
    }
  }
  return starts;
}

// The moves that may be why a variable has no value at a place: a walk back from there
// that stops at each move and each new value. As in rustc, the steps back round a loop are
// taken only if no other way shows a move, and the value was there on every way in.
function movesBefore(flow: Flow, local: Local, use: At, reverse: boolean): Site[] {
  const found: Site[] = [];
  const seen = new Set<string>();
  const forward: At[] = [];
  const backward: At[] = [];

  const previous = ({ block, index }: At): At[] => {
    if (index > 0) return [{ block, index: index - 1 }];
    const blocks = flow.previous(block).map((from) => ({
      block: from,
      index: flow.points(from).length,
    }));
    return reverse ? blocks.reverse() : blocks;
  };

  // Whether the walk goes no further back from here.
  const stops = (at: At, back: boolean): boolean => {
    const key = `${at.block}:${at.index}`;
    if (seen.has(key)) return true;
    seen.add(key);
    const point = flow.points(at.block)[at.index];
    if (!point) return false;
    if (point.kind === "move" && point.from === local) {
      found.push({ point, at, back });
      return true;
    }
    return writes(point) === local;
  };

  const sort = (from: At) => {
    for (const at of previous(from)) (flow.dominates(use, at) ? backward : forward).push(at);
  };

  let reachedStart = false;
  sort(use);
  for (let at = forward.pop(); at; at = forward.pop()) {
    if (stops(at, false)) continue;
    if (previous(at).length === 0) reachedStart = true;
    sort(at);
  }
  if ((flow.graph.parameters.includes(local) || !reachedStart) && found.length === 0) {
    for (let at = backward.pop(); at; at = backward.pop()) {
      if (!stops(at, true)) backward.push(...previous(at));
    }
  }
  return found;
}

// Where and how a moved value left, in words for the player.
function movedWords(flow: Flow, local: Local, sites: Site[], use: At, line: number): string {
  const name = local.name ?? "";
  const inOrder = [...sites].sort((a, b) => a.point.span.start - b.point.span.start);
  // Whether the move can get to the use without going round a loop.
  const onward = ({ at }: Site) =>
    (at.block === use.block && at.index < use.index) || flow.leads(at.block, use.block, true);
  const site = inOrder.find(onward) ?? inOrder[0];
  if (!site) return "";
  const moved = site.point.span.line;
  if (!onward(site) && flow.leads(use.block, site.at.block)) {
    return `${name} moves on line ${moved} the first time round the loop, so it is not there the next time.`;
  }
  const after = `on line ${moved}, so it cannot be used on line ${line}.`;
  const to = site.point.to.goes;
  if (to.kind === "argument" && to.givenTo) {
    return `you gave ${name} to ${to.givenTo} on line ${moved}, so the robot no longer has it on line ${line}.`;
  }
  if (to.kind === "argument") return `${name} moved into ${to.call} ${after}`;
  if (to.kind === "variable") return `${name} moved into ${to.name} ${after}`;
  return `${name} moved ${after}`;
}

// Whether one of the expression's instructions that ends in ";" is at one of these
// places. rustc looks no deeper into an instruction than that.
function assigns(expr: Expr, places: Set<string>): boolean {
  if (expr.kind === "block") {
    const found = expr.statements.some(
      (statement) =>
        statement.kind === "expr" && statement.semicolon && places.has(place(statement.expr.span)),
    );
    return found || (expr.tail !== null && assigns(expr.tail, places));
  }
  let found = false;
  forEachChild(expr, (child) => (found ||= assigns(child, places)));
  return found;
}

const place = ({ start, end }: Span) => `${start}:${end}`;
const contains = (outer: Span, inner: Span) => outer.start <= inner.start && inner.end <= outer.end;
const comesAfter = (a: Span, b: Span) =>
  a.start > b.start || (a.start === b.start && a.end > b.end);

// rustc's three ways to say that a variable may have no value. Which one depends on the
// instructions that give it one, and on where the ifs and loops around those are.
function emptyWords(flow: Flow, local: Local, use: At, span: Span, choices: Choice[]): string {
  const given = flow.blocks.flatMap((block) =>
    flow.points(block).flatMap((point) => (writes(point) === local ? [{ point, block }] : [])),
  );
  const reaching = given.filter(({ block }) => block === use.block || flow.leads(block, use.block));
  const places = new Set(given.map(({ point }) => place(point.span)));
  const marked = choices.some(({ first, second, onlyFirst, onlySecond }) => {
    const inFirst = assigns(first, places);
    const inSecond = second !== null && assigns(second, places);
    let marks: Span[] = [];
    if (inFirst !== inSecond) marks = inFirst ? onlyFirst : onlySecond;
    return marks.some((mark) => comesAfter(mark, span) && !contains(mark, span));
  });
  if (!marked && reaching.some(({ point }) => !contains(point.span, span))) {
    return "is possibly-uninitialized";
  }
  const elsewhere = given.some(({ point }) => !contains(point.span, span));
  return elsewhere && reaching.length === 0
    ? "isn't initialized on any path leading to this point"
    : "isn't initialized";
}

class Ownership {
  private readonly flow: Flow;
  private readonly bit = new Map<Local, bigint>();
  private readonly other: Diagnostic[] = [];
  private readonly moved: Diagnostic[] = [];
  // rustc puts every &mut of one variable into one error.
  private readonly lent = new Map<Local, Diagnostic>();
  private readonly emptyReported = new Set<Local>();
  // The sets of moves already reported, in the two orders that rustc might find them in.
  private readonly movesReported = [new Set<string>(), new Set<string>()];

  constructor(graph: Graph) {
    this.flow = new Flow(graph);
    graph.variables.forEach((local, index) => this.bit.set(local, 1n << BigInt(index)));
  }

  check(): Diagnostic[] {
    const starts = states(this.flow, this.bit);
    for (const block of this.flow.blocks) {
      const state = { ...(starts[block] ?? { empty: 0n, given: 0n }) };
      this.flow.points(block).forEach((point, index) => {
        this.point(point, { block, index }, state);
        apply(state, point, this.bit);
      });
    }
    const found = [...this.other, ...this.moved, ...this.lent.values()];
    return found.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  }

  private has(set: bigint, local: Local): boolean {
    return (set & (this.bit.get(local) ?? 0n)) !== 0n;
  }

  private point(point: Point, at: At, state: State): void {
    if (point.kind === "assign") {
      const { to, span } = point;
      if (!to.mutable && this.has(state.given, to)) this.assignedTwice(to, span);
      return;
    }
    if (point.kind === "storageEnd" || point.kind === "branch") return;
    const { from, span } = point;
    const lentToChange = point.kind === "borrow" && point.mutable;
    if (lentToChange && !from.mutable && this.has(state.given, from)) this.lentToChange(from, span);
    if (this.has(state.empty, from)) this.empty(from, at, span, point.kind === "borrow");
  }

  private empty(local: Local, at: At, span: Span, borrowed: boolean): void {
    const sites = movesBefore(this.flow, local, at, false);
    const name = local.name ?? "";
    if (sites.length === 0) {
      if (this.emptyReported.has(local)) return;
      this.emptyReported.add(local);
      const how = emptyWords(this.flow, local, at, span, this.flow.graph.choices);
      this.other.push({
        code: "E0381",
        message: `used binding \`${name}\` ${how}`,
        plain: `${name} has no value yet on line ${span.line}. Give it one before you use it.`,
        span,
        related: [{ span: local.span, label: "binding declared here but left uninitialized" }],
      });
      return;
    }
    if (this.reported(local, at, sites, span)) return;
    this.moved.push({
      code: "E0382",
      message: `${borrowed ? "borrow" : "use"} of moved value: \`${name}\``,
      plain: movedWords(this.flow, local, sites, at, span.line),
      span,
      related: sites
        .slice()
        .sort((a, b) => a.point.span.start - b.point.span.start)
        .map(({ point, back }) => ({
          span: point.span,
          label: back ? "value moved here, in previous iteration of loop" : "value moved here",
        })),
    });
  }

  // rustc reports one error for the same moves, found in the same order.
  private reported(local: Local, at: At, sites: Site[], span: Span): boolean {
    const key = (list: Site[]) => list.map(({ at }) => `${at.block}:${at.index}`).join();
    const orders = [sites, sites.length > 1 ? movesBefore(this.flow, local, at, true) : sites];
    const [first, second] = orders.map((list, i) => this.movesReported[i]?.has(key(list)) ?? false);
    // We do not know the order that rustc has, only that it is one of these two.
    if (first !== second) {
      throw new Unsupported(span, "a value given away on more than one path and then used twice");
    }
    orders.forEach((list, i) => this.movesReported[i]?.add(key(list)));
    return first ?? false;
  }

  private assignedTwice(local: Local, span: Span): void {
    const name = local.name ?? "";
    const line = local.span.line;
    const advice =
      local.origin === "let"
        ? `Write let mut ${name} on line ${line}.`
        : `Write let mut ${name} = ${name}; before you change it.`;
    const what =
      local.origin === "parameter"
        ? "cannot assign to immutable argument"
        : "cannot assign twice to immutable variable";
    this.other.push({
      code: "E0384",
      message: `${what} \`${name}\``,
      plain: `${name} was made without mut, so its value cannot change on line ${span.line}. ${advice}`,
      span,
      related: [{ span: local.span, label: "made here without mut" }],
    });
  }

  private lentToChange(local: Local, span: Span): void {
    const lending = { span, label: "cannot borrow as mutable" };
    const found = this.lent.get(local);
    if (found) {
      // With more than one, rustc points at where the variable is made.
      found.span = local.span;
      found.related.push(lending);
      return;
    }
    const name = local.name ?? "";
    const advice =
      local.origin === "let"
        ? `Write let mut ${name} on line ${local.span.line}.`
        : `Write let mut ${name} = ${name}; before you lend it.`;
    this.lent.set(local, {
      code: "E0596",
      message: `cannot borrow \`${name}\` as mutable, as it is not declared as mutable`,
      plain: `${name} was made without mut, so it cannot be lent out for changes on line ${span.line}. ${advice}`,
      span,
      related: [lending],
    });
  }
}

// The errors of one body, in the order rustc gives them.
export function checkMoves(graph: Graph): Diagnostic[] {
  return new Ownership(graph).check();
}
