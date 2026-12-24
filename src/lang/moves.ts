// The ownership errors that need only to know what may have happened before: a value used
// after it was moved (E0382) or before it has one (E0381), a second value for a variable
// that is not mut (E0384) and a &mut of one (E0596). It does this as rustc's borrow
// checker does, on the graph from cfg.ts.
import { forEachChild, type Expr } from "./ast";
import type { Choice, Local, Point } from "./cfg";
import { Flow, writes, type At } from "./flow";
import { Unsupported } from "./lexer";
import { Moves, type Site } from "./reaching";
import type { Diagnostic, Span } from "./types";

// One bit for each variable.
type State = { empty: bigint; given: bigint }; // may have no value; may have had one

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

// A point, as a key for sets.
const place = (block: number, index: number) => `${block}:${index}`;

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
        statement.kind === "expr" && statement.semicolon && places.has(range(statement.expr.span)),
    );
    return found || (expr.tail !== null && assigns(expr.tail, places));
  }
  // To rustc a for is a loop around one instruction that holds the body, so seen from
  // outside only its range is looked into.
  if (expr.kind === "for") {
    return assigns(expr.start, places) || (expr.end !== null && assigns(expr.end, places));
  }
  let found = false;
  forEachChild(expr, (child) => (found ||= assigns(child, places)));
  return found;
}

const range = ({ start, end }: Span) => `${start}:${end}`;
const contains = (outer: Span, inner: Span) => outer.start <= inner.start && inner.end <= outer.end;
const comesAfter = (a: Span, b: Span) =>
  a.start > b.start || (a.start === b.start && a.end > b.end);

// The points that give a variable a value, in the order of the blocks.
type Given = { point: Point; block: number }[];
type Writes = Map<Local, Given>;

function writesByVariable(flow: Flow): Writes {
  const found: Writes = new Map();
  for (const block of flow.blocks) {
    for (const point of flow.points(block)) {
      const local = writes(point);
      if (!local) continue;
      const list = found.get(local);
      if (list) list.push({ point, block });
      else found.set(local, [{ point, block }]);
    }
  }
  return found;
}

// rustc's three ways to say that a variable may have no value. Which one depends on the
// instructions that give it one, given here, and on where the ifs and loops around those
// are.
function emptyWords(flow: Flow, given: Given, use: At, span: Span, choices: Choice[]): string {
  const before = flow.leadingTo(use.block);
  const reaching = given.filter(({ block }) => flow.joined(block, use.block) || before.has(block));
  const places = new Set(given.map(({ point }) => range(point.span)));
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

// Where rustc comes to each error, as it walks through the body.
export type Found = Map<Diagnostic, number>;

// The variable that each error is about.
export type Concerns = Map<Diagnostic, Local>;

class Ownership {
  private readonly bit = new Map<Local, bigint>();
  private readonly other: Diagnostic[] = [];
  private readonly moved: Diagnostic[] = [];
  private readonly lent: Lends = new Map();
  private readonly emptyReported = new Set<Local>();
  // The sets of moves already reported, each with its error, and whether that is about
  // what the variable refers to.
  private readonly movesReported = new Map<string, { error: Diagnostic; deref: boolean }>();
  private readonly moves: Moves;
  private writes: Writes | null = null; // worked out when a value is first found empty

  constructor(
    private readonly flow: Flow,
    private readonly found: Found,
    private readonly concerns: Concerns,
  ) {
    this.moves = new Moves(flow);
    flow.graph.variables.forEach((local, index) => this.bit.set(local, 1n << BigInt(index)));
  }

  check(): { errors: Diagnostic[]; lends: Lends } {
    const starts = states(this.flow, this.bit);
    for (const block of this.flow.blocks) {
      const state = { ...(starts[block] ?? { empty: 0n, given: 0n }) };
      this.flow.points(block).forEach((point, index) => {
        this.point(point, { block, index }, state);
        apply(state, point, this.bit);
      });
    }
    return { errors: [...this.other, ...this.moved], lends: this.lent };
  }

  private has(set: bigint, local: Local): boolean {
    return (set & (this.bit.get(local) ?? 0n)) !== 0n;
  }

  private point(point: Point, at: At, state: State): void {
    if (point.kind === "assign") {
      const { to, span } = point;
      if (!to.mutable && this.has(state.given, to)) this.assignedTwice(to, at, span);
      return;
    }
    if (point.kind === "storageStart" || point.kind === "storageEnd") return;
    if (point.kind === "branch" || point.kind === "activate") return;
    const { from, span } = point;
    // What a reference points to may be changed even though the reference may not.
    const lentToChange = point.kind === "borrow" && point.mutable && !point.deref;
    if (lentToChange && !from.mutable && this.has(state.given, from)) this.lentToChange(from, span);
    if (this.has(state.empty, from)) this.empty(from, at, span, point);
  }

  private empty(local: Local, at: At, span: Span, point: Point): void {
    const borrowed = point.kind === "borrow";
    const sites = this.moves.before(local, at, span, this.flow.graph.parameters);
    // The same moves as before: no error.
    if (sites.length > 0 && this.moves.follows(local, at)) {
      this.moves.note(local, at);
      return;
    }
    const name = local.name ?? "";
    if (sites.length === 0) {
      if (this.emptyReported.has(local)) return;
      this.emptyReported.add(local);
      this.writes ??= writesByVariable(this.flow);
      const given = this.writes.get(local) ?? [];
      const how = emptyWords(this.flow, given, at, span, this.flow.graph.choices);
      this.add(at, local, {
        code: "E0381",
        message: `used binding \`${name}\` ${how}`,
        plain: `${name} has no value yet on line ${span.line}. Give it one before you use it.`,
        span,
        related: [{ span: local.span, label: "binding declared here but left uninitialized" }],
      });
      return;
    }
    this.moves.note(local, at);
    const error: Diagnostic = {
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
    };
    this.concerns.set(error, local);
    this.addMoved(error, sites, borrowed && point.deref);
  }

  // rustc reports one error for the same moves. It keeps the first that it comes to, but
  // a later one about what the variable refers to takes its place.
  private addMoved(error: Diagnostic, sites: Site[], deref: boolean): void {
    const key = sites
      .map(({ at }) => place(at.block, at.index))
      .sort()
      .join();
    const first = this.movesReported.get(key);
    if (!first) {
      this.movesReported.set(key, { error, deref });
      this.moved.push(error);
      return;
    }
    // The order that rustc finds two or more moves in comes from how it numbers its
    // blocks, which we do not copy.
    if (sites.length > 1) {
      const what = "a value given away on more than one path and then used twice";
      throw new Unsupported(error.span, what);
    }
    if (deref && !first.deref) {
      this.moved[this.moved.indexOf(first.error)] = error;
      this.movesReported.set(key, { error, deref });
    }
  }

  private add(at: At, local: Local, error: Diagnostic): void {
    this.concerns.set(error, local);
    this.other.push(error);
    this.found.set(error, this.flow.position(at));
  }

  private assignedTwice(local: Local, at: At, span: Span): void {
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
    this.add(at, local, {
      code: "E0384",
      message: `${what} \`${name}\``,
      plain: `${name} was made without mut, so its value cannot change on line ${span.line}. ${advice}`,
      span,
      related: [{ span: local.span, label: "made here without mut" }],
    });
  }

  private lentToChange(local: Local, span: Span): void {
    const sites = this.lent.get(local);
    if (sites) sites.push(span);
    else this.lent.set(local, [span]);
  }
}

// Each variable lent out for changes though not made with mut, and where that is done.
export type Lends = Map<Local, Span[]>;

// rustc puts every &mut of one variable into one error. It says nothing of one that starts
// where unsaid holds.
export function lendErrors(lends: Lends, unsaid: Set<number>, concerns: Concerns): Diagnostic[] {
  const errors: Diagnostic[] = [];
  for (const [local, all] of lends) {
    const sites = all.filter(({ start }) => !unsaid.has(start));
    const [first] = sites;
    if (!first) continue;
    const name = local.name ?? "";
    const advice =
      local.origin === "let"
        ? `Write let mut ${name} on line ${local.span.line}.`
        : `Write let mut ${name} = ${name}; before you lend it.`;
    const error: Diagnostic = {
      code: "E0596",
      message: `cannot borrow \`${name}\` as mutable, as it is not declared as mutable`,
      plain: `${name} was made without mut, so it cannot be lent out for changes on line ${first.line}. ${advice}`,
      // With more than one, rustc points at where the variable is made.
      span: sites.length > 1 ? local.span : first,
      related: sites.map((span) => ({ span, label: "cannot borrow as mutable" })),
    };
    concerns.set(error, local);
    errors.push(error);
  }
  return errors;
}

// The errors of one body, but for those of lending, which borrows.ts has a say in.
// found is given where rustc comes to each, and concerns the variable of each.
export function checkMoves(
  flow: Flow,
  found: Found,
  concerns: Concerns,
): { errors: Diagnostic[]; lends: Lends } {
  return new Ownership(flow, found, concerns).check();
}
