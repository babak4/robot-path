// The errors that come from lending (E0499, E0502, E0503, E0505, E0506, E0515 and
// E0597), worked out on the graph from cfg.ts as rustc's borrow checker does it.
//
// Each & makes a loan. A loan lasts as long as some variable that may hold its reference
// can still be used, or for the whole function when the result can hold it. What is done
// to a variable while a loan of it lasts may clash with the loan.
import { borrowErrors } from "./borrow-errors";
import { overlaps, type Local, type Path, type Point } from "./cfg";
import { writes, type At, type Flow } from "./flow";
import { Unsupported } from "./lexer";
import type { GivenBack, Lending } from "./given-back";
import type { Concerns, Found, Lends } from "./moves";
import type { Diagnostic, Span } from "./types";

type Borrow = Point & { kind: "borrow" };
export type Loan = { point: Borrow; at: At };

// What a point does to a variable that may be lent. lend and change make a loan, for
// looking and for changing. reserve makes one for changing that only looks until
// activate. forget is the end of the variable.
export type Access = {
  kind: "read" | "move" | "write" | "lend" | "change" | "reserve" | "activate" | "forget";
  local: Local;
  path: Path; // the part of the variable that is meant
  span: Span;
  loan?: Loan; // the one that activate turns on
};

// A reference passed on: what `from` holds may be held by `to` from this point.
type Step = { to: Local; span: Span };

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
  returnSpan(loan: Loan): Span; // where it gets into the result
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
  if (point.kind === "assign") {
    const read = point.from.filter(({ ref }) => ref);
    // What a reference refers to is given a new value.
    return point.path.includes("*") ? [...read, point.to] : read;
  }
  if (point.kind === "storageStart" || point.kind === "storageEnd") return [];
  if (point.kind === "branch") return [];
  return point.from.ref ? [point.from] : [];
}

// What a point passes on from one value to another.
function passedOn(point: Point): [Local, Step][] {
  const { span } = point;
  if (point.kind === "assign") {
    if (!point.to.ref) return [];
    return point.from.filter(({ ref }) => ref).map((from) => [from, { to: point.to, span }]);
  }
  if (point.kind !== "move" && point.kind !== "copy" && point.kind !== "borrow") return [];
  if (!point.from.ref || !point.to.ref) return [];
  return [[point.from, { to: point.to, span }]];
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
  private ends: Map<Local, At[]> | null = null; // where the curly brackets of each end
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
        // To rustc, what is behind a & needs no care: nothing can change it.
        if (point.kind === "borrow" && !point.behind)
          this.loans.push({ point, at: { block, index } });
      });
    }
    for (const block of this.flow.blocks) {
      this.flow.points(block).forEach((point, index) => {
        const at = { block, index };
        for (const local of used(point)) this.listOf(this.uses, local).push(at);
        for (const [from, step] of passedOn(point)) this.listOf(this.flows, from).push(step);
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
    const note = (kind: Access["kind"], local: Local, path: Path, at = span) => {
      // A value with no name is never lent.
      if (local.name !== null || local.lent) list.push({ kind, local, path, span: at });
    };
    if (point.kind === "move") note("move", point.from, point.path);
    if (point.kind === "copy") note("read", point.from, point.path, point.whole);
    if (point.kind === "borrow") {
      let kind: Access["kind"] = point.mutable ? "change" : "lend";
      if (point.twoPhase) kind = "reserve";
      note(kind, point.from, point.path);
    }
    if (point.kind === "activate") {
      const loan = reserved.get(point.from);
      if (loan) {
        const { from: local, path } = loan.point;
        list.push({ kind: "activate", local, path, span, loan });
      }
    }
    if (point.kind === "storageEnd") note("forget", point.local, "");
    if ("to" in point) note("write", point.to, point.kind === "assign" ? point.path : "");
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

  // Whether the loan is of what a reference refers to, and not of the variable itself.
  private lentOn({ point }: Loan): boolean {
    return point.path.includes("*");
  }

  // Whether a new value for a part of the variable ends the loan of that part. rustc
  // cannot tell which item of an array is meant.
  private rewrites(point: Point, { point: { from, path } }: Loan): boolean {
    if (point.kind !== "assign" || point.to !== from || point.path === "") return false;
    const both = path.includes("[_]") && point.path.includes("[_]");
    return overlaps(path, point.path) && !both;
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
    const { mutable, path } = loan.point;
    if (!overlaps(path, access.path)) return false;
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
        return !path.slice(access.path.length).includes("*");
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
    // rustc's E0515 and E0716 for a value with no name, which may be meant in more than one way.
    const tooLong = () => {
      const what = "a reference to a value that is gone when its instruction ends";
      throw new Unsupported(span, what, "Put the value in a variable first, and lend that.");
    };
    if (from.lent && region === "everywhere" && !this.lentOn(loan)) tooLong();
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
        if (region === "everywhere" && !this.lentOn(loan) && this.exits.has(id)) {
          this.escaped.add(loan);
          if (this.returnsAt && id === this.id(this.returnsAt)) this.returned.add(loan);
        }
        const point = points[index];
        if (!point) continue;
        for (const access of this.accesses.get(id) ?? []) {
          if (access.local !== from || !this.clashesWith(loan, access, active)) continue;
          if (from.lent && access.kind === "forget") tooLong();
          // The loans are followed in the order that rustc numbers them.
          if (!this.clashes.has(access)) this.clashes.set(access, loan);
        }
        if (point.kind === "activate" && point.from === to) active = true;
        ended = this.forgets(point, from) || this.rewrites(point, loan);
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

  // Every place where the reference of a loan is put into the result, or may be.
  private places({ point }: Loan): Span[] {
    const { result } = this.flow.graph;
    const { to, span } = point;
    if (to === result) return [span];
    return [...this.holders(to, span)].flatMap((holder) =>
      (this.flows.get(holder) ?? []).filter((step) => step.to === result).map((step) => step.span),
    );
  }

  // Whether a holder of a reference passes it on once, and is used for nothing else.
  private passesOnOnce(holder: Local): boolean {
    // Not counted: the look at a new variable, and the call that an argument goes to.
    const reads = (this.uses.get(holder) ?? []).filter((at) => {
      const point = this.point(at);
      return point?.kind !== "use" || (!point.stored && !point.call);
    });
    return reads.length === 1 && this.flows.get(holder)?.length === 1;
  }

  // What the list in given-back.ts needs to know.
  private lending(): Lending {
    const { result } = this.flow.graph;
    const givenBack: GivenBack[] = [];
    const links = new Map<Local, Local[]>();
    const link = (a: Local, b: Local) => {
      this.listOf(links, a).push(b);
      this.listOf(links, b).push(a);
    };
    for (const [from, steps] of this.flows) for (const { to } of steps) link(from, to);
    for (const loan of this.loans) {
      const { from, to, span } = loan.point;
      if (this.lentOn(loan)) continue;
      link(from, to);
      const all = this.holders(to, span);
      if (!result.ref || !all.has(result)) continue;
      const holders = [...all].filter((holder) => holder !== result);
      givenBack.push({
        places: this.places(loan),
        holders,
        inner: from.inner === true,
        oneWay: holders.every((holder) => this.passesOnOnce(holder)),
      });
    }
    const linked = new Set([result]);
    for (const local of linked) for (const next of links.get(local) ?? []) linked.add(next);
    return { givenBack, linked };
  }

  // The points at which the curly brackets of a variable end.
  private endsOf(local: Local): At[] {
    if (!this.ends) {
      const ends = new Map<Local, At[]>();
      for (const block of this.flow.blocks) {
        this.flow.points(block).forEach((point, index) => {
          if (point.kind === "storageEnd") this.listOf(ends, point.local).push({ block, index });
        });
      }
      this.ends = ends;
    }
    return this.ends.get(local) ?? [];
  }

  private endsLater(at: At): boolean {
    const end = this.point(at);
    if (end?.kind !== "storageEnd" || !end.jump) return false;
    const jumps = new Set<number>();
    for (const other of this.endsOf(end.local)) {
      const point = this.point(other);
      if (point?.kind === "storageEnd" && point.jump) jumps.add(point.span.start);
    }
    return jumps.size > 1;
  }

  // Whether there is an error where the loan is made. rustc then says nothing of how long
  // the value lasts.
  private spoiled(loan: Loan): boolean {
    const { point, at } = loan;
    if (this.lentOn(loan)) return false;
    if (point.mutable && this.withoutMut.has(point.span.start)) return true;
    return (this.accesses.get(this.id(at)) ?? []).some((access) => this.clashes.has(access));
  }

  check(found: Found, concerns: Concerns, apart: Local[]): Borrowed {
    this.gather();
    const { result } = this.flow.graph;
    for (const parameter of result.ref ? apart : []) {
      if (!parameter.ref || !this.holders(parameter, parameter.span).has(result)) continue;
      // rustc has more than one error for this, some with no code.
      const what = "a reference given back that its lifetime says is another";
      const advice = "Write the same lifetime on it as on the & after ->.";
      throw new Unsupported(parameter.span, what, advice);
    }
    const lending = () => this.lending();
    if (this.loans.length === 0) return { errors: [], silenced: new Set(), lending };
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
      returnSpan: (loan) => this.places(loan)[0] ?? loan.point.span,
      escapes: (loan) => this.region(loan.point.to, loan.point.span) === "everywhere",
      endsLater: (at) => this.endsLater(at),
      returned: (loan) => (this.returned.has(loan) ? this.returnsAt : null),
    };
    return { ...borrowErrors(clashes, escaped, spoiled, about, found, concerns), lending };
  }
}

// The errors, where each & starts that rustc says nothing of, and what there is to know of
// the references that the function can give back.
export type Borrowed = { errors: Diagnostic[]; silenced: Set<number>; lending: () => Lending };

// The errors of one body, in the order that rustc finds them. lends holds where moves.ts
// found a variable lent for changes though not made with mut.
// apart: the parameters that the result may not borrow from.
export function checkBorrows(
  flow: Flow,
  lends: Lends,
  found: Found,
  concerns: Concerns,
  apart: Local[] = [],
): Borrowed {
  const withoutMut = [...lends.values()].flat().map(({ span }) => span.start);
  return new Borrows(flow, new Set(withoutMut)).check(found, concerns, apart);
}
