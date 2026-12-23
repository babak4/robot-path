// The errors that come from lending (E0499, E0502, E0503, E0505, E0506, E0515 and
// E0597), worked out on the graph from cfg.ts as rustc's borrow checker does it.
//
// Each & makes a loan. A loan lasts as long as some variable that may hold its reference
// can still be used, or for the whole function when the result can hold it. What is done
// to a variable while a loan of it lasts may clash with the loan.
import { borrowErrors } from "./borrow-errors";
import type { Local, Point } from "./cfg";
import { writes, type At, type Flow } from "./flow";
import { Unsupported } from "./lexer";
import type { Found, Lends } from "./moves";
import type { Diagnostic, Span } from "./types";

type Borrow = Point & { kind: "borrow" };
export type Loan = { point: Borrow; at: At };

// What a point does to a variable that may be lent. lend and change make a loan, for
// looking and for changing. reserve makes one for changing that only looks until
// activate. forget is the end of the variable.
export type Access = {
  kind: "read" | "move" | "write" | "lend" | "change" | "reserve" | "activate" | "forget";
  local: Local;
  deref: boolean; // it is what the variable refers to that is lent
  span: Span;
  loan?: Loan; // the one that activate turns on
};

// A reference passed on: what `from` holds may be held by `to` from this point.
type Flowing = { to: Local; span: Span; length: number };
type Step = Flowing & { block: number }; // and where it is made

// Past this much work a program takes too long to check. No player writes one.
const MOST_WORK = 20_000_000;

// A set of points, one bit each.
type Region = Uint32Array | "everywhere";

const has = (set: Uint32Array, at: number) => ((set[at >>> 5] ?? 0) & (1 << (at & 31))) !== 0;
const add = (set: Uint32Array, at: number) => {
  set[at >>> 5] = (set[at >>> 5] ?? 0) | (1 << (at & 31));
};

// An access that clashes with a loan.
export type Clash = { at: At; access: Access; loan: Loan };

// A later use of a reference. stored: it is only that the reference is put into a variable.
export type Use = { local: Local; span: Span; stored: boolean };

// What the words of an error need to know about a loan.
export type About = {
  // The next use of the loan's reference from a place on, and the value used.
  laterUse(loan: Loan, after: At): Use | null;
  returnSpan(loan: Loan): Span; // where rustc says it gets into the result
  escapes(loan: Loan): boolean; // the result can hold its reference
  // Where the function returns, if the loan lasts that far.
  returned(loan: Loan): At | null;
  position(at: At): number; // where rustc comes to a place
  // Whether rustc comes to the end of a variable here later than we do. It drops all that
  // leaves through several jumps in one place, after the last of them.
  endsLater(at: At): boolean;
};

// What a point reads of the values that hold references.
function used(point: Point): Local[] {
  if (point.kind === "assign") return point.from.filter(({ ref }) => ref);
  if (point.kind === "storageStart" || point.kind === "storageEnd") return [];
  if (point.kind === "branch") return [];
  return point.from.ref ? [point.from] : [];
}

// What a point passes on from one value to another.
function passedOn(point: Point): [Local, Flowing][] {
  const { span } = point;
  if (point.kind === "assign") {
    if (!point.to.ref) return [];
    // A value written with = was worked out first, and is only handed over here.
    const length = point.call ? 1 : 0;
    return used(point).map((from) => [from, { to: point.to, span, length }]);
  }
  if (point.kind !== "move" && point.kind !== "copy" && point.kind !== "borrow") return [];
  if (!point.from.ref || !point.to.ref) return [];
  // rustc takes two steps to lend a reference on.
  const length = point.kind === "borrow" ? 2 : 1;
  return [[point.from, { to: point.to, span, length }]];
}

class Borrows {
  private readonly start: number[] = []; // the number of each block's first point
  private readonly size: number; // the number of points
  private readonly loans: Loan[] = [];
  private readonly flows = new Map<Local, Step[]>();
  private readonly uses = new Map<Local, At[]>();
  private readonly accesses = new Map<number, Access[]>(); // by point
  // For each access of each point, the first written of the loans that it clashes with.
  private readonly clashes = new Map<Access, Loan>();
  // The points at which the function may be left: by returning, or because a call or a
  // checked sum stops the program. And the loans of its own variables that last to one.
  private readonly exits = new Set<number>();
  private readonly escaped = new Set<Loan>();
  private returnsAt: At | null = null; // the point that gives the result back
  private readonly returned = new Set<Loan>(); // the loans that last to it
  private readonly holderSets = new Map<Local, Set<Local>>();
  private readonly regions = new Map<Local, Region>();
  private jumps = new Map<Local, Set<number>>(); // where each variable is jumped out of
  private readonly liveSets = new Map<Local, Uint32Array>();
  private work = 0;

  constructor(
    private readonly flow: Flow,
    private readonly withoutMut: Set<number>, // where an E0596 starts
  ) {
    let size = 0;
    for (const block of flow.blocks) {
      this.start[block] = size;
      // One more than there are points, for the way out of the block.
      size += flow.points(block).length + 1;
    }
    this.size = size;
  }

  private count(work: number, span: Span): void {
    this.work += work;
    if (this.work > MOST_WORK) throw new Unsupported(span, "this much lending in one program");
  }

  private id({ block, index }: At): number {
    return (this.start[block] ?? 0) + index;
  }

  private point({ block, index }: At): Point | undefined {
    return this.flow.points(block)[index];
  }

  private gather(): void {
    // Where two loans clash with one thing, rustc speaks of the one that it numbered first.
    for (const block of this.flow.numberingOrder()) {
      this.flow.points(block).forEach((point, index) => {
        if (point.kind === "borrow") this.loans.push({ point, at: { block, index } });
      });
    }
    for (const block of this.flow.blocks) {
      this.flow.points(block).forEach((point, index) => {
        const at = { block, index };
        for (const local of used(point)) this.listOf(this.uses, local).push(at);
        for (const [from, flowing] of passedOn(point)) {
          this.listOf(this.flows, from).push({ ...flowing, block });
        }
      });
    }
  }

  private listOf<K, V>(map: Map<K, V[]>, key: K): V[] {
    let list = map.get(key);
    if (!list) map.set(key, (list = []));
    return list;
  }

  private findAccesses(): void {
    const { blocks, result } = this.flow.graph;
    const reserved = new Map<Local, Loan>();
    for (const loan of this.loans) if (loan.point.twoPhase) reserved.set(loan.point.to, loan);
    for (const block of this.flow.blocks) {
      this.flow.points(block).forEach((point, index) => {
        const list = this.accessesOf(point, reserved);
        // The last block uses the result, and then returns.
        if (point.kind === "use" && point.from === result) {
          this.exits.add(this.id({ block, index }));
          this.returnsAt = { block, index };
        }
        if (list.length > 0) this.accesses.set(this.id({ block, index }), list);
      });
      const index = this.flow.points(block).length;
      if (blocks[block]?.called) this.exits.add(this.id({ block, index }));
    }
  }

  private accessesOf(point: Point, reserved: Map<Local, Loan>): Access[] {
    const list: Access[] = [];
    const { span } = point;
    const note = (kind: Access["kind"], local: Local, at = span, deref = false) => {
      // A value with no name is never lent.
      if (local.name !== null) list.push({ kind, local, deref, span: at });
    };
    if (point.kind === "move") note("move", point.from);
    if (point.kind === "copy") note("read", point.from, point.whole);
    if (point.kind === "borrow") {
      let kind: Access["kind"] = point.mutable ? "change" : "lend";
      if (point.twoPhase) kind = "reserve";
      note(kind, point.from, span, point.deref);
    }
    if (point.kind === "activate") {
      const loan = reserved.get(point.from);
      if (loan) {
        const { from: local, deref } = loan.point;
        list.push({ kind: "activate", local, deref, span, loan });
      }
    }
    if (point.kind === "storageEnd") note("forget", point.local);
    const written = writes(point);
    if (written) note("write", written);
    return list;
  }

  // The values that may hold the reference of a loan that starts in this one.
  private holders(first: Local, span: Span): Set<Local> {
    let found = this.holderSets.get(first);
    if (found) return found;
    found = new Set([first]);
    for (const local of found) {
      for (const { to } of this.flows.get(local) ?? []) found.add(to);
    }
    this.count(found.size, span);
    this.holderSets.set(first, found);
    return found;
  }

  // The points from which the value may still be used before it is given a new one.
  private live(local: Local, span: Span): Uint32Array {
    let live = this.liveSets.get(local);
    if (live) return live;
    live = new Uint32Array((this.size >>> 5) + 1);
    this.count(live.length, span);
    const stack = [...(this.uses.get(local) ?? [])];
    for (let at = stack.pop(); at; at = stack.pop()) {
      const id = this.id(at);
      if (has(live, id)) continue;
      add(live, id);
      this.count(1, span);
      const { block, index } = at;
      if (index > 0) {
        const before = this.flow.points(block)[index - 1];
        if (before && this.forgets(before, local)) continue;
        stack.push({ block, index: index - 1 });
      } else {
        for (const from of this.flow.previous(block)) {
          stack.push({ block: from, index: this.flow.points(from).length });
        }
      }
    }
    this.liveSets.set(local, live);
    return live;
  }

  // Whether what the value held before this point is gone after it.
  private forgets(point: Point, local: Local): boolean {
    if (point.kind === "storageStart" || point.kind === "storageEnd") return point.local === local;
    return writes(point) === local;
  }

  // The points at which a loan that starts in this value still lasts.
  private region(first: Local, span: Span): Region {
    let region = this.regions.get(first);
    if (region) return region;
    const holders = this.holders(first, span);
    const { result } = this.flow.graph;
    if (result.ref && holders.has(result)) region = "everywhere";
    else {
      const union = new Uint32Array((this.size >>> 5) + 1);
      for (const holder of holders) {
        const live = this.live(holder, span);
        this.count(union.length, span);
        live.forEach((bits, word) => (union[word] = (union[word] ?? 0) | bits));
      }
      region = union;
    }
    this.regions.set(first, region);
    return region;
  }

  private clashesWith(loan: Loan, access: Access, active: boolean): boolean {
    const { mutable } = loan.point;
    switch (access.kind) {
      case "read":
      case "lend":
        return mutable && active;
      case "move":
      case "change":
        return true;
      case "write":
      case "forget":
        // A new value for a reference leaves what it referred to as it was.
        return !loan.point.deref;
      case "reserve":
        return mutable;
      case "activate":
        return access.loan !== loan;
    }
  }

  // Whether a loan that has come round to its own & may clash with it there. rustc holds
  // that a loan lasts where it is made. So it does clash, unless rustc does something else
  // first, just before the &, which we cannot tell of one that is the value of an if.
  private mayComeBack({ point, at }: Loan, here: At): boolean {
    if (point.armValue !== true || !point.mutable) return false;
    if (at.block === here.block) return at.index === here.index;
    // A || leads to its arm by way of a block with nothing in it.
    const [next, other] = this.flow.next(here.block);
    return this.flow.points(here.block).length === 0 && next === at.block && other === undefined;
  }

  // Follows one loan from where it is made, for as long as it lasts.
  private follow(loan: Loan): void {
    const { from, to, twoPhase, span } = loan.point;
    const region = this.region(to, span);
    const passed = new Set<number>();
    const stack = [{ block: loan.at.block, index: loan.at.index + 1, active: !twoPhase }];
    for (let way = stack.pop(); way; way = stack.pop()) {
      const { block } = way;
      let { index, active } = way;
      const points = this.flow.points(block);
      let ended = false;
      for (; index <= points.length && !ended; index++) {
        const id = this.id({ block, index });
        if (region !== "everywhere" && !has(region, id)) {
          if (this.mayComeBack(loan, { block, index })) {
            const what = "a & that is the value of an if, met again while its loan may last";
            throw new Unsupported(span, what);
          }
          break;
        }
        this.count(1, span);
        // What the result can hold must still be there when the function is left.
        if (region === "everywhere" && !loan.point.deref && this.exits.has(id)) {
          this.escaped.add(loan);
          if (this.returnsAt && id === this.id(this.returnsAt)) this.returned.add(loan);
        }
        const point = points[index];
        if (!point) continue;
        for (const access of this.accesses.get(id) ?? []) {
          if (access.local !== from || !this.clashesWith(loan, access, active)) continue;
          // The loans are followed in the order that rustc numbers them.
          if (!this.clashes.has(access)) this.clashes.set(access, loan);
        }
        if (point.kind === "activate" && point.from === to) active = true;
        ended = this.forgets(point, from);
      }
      if (ended || index <= points.length) continue;
      for (const next of this.flow.next(block)) {
        if (passed.has(next)) continue;
        passed.add(next);
        stack.push({ block: next, index: 0, active });
      }
    }
  }

  // The next use of the reference of a loan after a place, and the value it is used from.
  private laterUse(loan: Loan, after: At): Use | null {
    const holders = this.holders(loan.point.to, loan.point.span);
    const { result } = this.flow.graph;
    const passed = new Set<number>();
    const queue = [after];
    for (const { block, index } of queue) {
      const points = this.flow.points(block);
      for (let i = index; i < points.length; i++) {
        this.count(1, loan.point.span);
        const point = points[i];
        if (!point) continue;
        // A value with no name that is handed on is not a use that a player would see.
        const call = point.kind === "use" ? point.call : undefined;
        const local = used(point).find(
          (value) => value !== result && holders.has(value) && (value.name !== null || call),
        );
        if (!local) continue;
        const span = local.name === null ? (call ?? point.span) : point.span;
        return { local, span, stored: point.kind === "use" && point.stored === true };
      }
      for (const next of this.flow.next(block)) {
        if (passed.has(next)) continue;
        passed.add(next);
        queue.push({ block: next, index: 0 });
      }
    }
    return null;
  }

  // Where rustc says that a loan gets into the result: the last step of the shortest way
  // there.
  private returnSpan(loan: Loan): Span {
    const span = this.lastStep(loan);
    // After two or more returns, the last of them of more than a parameter, rustc may speak
    // of the whole of what the body ends with or returns.
    const { returns, wholes } = this.flow.graph;
    const inside = wholes.some(({ start, end }) => start < span.start && span.end <= end);
    if (inside && returns.length > 1 && !returns.at(-1)) {
      throw new Unsupported(span, "a reference given back from inside brackets after returns");
    }
    return span;
  }

  private lastStep(loan: Loan): Span {
    const { result } = this.flow.graph;
    const { to, span } = loan.point;
    if (to === result) return span;
    const holders = this.holders(to, span);
    const length = new Map<Local, number>([[to, 0]]);
    let shortest = Infinity;
    let last: Step[] = [];
    const queue = [to];
    for (const local of queue) {
      const here = length.get(local) ?? 0;
      this.count(holders.size, span);
      for (const step of this.flows.get(local) ?? []) {
        const total = here + step.length;
        if (step.to === result) {
          if (total < shortest) [shortest, last] = [total, []];
          if (total === shortest) last.push(step);
        } else if (total < (length.get(step.to) ?? Infinity)) {
          length.set(step.to, total);
          queue.push(step.to);
        }
      }
    }
    return this.firstWritten(last, span) ?? span;
  }

  // Of ways that are as short as each other, rustc takes one by how it numbers its blocks.
  // That is mostly the first that is written. Where it may not be, we cannot tell.
  private firstWritten(steps: Step[], lent: Span): Span | undefined {
    const [step] = [...steps].sort((a, b) => a.span.start - b.span.start);
    if (!step) return undefined;
    const first = step.span;
    const others = steps.filter(({ span }) => span.start !== first.start);
    if (others.length === 0) return first;

    const { loops, breaks, denied, negated, choices } = this.flow.graph;
    const within = (outer: Span, span: Span) => outer.start <= span.start && span.end <= outer.end;
    const unsure = (why: string) => {
      throw new Unsupported(first, `a reference given back in more than one place, ${why}`);
    };
    // rustc numbers what comes after a for, or after a loop that was left by a break
    // higher up, before what is inside it.
    const inner = loops.some(({ span, kind }) => {
      if (!within(span, first) || others.every((other) => within(span, other.span))) return false;
      if (kind !== "loop") return kind === "for";
      return breaks.some((left) => within(span, left) && left.start < first.start);
    });
    if (inner) unsure("one of them inside a for, or after a break");
    // After a loop, anything in an arm that makes rustc start a block may change the order.
    const afterLoop = loops.some(({ span }) => span.end <= first.start);
    if (afterLoop && !this.flow.inArm(step.block)) unsure("after a loop");

    // What rustc says of them: the line, and whether it is the & itself.
    const said = ({ line, start }: Span) => `${line} ${start === lent.start}`;
    if (others.every(({ span }) => said(span) === said(first))) return first;
    // The code after an if may come before what is in its else.
    const inElse = choices.some(({ second }) => second && within(second.span, first));
    if (negated || (denied && afterLoop) || inElse) unsure("with a ! or an else before it");
    return first;
  }

  private endsLater(at: At): boolean {
    const end = this.point(at);
    if (end?.kind !== "storageEnd" || !end.jump) return false;
    let jumps = this.jumps.get(end.local);
    if (!jumps) {
      this.jumps = new Map();
      for (const block of this.flow.blocks) {
        for (const point of this.flow.points(block)) {
          if (point.kind !== "storageEnd" || !point.jump) continue;
          const spans = this.jumps.get(point.local) ?? new Set();
          this.jumps.set(point.local, spans.add(point.span.start));
        }
      }
      jumps = this.jumps.get(end.local);
    }
    return (jumps?.size ?? 0) > 1;
  }

  // Whether there is an error where the loan is made. rustc then says nothing of how long
  // the value lasts.
  private spoiled({ point, at }: Loan): boolean {
    if (point.deref) return false;
    if (point.mutable && this.withoutMut.has(point.span.start)) return true;
    return (this.accesses.get(this.id(at)) ?? []).some((access) => this.clashes.has(access));
  }

  check(found: Found): Borrowed {
    this.gather();
    if (this.loans.length === 0) return { errors: [], silenced: new Set() };
    this.findAccesses();
    for (const loan of this.loans) this.follow(loan);
    // The points are numbered in the order that rustc looks at them.
    const clashes: Clash[] = [];
    for (const block of this.flow.blocks) {
      this.flow.points(block).forEach((_, index) => {
        const at = { block, index };
        for (const access of this.accesses.get(this.id(at)) ?? []) {
          const loan = this.clashes.get(access);
          if (loan) clashes.push({ at, access, loan });
        }
      });
    }
    const escaped = this.loans.filter((loan) => this.escaped.has(loan));
    const spoiled = this.loans.filter((loan) => this.spoiled(loan));
    const about: About = {
      position: (at) => this.flow.position(at),
      laterUse: (loan, after) => this.laterUse(loan, after),
      returnSpan: (loan) => this.returnSpan(loan),
      escapes: (loan) => this.region(loan.point.to, loan.point.span) === "everywhere",
      endsLater: (at) => this.endsLater(at),
      returned: (loan) => (this.returned.has(loan) ? this.returnsAt : null),
    };
    return borrowErrors(clashes, escaped, spoiled, about, found);
  }
}

// The errors, and where each & starts that rustc says nothing of.
export type Borrowed = { errors: Diagnostic[]; silenced: Set<number> };

// The errors of one body, in the order that rustc finds them. lends holds where moves.ts
// found a variable lent for changes though not made with mut.
export function checkBorrows(flow: Flow, lends: Lends, found: Found): Borrowed {
  const withoutMut = [...lends.values()].flat().map(({ start }) => start);
  return new Borrows(flow, new Set(withoutMut)).check(found);
}
