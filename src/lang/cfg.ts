// The control-flow graph of one body: the implied main, or a function. Its points say
// which values are written, moved, copied, lent, used and forgotten, in the order rustc
// does these things. A block is a run of points with one way in at the top, and next
// lists the blocks that may follow it.
//
// The blocks are cut where rustc cuts its own, and next is in rustc's order. Which of two
// errors rustc reports, and what it says of a value with nothing in it, follow from both.
import { isSum } from "./arithmetic";
import {
  isConstant,
  type AssignExpr,
  type BinaryExpr,
  type BlockExpr,
  type CallExpr,
  type Expr,
  type ForExpr,
  type FunctionItem,
  type IfExpr,
  type LetExpr,
  type MatchExpr,
  type MethodExpr,
  type Pattern,
  type ReturnExpr,
  type SetExpr,
  type Variable,
} from "./ast";
import { lends } from "./check";
import { rustType } from "./commands";
import { Unsupported } from "./lexer";
import { boundIn } from "./match";
import type { RustType, Span } from "./types";
import { holdsRef, isCopy } from "./values";

// Where a value goes that is moved into a local, so that an error can say it.
export type Destination =
  | { kind: "argument"; call: string; givenTo: string | undefined }
  | { kind: "variable"; name: string }
  | { kind: "drop" }
  | { kind: "for" }
  | { kind: "method"; name: string } // one of Rust's own that takes the value, as unwrap
  | { kind: "pattern"; name: string } // a name in a pattern
  | { kind: "nothing" };

export type Local = {
  name: string | null; // null: a value on its way somewhere, which has no name
  span: Span; // where it is made
  mutable: boolean;
  copy: boolean; // it can still be used after it is given to something else
  ref: boolean; // it holds a reference
  origin: "let" | "parameter" | "for" | "pattern" | null;
  goes: Destination;
  // A value with no name that is lent. It is gone when its instruction ends, unless a let
  // keeps it for longer.
  lent?: true;
  // The type of the Vec that this refers to an item of. rustc speaks of the index then.
  itemOf?: string;
  inner?: true; // it is made in curly brackets inside those of the body
};

// Which part of a local is meant. "" is all of it, "*" is what its reference refers to,
// "[_]" is an item of its array, and "*[_]" an item of the array that it refers to. As in
// rustc, all the items of an array are one. ".fuel" is a field of its struct, and ".0" also
// what is in the Some of its Option.
export type Path = string;

// Whether one of two parts of a local is in the other, or they are the same.
export function overlaps(first: Path, second: Path): boolean {
  const [short, long] = first.length < second.length ? [first, second] : [second, first];
  return (
    long.startsWith(short) &&
    (long.length === short.length || /[*.[]/.test(long[short.length] ?? ""))
  );
}

// A part of a local as rustc writes it. It leaves out a * that Rust adds by itself.
export function describePart({ name }: Local, path: Path): string {
  const plain = `${name ?? ""}${path.replaceAll("*", "")}`;
  return path.endsWith("*") ? `*${plain}` : plain;
}

// from is read and to is written. path is the part of from that is meant, or of to for an
// assign. behind: that part is reached through a &, so it cannot change.
export type Point = { span: Span } &
  // from: the values whose references the new one may hold on to
  (
    | { kind: "assign"; to: Local; path: Path; behind: boolean; from: Local[]; call: boolean }
    // matched: the value that a pattern takes it from, where it is what is inside Some
    // slice: see Place.
    | {
        kind: "move";
        from: Local;
        path: Path;
        to: Local;
        behind: boolean;
        matched?: Span;
        slice?: string;
      }
    // whole: the whole of a += or the like, which is where rustc reads the variable
    // looked: it is read to see which pattern fits
    | { kind: "copy"; from: Local; path: Path; to: Local; whole?: Span; looked?: true }
    // twoPhase: it counts as lent for changes only from the activate that follows.
    | {
        kind: "borrow";
        armValue?: true; // it is all there is to one way out of an if
        from: Local;
        path: Path;
        behind: boolean;
        mutable: boolean;
        twoPhase: boolean;
        to: Local;
      }
    // The call that was lent from, with a two-phase borrow, starts to change things.
    | { kind: "activate"; from: Local }
    // call: the call that takes this argument. stored: this is the look that rustc takes at
    // a new variable as soon as its let has given it a value.
    | { kind: "use"; from: Local; call?: Span; stored?: true }
    // A let with no value: what the reference held on an earlier time round is not asked
    // for before this.
    | { kind: "storageStart"; local: Local }
    // jump: it is a break, continue or return that leaves the curly brackets here.
    | { kind: "storageEnd"; local: Local; jump?: true }
    | { kind: "branch" }
  );

// called: the way on is a call or a check, and not a plain jump.
export type Block = { points: Point[]; next: number[]; called?: boolean };

// A place where only one of two things happens. The second may be nothing. rustc words
// an error by where these are, and marks onlyFirst when only the first part gives a
// variable its value.
export type Choice = {
  first: Expr;
  second: Expr | null;
  onlyFirst: Span[];
  onlySecond: Span[];
};

export type Graph = {
  blocks: Block[]; // the program starts at the first
  variables: Local[]; // the locals with names
  parameters: Local[]; // those that have a value from the start
  result: Local; // what the body gives back, which is used in the last block
  choices: Choice[];
  // plain: it gives back just a parameter. whole: it gives back more than a name or a &.
  returns: { span: Span; plain: boolean; whole: boolean }[];
  wholes: Span[]; // what the body ends with or returns, when that is more than a name or a &
  changing: boolean; // the body gives back a &mut
};

const NOTHING: Destination = { kind: "nothing" };

// A part of a local that an expression names.
// slice: the type of the slice that the part is in an item of. rustc speaks of the slice when
// such an item is given away.
type Place = { local: Local; path: Path; behind: boolean; slice?: string };

// Each way out of curly brackets forgets every variable inside them, so a program with
// very many of both makes a graph that takes too long to check. No player writes one.
const MOST_FORGOTTEN = 200_000;

type Loop = { head: number; exit: number; depth: number };

// The array or slice that this is, or refers to.
function listType(type: RustType | null): RustType | null {
  return type?.kind === "ref" ? type.to : type;
}

const isPlace = ({ kind }: Expr) => ["name", "deref", "field", "index", "member"].includes(kind);

// The same place, and then what the reference in it refers to.
const followed = ({ local, path, behind }: Place, type: RustType & { kind: "ref" }): Place => ({
  local,
  path: `${path}*`,
  behind: behind || !type.mutable,
});

// The name of the Vec that something is pushed to.
const pushedTo = (list: Expr) =>
  list.kind === "name" || list.kind === "member" ? list.name : null;

class Lowering {
  private readonly graph: Graph;
  private at = 0; // the block that new points go into
  private readonly locals = new Map<Variable, Local>();
  private readonly scopes: Local[][] = []; // the variables to forget at the end of each
  private readonly loops: Loop[] = [];
  private returnTo = 0;
  private looked: Local; // the number or bool that the match being read looks at
  private temporaries: Local[] = []; // the lent ones of this instruction
  private kept: Local[] = []; // those that a let keeps, which end with its curly brackets
  private forgotten = 0;

  constructor(body: BlockExpr, result: RustType) {
    this.graph = {
      blocks: [{ points: [], next: [] }],
      variables: [],
      parameters: [],
      result: this.temporary(body.span, NOTHING, result),
      choices: [],
      returns: [],
      wholes: [],
      changing: result.kind === "ref" && result.mutable,
    };
    this.looked = this.graph.result;
  }

  private add(point: Point): void {
    this.graph.blocks[this.at]?.points.push(point);
  }

  private assign(to: Local, span: Span, from: Local[] = [], call = false): void {
    this.write({ local: to, path: "", behind: false }, span, from, call);
  }

  private write(to: Place, span: Span, from: Local[] = [], call = false): void {
    const { local, path, behind } = to;
    this.add({ kind: "assign", to: local, path, behind, from, call, span });
  }

  // Gives a value to a local, from a part of another. A move leaves nothing there.
  private take(place: Place, copy: boolean, to: Local, span: Span): void {
    const { local: from, path, behind, slice } = place;
    if (copy) this.add({ kind: "copy", from, path, to, span });
    else this.add({ kind: "move", from, path, behind, to, span, ...(slice ? { slice } : {}) });
  }

  private use(from: Local, span: Span): void {
    this.add({ kind: "use", from, span });
  }

  private newBlock(): number {
    return this.graph.blocks.push({ points: [], next: [] }) - 1;
  }

  private link(from: number, to: number[]): void {
    const block = this.graph.blocks[from];
    if (block) block.next = to;
  }

  // Goes on in a new block, to which a plain jump leads.
  private jump(): void {
    const next = this.newBlock();
    this.link(this.at, [next]);
    this.at = next;
  }

  // The same after a call, or a sum that is checked, as rustc does.
  private cut(): void {
    const block = this.graph.blocks[this.at];
    if (block) block.called = true;
    this.jump();
  }

  private join(first: number, second: number): number {
    const next = this.newBlock();
    this.link(first, [next]);
    this.link(second, [next]);
    return next;
  }

  // Leaves for another block. What is written next cannot be reached.
  private leave(to: number): void {
    this.link(this.at, [to]);
    this.at = this.newBlock();
  }

  private variable(variable: Variable, origin: Local["origin"]): Local {
    const { name, span, mutable, type } = variable;
    const goes: Destination = { kind: "variable", name };
    const ref = holdsRef(type);
    const local: Local = { name, span, mutable, copy: isCopy(type), ref, origin, goes };
    // Only the body's own curly brackets are around a variable that is not inner.
    if (this.scopes.length > 1) local.inner = true;
    this.locals.set(variable, local);
    this.graph.variables.push(local);
    return local;
  }

  private find(variable: Variable | null): Local {
    const local = variable && this.locals.get(variable);
    // The names are all checked before this, so this is our bug.
    if (!local) throw new Error("A variable was used that was never made.");
    return local;
  }

  private temporary(span: Span, goes: Destination = NOTHING, type: RustType | null = null): Local {
    const ref = holdsRef(type);
    return { name: null, span, mutable: true, copy: true, ref, origin: null, goes };
  }

  private operand(expr: Expr, goes: Destination = NOTHING): Local {
    const to = this.temporary(expr.span, goes, expr.type);
    this.lower(expr, to);
    return to;
  }

  // Works something out, and then ends the values that were made only for that.
  private alone<T>(span: Span, work: () => T): T {
    const around = this.temporaries;
    this.temporaries = [];
    const result = work();
    const end = { start: span.end, end: span.end, line: span.line };
    for (const local of this.temporaries.reverse()) {
      this.add({ kind: "storageEnd", local, span: end });
    }
    this.temporaries = around;
    return result;
  }

  // The part of a local that an expression names. mutable: it is to be changed or lent for
  // changes. A value that is in no variable gets a place of its own.
  private place(expr: Expr, mutable = false): Place {
    switch (expr.kind) {
      case "name":
        return { local: this.find(expr.variable), path: "", behind: false };
      case "deref":
        return this.behindRef(expr.value, mutable);
      case "field": {
        const whole = this.behindRef(expr.value, mutable);
        return { ...whole, path: `${whole.path}.${expr.index}` };
      }
      case "member": {
        const whole = this.behindRef(expr.value, mutable);
        return { ...whole, path: `${whole.path}.${expr.name}` };
      }
      case "index": {
        const list = this.behindRef(expr.value, mutable);
        const held = listType(expr.value.type);
        if (held?.kind === "vec") {
          // To rustc, a call that is lent the Vec and gives back a reference to the item.
          const type: RustType = { kind: "ref", mutable, to: held.of };
          const lent = this.temporary(expr.value.span, NOTHING, type);
          this.borrow(list, mutable, lent, expr.value.span);
          this.use(this.operand(expr.index), expr.index.span);
          this.add({ kind: "use", from: lent, call: expr.span, span: lent.span });
          this.cut();
          const item = this.temporary(expr.span, NOTHING, type);
          item.itemOf = rustType(held);
          this.assign(item, expr.span, [lent], true);
          return { local: item, path: "*", behind: !mutable };
        }
        this.use(this.operand(expr.index), expr.index.span);
        // rustc looks at how long a slice is through its reference, and not at an array.
        if (listType(expr.value.type)?.kind === "slice" && list.path === "*" && !list.behind) {
          const length = this.temporary(expr.span);
          this.add({ kind: "copy", from: list.local, path: "*", to: length, span: expr.span });
        }
        this.cut();
        const item = { ...list, path: `${list.path}[_]` };
        return held?.kind === "slice" ? { ...item, slice: rustType(held) } : item;
      }
      case "slice": {
        // As rustc, a call of a function that takes the list by reference and gives back
        // one to a part of it.
        const list = this.behindRef(expr.value, mutable);
        const type: RustType = {
          kind: "ref",
          mutable,
          to: { kind: "slice", of: { kind: "unit" } },
        };
        const lent = this.temporary(expr.value.span, NOTHING, type);
        this.borrow(list, mutable, lent, expr.value.span);
        for (const end of [expr.start, expr.end]) if (end) this.use(this.operand(end), end.span);
        this.add({ kind: "use", from: lent, call: expr.span, span: lent.span });
        this.cut();
        const part = this.temporary(expr.span, NOTHING, type);
        this.assign(part, expr.span, [lent], true);
        return { local: part, path: "*", behind: !mutable };
      }
      default: {
        const local = this.operand(expr);
        // A plain value lasts for the whole program, as what is behind a & may.
        if (!mutable && isConstant(expr)) return { local, path: "", behind: true };
        local.lent = true;
        (expr.extended ? this.kept : this.temporaries).push(local);
        return { local, path: "", behind: false };
      }
    }
  }

  // The same, and what it refers to if it is a reference.
  private behindRef(expr: Expr, mutable: boolean): Place {
    const place = this.place(expr, mutable);
    if (expr.type?.kind !== "ref") return place;
    const { local, path, behind } = place;
    return { local, path: `${path}*`, behind: behind || !expr.type.mutable };
  }

  // Works out an expression, and puts its value into `to`.
  private lower(expr: Expr, to: Local): void {
    const { span } = expr;
    if ((expr.kind === "if" || expr.kind === "block") && expr.relent) {
      // One more step on the way to the result, which rustc can name in an error.
      const value = this.temporary(span, NOTHING, expr.type);
      this.plain(expr, value);
      return this.add({ kind: "move", from: value, path: "", behind: false, to, span });
    }
    this.plain(expr, to);
  }

  private plain(expr: Expr, to: Local): void {
    const { span } = expr;
    switch (expr.kind) {
      case "number":
      case "bool":
      case "string":
      case "unit":
        return this.assign(to, span);
      case "none":
        return this.assign(to, span);
      case "some": {
        const values = expr.args.map((arg) => this.operand(arg));
        for (const value of values) this.use(value, value.span);
        return this.assign(to, span, values);
      }
      case "struct": {
        const goes: Destination = { kind: "argument", call: expr.name, givenTo: undefined };
        const values = expr.fields.map(({ value }) => this.operand(value, goes));
        for (const value of values) this.use(value, value.span);
        return this.assign(to, span);
      }
      // Only an if or a while has one, and takes it apart itself.
      case "let":
        throw new Error("A let was used outside a test.");
      case "path": {
        const values = expr.args.map((arg) => this.operand(arg));
        for (const value of values)
          this.add({ kind: "use", from: value, call: span, span: value.span });
        this.cut();
        return this.assign(to, span);
      }
      case "method":
        return this.method(expr, to);
      case "name": {
        const from = this.place(expr);
        if (expr.reborrow) {
          return this.borrow(this.behindRef(expr, false), expr.reborrow === "mutable", to, span);
        }
        return this.take(from, from.local.copy, to, span);
      }
      case "deref":
      case "index":
        return this.take(this.place(expr), isCopy(expr.type), to, span);
      // Only a & can go before one, which takes its place.
      case "slice":
        throw new Error("A slice was used with no & before it.");
      case "borrow": {
        const from = expr.through
          ? this.behindRef(expr.target, false)
          : this.place(expr.target, expr.mutable);
        return this.borrow(from, expr.mutable, to, span);
      }
      case "call":
        return this.call(expr, to);
      case "unary": {
        this.use(this.operand(expr.operand), expr.operand.span);
        // -5 is a number as it stands. Other numbers made negative are checked.
        if (expr.operator === "-" && expr.operand.kind !== "number") this.cut();
        return this.assign(to, span);
      }
      case "tuple":
      case "array": {
        const values = expr.items.map((item) => this.operand(item));
        values.forEach((value, index) => this.use(value, expr.items[index]?.span ?? span));
        return this.assign(to, span);
      }
      case "repeat":
        this.use(this.operand(expr.value), expr.value.span);
        return this.assign(to, span);
      case "field":
      case "member":
        return this.take(this.place(expr), isCopy(expr.type), to, span);
      case "set":
        this.set(expr);
        return this.assign(to, span);
      case "cast":
        // A cast never stops the program: it keeps the lowest bits.
        this.use(this.operand(expr.value), expr.value.span);
        return this.assign(to, span);
      case "binary":
        return this.binary(expr, to);
      case "assign": {
        const target = this.find(expr.target.variable);
        if (expr.operator === "=") {
          const value = this.operand(expr.value, target.goes);
          this.assign(target, span, [value]);
        } else this.changeBy(expr);
        return this.assign(to, span);
      }
      case "block":
        return this.block(expr, to);
      case "if":
        return this.if(expr, to);
      case "while":
        this.loop((exit) => {
          if (expr.condition.kind === "let") {
            const body = this.temporary(expr.body.span);
            return this.ifLet(expr.condition, expr.body, body, () => this.jumpTo(exit));
          }
          const [then, otherwise] = this.test(expr.condition);
          this.link(otherwise, [exit]);
          this.at = then;
          this.lower(expr.body, this.temporary(expr.body.span));
        });
        this.choice(expr.body, null, [expr.condition.span]);
        return this.assign(to, span);
      case "loop":
        this.loop(() => this.lower(expr.body, this.temporary(expr.body.span)));
        return this.assign(to, span);
      case "for":
        this.alone(span, () => this.for(expr));
        return this.assign(to, span);
      case "match":
        return this.alone(span, () => this.match(expr, to));
      case "break":
      case "continue": {
        const loop = this.loops.at(-1);
        if (!loop) throw new Error(`A ${expr.kind} was outside every loop.`);
        this.forget(loop.depth, span, true);
        return this.leave(expr.kind === "break" ? loop.exit : loop.head);
      }
      case "return":
        return this.return(expr);
    }
  }

  // A part of a variable, or what a reference refers to, is given a new value.
  private set(expr: SetExpr): void {
    if (expr.operator !== "=") return this.changeBy(expr);
    const value = this.operand(expr.value);
    this.write(this.place(expr.target, true), expr.span, [value]);
  }

  // += and the like, on a variable or a part of one.
  private changeBy({ operator, target, value: by, span }: AssignExpr | SetExpr): void {
    // A sum with a reference is a call to rustc, which lends it the variable first.
    if (by.type?.kind === "ref") {
      const changed = this.temporary(target.span, NOTHING, {
        kind: "ref",
        mutable: true,
        to: { kind: "unit" },
      });
      this.borrow(this.place(target, true), true, changed, target.span, true);
      const value = this.operand(by);
      this.add({ kind: "activate", from: changed, span });
      for (const given of [changed, value]) {
        this.add({ kind: "use", from: given, call: span, span: given.span });
      }
      return this.cut();
    }
    const value = this.operand(by);
    const place = this.place(target, true);
    // rustc checks a division before it reads the variable, and the others after.
    const divides = operator === "/=" || operator === "%=";
    if (divides) this.cut();
    const before = this.temporary(target.span);
    const { local: from, path } = place;
    this.add({ kind: "copy", from, path, to: before, span: target.span, whole: span });
    // A signed division has a second check, which looks at the variable first.
    if (divides && target.type?.kind === "i32") this.cut();
    this.use(before, target.span);
    this.use(value, by.span);
    if (!divides) this.cut();
    this.write(place, span);
  }

  private borrow(
    { local: from, path, behind }: Place,
    mutable: boolean,
    to: Local,
    span: Span,
    twoPhase = false,
  ): void {
    this.add({ kind: "borrow", from, path, behind, mutable, twoPhase, to, span });
  }

  private call({ name, args, target, span }: CallExpr, to: Local): void {
    const params = target?.kind === "command" ? target.command.params : [];
    const values = this.given(args, span, (index) =>
      target?.kind === "drop"
        ? { kind: "drop" }
        : { kind: "argument", call: name, givenTo: params[index]?.givenTo },
    );
    for (const value of values) {
      this.add({ kind: "use", from: value, call: span, span: value.span });
    }
    this.cut();
    const item = target?.kind === "function" ? target.item : null;
    this.assign(to, span, to.ref ? this.lending(values, item) : [], true);
  }

  // The values that a reference which a call gives back may borrow from. By the rules for
  // leaving lifetimes out, a command's borrows from the one reference that goes in.
  private lending(values: Local[], item: FunctionItem | null): Local[] {
    const all = item ? lends(item).flatMap((index) => values[index] ?? []) : values;
    return all.filter(({ ref }) => ref);
  }

  // The values given to a call.
  private given(args: Expr[], span: Span, to: (index: number) => Destination): Local[] {
    const changing: Local[] = [];
    const values = args.map((arg, index) => {
      const goes = to(index);
      // rustc lets the arguments that follow look at what a &mut variable given here
      // holds, until the call itself.
      if (arg.kind !== "name" || arg.reborrow !== "mutable" || arg.unsized) {
        return this.operand(arg, goes);
      }
      const value = this.temporary(arg.span, goes, arg.type);
      this.borrow(this.behindRef(arg, true), true, value, arg.span, true);
      changing.push(value);
      return value;
    });
    for (const value of changing) this.add({ kind: "activate", from: value, span });
    return values;
  }

  // The value before the dot, as the method takes it. What is in a variable is lent, and
  // so is what a reference refers to.
  private receiver(expr: MethodExpr): { value: Local; changing: boolean } {
    const { receiver, name, item } = expr;
    const how = expr.takes ?? "ref";
    const text = receiver.type?.kind === "ref" && receiver.type.to.kind === "str";
    if (how === "value" && receiver.type?.kind === "ref") {
      // The method takes what the reference refers to, which only a copy can be.
      const { to } = receiver.type;
      const value = this.temporary(receiver.span, NOTHING, to);
      this.take(this.behindRef(receiver, false), isCopy(to), value, receiver.span);
      return { value, changing: false };
    }
    if (how === "value" || text) {
      const goes: Destination = item
        ? { kind: "argument", call: name, givenTo: undefined }
        : { kind: "method", name };
      return { value: this.operand(receiver, goes), changing: false };
    }
    const changing = how === "mutRef";
    const lent = receiver.type?.kind === "ref" ? receiver.type.to : receiver.type;
    const type: RustType = { kind: "ref", mutable: changing, to: lent ?? { kind: "unit" } };
    const value = this.temporary(receiver.span, NOTHING, type);
    // rustc lets the values given to the method look at the value, until the call.
    this.borrow(this.behindRef(receiver, changing), changing, value, receiver.span, changing);
    return { value, changing };
  }

  private method(expr: MethodExpr, to: Local): void {
    const { span } = expr;
    const { value, changing } = this.receiver(expr);
    const args = this.given(expr.args, span, () => ({
      kind: "argument",
      call: expr.name === "push" ? (pushedTo(expr.receiver) ?? expr.name) : expr.name,
      givenTo: undefined,
    }));
    if (changing) this.add({ kind: "activate", from: value, span });
    for (const given of [value, ...args]) {
      this.add({ kind: "use", from: given, call: span, span: given.span });
    }
    this.cut();
    // A reference that one of Rust's own methods gives back borrows from the value before
    // the dot, as in trim and get.
    const from = expr.item ? this.lending([value, ...args], expr.item) : [value];
    this.assign(to, span, to.ref ? from : [], true);
  }

  // A String or a reference in a variable is lent to == and the like, not given away.
  private compared(expr: Expr): Local {
    const { kind } = expr.type ?? { kind: "unit" };
    if (!isPlace(expr) || !["String", "ref", "vec", "option"].includes(kind)) {
      return this.operand(expr);
    }
    const type: RustType = { kind: "ref", mutable: false, to: expr.type ?? { kind: "unit" } };
    const value = this.temporary(expr.span, NOTHING, type);
    this.borrow(this.place(expr), false, value, expr.span);
    return value;
  }

  private binary(expr: BinaryExpr, to: Local): void {
    const { operator, left, right, span } = expr;
    if (operator === "&&" || operator === "||") {
      const [then, otherwise] = this.test(left);
      const [settled, open] = operator === "&&" ? [otherwise, then] : [then, otherwise];
      this.at = open;
      this.alone(right.span, () => this.lower(right, to));
      const end = this.at;
      this.at = settled;
      this.assign(to, span);
      this.at = this.join(end, settled);
      return;
    }
    const comparing = !isSum(operator);
    const first = comparing ? this.compared(left) : this.operand(left);
    const second = comparing ? this.compared(right) : this.operand(right);
    this.use(first, left.span);
    this.use(second, right.span);
    if (isSum(operator)) this.cut();
    this.assign(to, span);
  }

  // Works out a condition, and gives the block for when it holds and the one for when it
  // does not. rustc takes &&, || and ! apart here, and does not work out their value.
  private test(condition: Expr): [number, number] {
    if (condition.kind === "unary" && condition.operator === "!") {
      const [then, otherwise] = this.test(condition.operand);
      return [otherwise, then];
    }
    if (condition.kind === "binary" && condition.operator === "&&") {
      const [first, no] = this.test(condition.left);
      this.at = first;
      const [then, otherwise] = this.test(condition.right);
      return [then, this.join(no, otherwise)];
    }
    if (condition.kind === "binary" && condition.operator === "||") {
      const [yes, first] = this.test(condition.left);
      this.at = first;
      const [then, otherwise] = this.test(condition.right);
      return [this.join(yes, then), otherwise];
    }
    this.alone(condition.span, () => this.use(this.operand(condition), condition.span));
    this.add({ kind: "branch", span: condition.span });
    const then = this.newBlock();
    const otherwise = this.newBlock();
    this.link(this.at, [otherwise, then]);
    return [then, otherwise];
  }

  private choice(
    first: Expr,
    second: Expr | null,
    onlyFirst: Span[],
    onlySecond: Span[] = [],
  ): void {
    this.graph.choices.push({ first, second, onlyFirst, onlySecond });
  }

  // if let or while let. The pattern's names are there only in the first part, and what was
  // made to work out the value is gone before the second.
  private ifLet(
    { pattern, value: looked }: LetExpr,
    then: BlockExpr,
    to: Local,
    otherwise: () => void,
  ): void {
    const around = this.temporaries;
    this.temporaries = [];
    const place = this.place(looked);
    const { temporaries } = this;
    this.temporaries = around;
    const end = { start: then.span.end, end: then.span.end, line: then.span.line };
    const forget = () => {
      for (const local of [...temporaries].reverse()) {
        this.add({ kind: "storageEnd", local, span: end });
      }
    };
    this.look(place, looked, [pattern]);
    const from = this.at;
    const yes = this.newBlock();
    const no = this.newBlock();
    this.link(from, pattern.kind === "none" ? [yes, no] : [no, yes]);
    this.at = yes;
    this.scoped(then.span, (scope) => {
      this.bind(pattern, place, looked, scope);
      this.lower(then, to);
    });
    forget();
    const first = this.at;
    this.at = no;
    forget();
    otherwise();
    const second = this.at;
    this.at = this.newBlock();
    this.link(first, [this.at]);
    if (this.graph.blocks[second]?.next.length === 0) this.link(second, [this.at]);
  }

  // Goes to another block for good.
  private jumpTo(block: number): void {
    this.link(this.at, [block]);
  }

  // Finds out which pattern fits.
  private look(place: Place, scrutinee: Expr, patterns: Pattern[]): void {
    const { span, type } = scrutinee;
    const { local: from, path } = type?.kind === "ref" ? followed(place, type) : place;
    this.add({ kind: "copy", from, path, to: this.temporary(span), span, looked: true });
    // A number inside Some is looked at too.
    const deep = patterns.some(
      (found) => found.kind === "some" && !["bind", "wild"].includes(found.inner.kind),
    );
    if (deep) this.add({ kind: "copy", from, path: `${path}.0`, to: this.temporary(span), span });
    this.add({ kind: "branch", span });
  }

  // Gives the names in a pattern their values.
  private bind(found: Pattern, place: Place, scrutinee: Expr, scope: Local[]): void {
    const { type } = scrutinee;
    for (const variable of boundIn(found)) {
      const local = this.variable(variable, "pattern");
      const span = variable.span;
      const lent = type?.kind === "ref" ? type : null;
      if (found.kind !== "some") this.take(place, isCopy(type), local, span);
      else {
        const { behind, ...part } = lent ? followed(place, lent) : place;
        const inside = { ...part, behind, path: `${part.path}.0` };
        if (lent) this.borrow(inside, lent.mutable, local, span);
        else if (isCopy(variable.type)) this.take(inside, true, local, span);
        else {
          const { local: from, path, slice } = inside;
          const matched = scrutinee.span;
          const move = { kind: "move", from, path, behind, to: local, span, matched } as const;
          this.add(slice ? { ...move, slice } : move);
        }
      }
      scope.push(local);
    }
  }

  private if({ condition, then, otherwise, span }: IfExpr, to: Local): void {
    if (condition.kind === "let") {
      this.ifLet(condition, then, to, () => {
        if (otherwise) this.lower(otherwise, to);
        else this.assign(to, span);
      });
      const end = { start: span.end, end: span.end, line: span.line };
      this.choice(then, null, [condition.span, end]);
      if (otherwise) this.choice(otherwise, null, [condition.span, end]);
      return;
    }
    const [yes, no] = this.test(condition);
    this.at = yes;
    this.lower(then, to);
    const end = this.at;
    this.at = no;
    if (otherwise) this.lower(otherwise, to);
    else this.assign(to, span);
    this.at = this.join(end, this.at);
    for (const arm of [yes, no]) this.markArmValue(arm);

    if (!otherwise) {
      const after = { start: span.end, end: span.end, line: span.line };
      return this.choice(then, null, [condition.span, after]);
    }
    const gap = { start: then.span.end, end: otherwise.span.start, line: then.span.line };
    this.choice(then, otherwise, [gap], [condition.span]);
  }

  // One block for each arm, which the value looked at leads to. A name in a pattern is a
  // copy of that value, since it is a number or true or false.
  private match({ scrutinee, arms, span }: MatchExpr, to: Local): void {
    const looked = listType(scrutinee.type)?.kind === "option" ? this.place(scrutinee) : null;
    if (looked)
      this.look(
        looked,
        scrutinee,
        arms.flatMap(({ patterns }) => patterns),
      );
    const from = looked ? this.at : this.lookAt(scrutinee);
    const value = this.looked;
    const starts: number[] = [];
    const ends = arms.map(({ patterns, body, span }) => {
      this.at = this.newBlock();
      // rustc's way for None comes before the one for Some.
      const none = patterns.some(({ kind }) => kind === "none");
      if (none) starts.unshift(this.at);
      else starts.push(this.at);
      const [first] = patterns;
      if (!first || boundIn(first).length === 0) this.alone(body.span, () => this.lower(body, to));
      else {
        this.scoped(span, (scope) => {
          if (looked) this.bind(first, looked, scrutinee, scope);
          else {
            const [variable] = boundIn(first);
            if (!variable) return;
            const local = this.variable(variable, "pattern");
            this.add({ kind: "copy", from: value, path: "", to: local, span: first.span });
            scope.push(local);
          }
          this.alone(body.span, () => this.lower(body, to));
        });
      }
      return this.at;
    });
    this.link(from, starts);
    const after = this.newBlock();
    for (const end of ends) this.link(end, [after]);
    this.at = after;
    // rustc words a value that may be missing as if each arm were an if with no else.
    const end = { start: span.end, end: span.end, line: span.line };
    for (const { body } of arms) this.choice(body, null, [scrutinee.span, end]);
  }

  // Works out a number or a bool for a match, and gives the block that the arms follow.
  private lookAt(scrutinee: Expr): number {
    const value = this.operand(scrutinee);
    this.use(value, scrutinee.span);
    this.add({ kind: "branch", span: scrutinee.span });
    this.looked = value;
    return this.at;
  }

  // Marks a & that is all there is to one way out of an if.
  private markArmValue(arm: number): void {
    const [first, more] = this.graph.blocks[arm]?.points ?? [];
    if (first?.kind === "borrow" && !more) first.armValue = true;
  }

  // One loop, around what body writes. A break goes to exit.
  private loop(body: (exit: number) => void): void {
    this.jump();
    const head = this.at;
    this.cut();
    const exit = this.newBlock();
    this.loops.push({ head, exit, depth: this.scopes.length });
    body(exit);
    this.link(this.at, [head]);
    this.loops.pop();
    this.at = exit;
  }

  private for({ variable, start, end, body, header }: ForExpr): void {
    // With no range, the type checker lets only an array through, which is Copy.
    const ends = [this.operand(start, end ? NOTHING : { kind: "for" })];
    if (end) ends.push(this.operand(end));
    for (const value of ends) this.use(value, value.span);
    // For a list that is lent, the for holds on to the reference, and so does each item.
    const range = this.temporary(header, { kind: "for" }, end ? null : start.type);
    this.cut();
    this.assign(range, header, ends);
    this.loop((exit) => {
      this.add({ kind: "use", from: range, call: header, span: header });
      this.cut();
      this.add({ kind: "branch", span: header });
      const done = this.newBlock();
      const more = this.newBlock();
      this.link(this.at, [done, more]);
      this.link(done, [exit]);
      this.at = more;
      this.scoped(body.braces, (scope) => {
        const local = this.variable(variable, "for");
        this.assign(local, variable.span, [range]);
        scope.push(local);
        this.lower(body, this.temporary(body.span));
      });
    });
    const bounds = { start: start.span.start, end: (end ?? start).span.end, line: start.span.line };
    this.choice(body, null, [bounds]);
  }

  private noteWhole(value: Expr | null): boolean {
    const whole = value !== null && value.kind !== "name" && value.kind !== "borrow";
    if (whole) this.graph.wholes.push(value.span);
    return whole;
  }

  private return({ value, span }: ReturnExpr): void {
    const whole = this.noteWhole(value);
    const named = value?.kind === "name" && value.variable ? this.locals.get(value.variable) : null;
    this.graph.returns.push({ span, plain: named?.origin === "parameter", whole });
    if (value) this.lower(value, this.graph.result);
    else this.assign(this.graph.result, span);
    this.forget(0, span, true);
    this.leave(this.returnTo);
  }

  // Ends the variables of the scopes from depth inwards, as a jump out of them does.
  private forget(depth: number, span: Span, jump = false): void {
    for (let i = this.scopes.length - 1; i >= depth; i--) {
      for (const local of [...(this.scopes[i] ?? [])].reverse()) {
        if (++this.forgotten > MOST_FORGOTTEN) {
          const what = "this many variables and ways out of their curly brackets";
          throw new Unsupported(span, what);
        }
        this.add({ kind: "storageEnd", local, span, ...(jump ? { jump } : {}) });
      }
    }
  }

  private scoped(span: Span, write: (scope: Local[]) => void): void {
    const scope: Local[] = [];
    this.scopes.push(scope);
    write(scope);
    this.forget(this.scopes.length - 1, span);
    this.scopes.pop();
  }

  private block({ statements, tail, braces }: BlockExpr, to: Local): void {
    this.scoped(braces, (scope) => {
      for (const statement of statements) {
        if (statement.kind === "expr") {
          const { expr } = statement;
          this.alone(expr.span, () => this.lower(expr, this.temporary(expr.span)));
          continue;
        }
        const local = this.variable(statement.variable, "let");
        if (statement.value) {
          const { value, span } = statement;
          const around = this.kept;
          this.kept = scope;
          this.alone(span, () => this.lower(value, local));
          this.kept = around;
          if (local.ref) this.add({ kind: "use", from: local, stored: true, span: local.span });
        } else if (local.ref) this.add({ kind: "storageStart", local, span: local.span });
        scope.push(local);
        // let (x, y) = ... copies each part, as every part is a number or a bool.
        for (const variable of statement.pattern?.variables ?? []) {
          const part = this.variable(variable, "let");
          this.add({ kind: "copy", from: local, path: "", to: part, span: variable.span });
          scope.push(part);
        }
      }
      if (tail) this.alone(tail.span, () => this.lower(tail, to));
      else this.assign(to, braces);
    });
  }

  body(body: BlockExpr, parameters: Variable[]): Graph {
    for (const parameter of parameters) {
      this.graph.parameters.push(this.variable(parameter, "parameter"));
    }
    const { result } = this.graph;
    this.returnTo = this.newBlock();
    this.noteWhole(body.tail);
    this.lower(body, result);
    this.link(this.at, [this.returnTo]);
    this.at = this.returnTo;
    this.use(result, body.span);
    return this.graph;
  }
}

// The graph of the main program, or of one of its functions.
export function lower(
  body: BlockExpr,
  parameters: Variable[] = [],
  result: RustType = { kind: "unit" },
): Graph {
  return new Lowering(body, result).body(body, parameters);
}
