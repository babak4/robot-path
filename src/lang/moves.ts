// The ownership errors that need only to know what may have happened before: a value used
// after it was moved (E0382) or before it has one (E0381), a second value for a variable
// that is not mut (E0384) and a &mut of one (E0596). It does this as rustc's borrow
// checker does, on the graph from cfg.ts.
import { forEachChild, type Expr } from "./ast";
import { describePart, overlaps, type Choice, type Local, type Path, type Point } from "./cfg";
import { Flow, writes, type At } from "./flow";
import { Unsupported } from "./lexer";
import { leaves, Moves, type Site } from "./reaching";
import type { Diagnostic, Span } from "./types";

// One bit for each variable.
type State = { empty: bigint; given: bigint }; // may have no value; may have had one

// What a point does to the variables.
function apply(state: State, point: Point, bit: Map<Local, bigint>): void {
  if (leaves(point)) state.empty |= bit.get(point.from) ?? 0n;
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

// How to make a parameter, or a name in a pattern, one that can change.
const changeable = ({ name }: Local, what: string) =>
  name === "self"
    ? "Write mut self in the brackets of the method."
    : `Write let mut ${name} = ${name}; before you ${what} it.`;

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
  if (to.kind === "drop") return `you dropped ${name} ${after}`;
  if (to.kind === "for") {
    return `the for loop took ${name} ${after} Write &${name} in the for, to only lend it.`;
  }
  if (to.kind === "method") return `.${to.name}() took ${name} ${after}`;
  if (to.kind === "argument") return `${name} moved into ${to.call} ${after}`;
  if (site.point.matched) {
    return `the pattern took what is in ${name} into ${to.kind === "variable" ? to.name : "a name"} ${after} Write &${name} there, to only look.`;
  }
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
  const reaching = given.filter(
    ({ block }) => flow.joined(block, use.block) || flow.leads(block, use.block),
  );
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
  private parts: Map<Local, Path[]> | null = null; // see tracked
  private readonly matched = new Set<number>(); // where the matches with an E0507 look
  // The sets of moves already reported, each with its error, and the part of the variable
  // that was used.
  private readonly movesReported = new Map<
    string,
    { error: Diagnostic; path: Path; assigned: boolean }
  >();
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
      if (point.path !== "") return this.changed(point, at, state);
      if (!to.mutable && this.has(state.given, to)) this.assignedTwice(to, at, span);
      return;
    }
    if (point.kind === "storageStart" || point.kind === "storageEnd") return;
    if (point.kind === "branch" || point.kind === "activate") return;
    const { from, span } = point;
    if (point.kind === "borrow" && point.mutable && point.behind) {
      this.throughShared(point.from, point.path, at, span, "borrow");
    }
    if (point.kind === "move" && /[*[]/.test(point.path)) this.notItsOwn(point, at);
    // What a reference points to may be changed even though the reference may not.
    const lentToChange =
      point.kind === "borrow" && point.mutable && !point.path.includes("*") && from.name !== null;
    if (lentToChange && !from.mutable && this.has(state.given, from)) {
      this.lentToChange(from, point.path, span);
    }
    // rustc marks the whole of a += where its value is found to be gone.
    const marked = point.kind === "copy" && point.whole ? point.whole : span;
    if (this.has(state.empty, from)) this.empty(from, at, marked, point);
  }

  // A part of a variable is given a new value, or what a reference refers to is.
  private changed(point: Point & { kind: "assign" }, at: At, state: State): void {
    const { to, path, behind, span } = point;
    if (to.name === null) return;
    if (behind) this.throughShared(to, path, at, span, "assign");
    else if (!to.mutable && !path.includes("*") && this.has(state.given, to)) {
      this.changedWithoutMut(to, path, at, span);
    }
    if (this.has(state.empty, to)) this.empty(to, at, span, point);
  }

  // A change through a &, which can only be used to look.
  private throughShared(
    local: Local,
    path: Path,
    at: At,
    span: Span,
    how: "assign" | "borrow",
  ): void {
    const part = describePart(local, path);
    const name = local.name ?? "";
    const what =
      how === "assign"
        ? `cannot assign to \`${part}\`,`
        : `cannot borrow \`${part}\` as mutable, as it`;
    const done = how === "assign" ? "changed" : "lent out for changes";
    this.add(at, local, {
      code: how === "assign" ? "E0594" : "E0596",
      message: `${what} ${how === "assign" ? "which is" : "is"} behind a \`&\` reference`,
      plain:
        name === "self"
          ? `this method takes &self, so it can only look. Nothing in self can be ${done} on line ${span.line}. Write &mut self in its brackets.`
          : `${name} is a & reference, so it can only be used to look. What it refers to cannot be ${done} on line ${span.line}. Use &mut where ${name} is made.`,
      span,
      related: [{ span: local.span, label: "this reference can only look" }],
    });
  }

  private changedWithoutMut(local: Local, path: Path, at: At, span: Span): void {
    const name = local.name ?? "";
    const line = local.span.line;
    const advice =
      local.origin === "let"
        ? `Write let mut ${name} on line ${line}.`
        : changeable(local, "change");
    this.add(at, local, {
      code: "E0594",
      message: `cannot assign to \`${describePart(local, path)}\`, as \`${name}\` is not declared as mutable`,
      plain: `${name} was made without mut, so nothing in it can change on line ${span.line}. ${advice}`,
      span,
      related: [{ span: local.span, label: "made here without mut" }],
    });
  }

  // A value that is only borrowed is given away.
  private notItsOwn(point: Point & { kind: "move" }, at: At): void {
    const { from, path, behind, matched, slice } = point;
    // rustc points at what the pattern is held against, once for all its names.
    const span = matched ?? point.span;
    if (matched) {
      if (this.matched.has(matched.start)) return;
      this.matched.add(matched.start);
    }
    if (from.itemOf !== undefined) {
      const plain = `a Vec keeps its items, so an index can only look at one on line ${span.line}. Lend the item with & before it.`;
      const message = `cannot move out of index of \`${from.itemOf}\``;
      return this.add(at, from, { code: "E0507", message, plain, span, related: [] });
    }
    if (slice !== undefined) {
      const plain = `a list keeps its items, so an index can only look at one on line ${span.line}. Lend the item with & before it.`;
      const message = `cannot move out of type \`${slice}\`, a non-copy slice`;
      return this.add(at, from, { code: "E0508", message, plain, span, related: [] });
    }
    if (from.name === null) {
      throw new Unsupported(span, "a value given away that a reference with no name refers to");
    }
    const { name } = from;
    const whole = matched ? path.replace(/\.0$/, "") : path;
    const variant = matched ? " as enum variant `Some`" : "";
    const part = matched ? describePart(from, whole.replace(/\*$/, "")) : describePart(from, path);
    const kind = behind ? "shared" : "mutable";
    const inside = /\.\w+$/.test(whole);
    const thing = part.replace(/^\*/, "");
    let advice = `Use ${name} without the *, to pass on the reference.`;
    if (matched)
      advice = `Match on &${thing} to only look, or let the function take the value itself.`;
    else if (inside) advice = `Lend it with &${thing}, or let the function take the whole value.`;
    else if (point.to.goes.kind !== "variable") {
      advice = `Give the function the value itself, not a reference to it.`;
    }
    const what = inside
      ? `${thing} belongs to a value that is only borrowed here`
      : `${name} only borrows this value`;
    this.add(at, from, {
      code: "E0507",
      message: `cannot move out of \`${part}\`${variant} which is behind a ${kind} reference`,
      plain: `${what}, so it cannot be given away on line ${span.line}. ${advice}`,
      span,
      related: [{ span: from.span, label: "this is a reference" }],
    });
  }

  private empty(local: Local, at: At, span: Span, point: Point): void {
    const borrowed = point.kind === "borrow";
    const path = "path" in point ? point.path : "";
    const sites = this.moves.before(local, at, span, this.flow.graph.parameters);
    // The same moves as before: no error.
    if (sites.length > 0 && !path.startsWith(".") && this.moves.follows(local, at)) {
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
      // A part of a tuple or a struct is given a value, but the whole has none.
      const partly = point.kind === "assign" && /^\.[^*[]*$/.test(path);
      this.add(at, local, {
        code: "E0381",
        message: partly
          ? `partially assigned binding \`${name}\` isn't fully initialized`
          : `used binding \`${name}\` ${how}`,
        plain: partly
          ? `${name} has no value yet on line ${span.line}, so a part of it cannot be given one. Give ${name} a whole value first.`
          : `${name} has no value yet on line ${span.line}. Give it one before you use it.`,
        span,
        related: [{ span: local.span, label: "binding declared here but left uninitialized" }],
      });
      return;
    }
    // A part is meant only as far as the first reference or list on the way to it.
    const [used = ""] = path.split(/[*[]/);
    const partly = sites.some(({ point: { path: gone } }) => {
      if (!overlaps(gone, used)) {
        const what = "using the rest of a value after one field of it was given away";
        throw new Unsupported(span, what, "Lend the field with & in place of giving it away.");
      }
      return gone.length > used.length;
    });
    if (partly && sites.some(({ point: { path: gone } }) => gone.length <= used.length)) {
      throw new Unsupported(span, "a value given away whole and in part");
    }
    if (point.kind === "assign" && sites.some(({ point: gone }) => gone.path !== "")) {
      const what = "a new value for a field that was given away";
      throw new Unsupported(span, what, "Give the whole struct a new value.");
    }
    // Which part rustc names here comes from how it takes a pattern apart, which we do not
    // copy.
    if (point.kind === "copy" && point.looked && path !== "") {
      const what = "a pattern put to a field of a struct that was given away";
      throw new Unsupported(span, what);
    }
    this.moves.note(local, at);
    const moved = partly ? "partially moved" : "moved";
    const part = describePart(local, this.tracked(local, used));
    let message = `${borrowed ? "borrow" : "use"} of ${moved} value: \`${part}\``;
    // rustc has no name for what is inside Some.
    if (point.kind === "move" && point.matched) message = "use of moved value";
    if (point.kind === "assign" && !path.includes("*"))
      message = `assign to part of moved value: \`${name}\``;
    const error: Diagnostic = {
      code: "E0382",
      message,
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
    this.addMoved(error, sites, path, point.kind === "assign");
  }

  // The longest part on the way to this one that rustc keeps track of: one that is somewhere
  // given away, or given a new value.
  private tracked(local: Local, path: Path): Path {
    if (!this.parts) {
      this.parts = new Map();
      for (const block of this.flow.blocks) {
        for (const point of this.flow.points(block)) {
          if (point.kind !== "move" && point.kind !== "assign") continue;
          const of = point.kind === "move" ? point.from : point.to;
          const known = this.parts.get(of);
          if (known) known.push(point.path);
          else this.parts.set(of, [point.path]);
        }
      }
    }
    const known = this.parts.get(local) ?? [];
    let part = path;
    while (part !== "" && !known.some((one) => one.length >= part.length && overlaps(one, part))) {
      part = part.replace(/\.\w+$/, "");
    }
    return part;
  }

  // rustc reports one error for the same moves. It keeps the first that it comes to, but
  // a later one about a part of what that used takes its place.
  private addMoved(error: Diagnostic, sites: Site[], path: Path, assigned: boolean): void {
    const key = sites
      .map(({ at }) => place(at.block, at.index))
      .sort()
      .join();
    const first = this.movesReported.get(key);
    if (!first) {
      this.movesReported.set(key, { error, path, assigned });
      this.moved.push(error);
      return;
    }
    // The order that rustc finds two or more moves in comes from how it numbers its
    // blocks, which we do not copy.
    if (sites.length > 1) {
      const what = "a value given away on more than one path and then used twice";
      throw new Unsupported(error.span, what);
    }
    // To give a part a value, rustc looks only at what that is a part of. And the part that
    // was given one has a value again.
    const used = assigned ? path.replace(/\.\w+$/, "") : path;
    if (first.assigned && `${used}.`.startsWith(`${first.path}.`)) return;
    // Which of two parts rustc speaks of comes from the order that it takes blocks in, and
    // we do not copy that round a loop.
    if (!overlaps(used, first.path) && this.flow.hasLoop()) {
      throw new Unsupported(error.span, "two parts of what was given away, used beside a loop");
    }
    if (used.length > first.path.length || !overlaps(used, first.path)) {
      this.moved[this.moved.indexOf(first.error)] = error;
      this.movesReported.set(key, { error, path, assigned });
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
        : changeable(local, "change");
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

  private lentToChange(local: Local, path: Path, span: Span): void {
    const sites = this.lent.get(local);
    if (sites) sites.push({ path, span });
    else this.lent.set(local, [{ path, span }]);
  }
}

// Each variable lent out for changes though not made with mut, and where that is done.
export type Lends = Map<Local, { path: Path; span: Span }[]>;

// rustc puts every &mut of one variable into one error. It says nothing of one that starts
// where unsaid holds.
export function lendErrors(
  lends: Lends,
  unsaid: Set<number>,
  concerns: Concerns,
  loops: boolean,
): Diagnostic[] {
  const errors: Diagnostic[] = [];
  for (const [local, all] of lends) {
    const sites = all.filter(({ span }) => !unsaid.has(span.start));
    const [first] = sites;
    if (!first) continue;
    // Which part rustc names comes from the order that it takes blocks in, and we do not
    // copy that round a loop.
    if (loops && sites.some(({ path }) => path !== first.path)) {
      const what = "two parts of a variable lent for changes beside a loop";
      throw new Unsupported(first.span, what);
    }
    const part = describePart(local, first.path);
    const name = local.name ?? "";
    const advice =
      local.origin === "let"
        ? `Write let mut ${name} on line ${local.span.line}.`
        : changeable(local, "lend");
    const error: Diagnostic = {
      code: "E0596",
      message: `cannot borrow \`${part}\` as mutable, as ${first.path === "" ? "it" : `\`${name}\``} is not declared as mutable`,
      plain: `${name} was made without mut, so it cannot be lent out for changes on line ${first.span.line}. ${advice}`,
      // With more than one, rustc points at where the variable is made.
      span: sites.length > 1 ? local.span : first.span,
      related: sites.map(({ span }) => ({ span, label: "cannot borrow as mutable" })),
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
