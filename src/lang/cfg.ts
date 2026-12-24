// The control-flow graph of one body: the implied main, or a function. Its points say
// which values are written, moved, copied, lent, used and forgotten, in the order rustc
// does these things. A block is a run of points with one way in at the top, and next
// lists the blocks that may follow it.
//
// The blocks are cut where rustc cuts its own, and next is in rustc's order. Which of two
// errors rustc reports, and what it says of a value with nothing in it, follow from both.
import { isSum } from "./arithmetic";
import {
  type BinaryExpr,
  type BlockExpr,
  type CallExpr,
  type Expr,
  type ForExpr,
  type IfExpr,
  type MatchExpr,
  type MethodExpr,
  type ReturnExpr,
  type Variable,
} from "./ast";
import { Unsupported } from "./lexer";
import { method } from "./methods";
import type { RustType, Span } from "./types";

// Where a value goes that is moved into a local, so that an error can say it.
export type Destination =
  | { kind: "argument"; call: string; givenTo: string | undefined }
  | { kind: "variable"; name: string }
  | { kind: "nothing" };

export type Local = {
  name: string | null; // null: a value on its way somewhere, which has no name
  span: Span; // where it is made
  mutable: boolean;
  copy: boolean; // it can still be used after it is given to something else
  ref: boolean; // it holds a reference
  origin: "let" | "parameter" | "for" | null;
  goes: Destination;
  inner?: true; // it is made in curly brackets inside those of the body
};

// from is read and to is written.
export type Point = { span: Span } &
  // from: the values whose references the new one may hold on to
  (
    | { kind: "assign"; to: Local; from: Local[]; call: boolean }
    | { kind: "move"; from: Local; to: Local }
    // whole: the whole of a += or the like, which is where rustc reads the variable
    | { kind: "copy"; from: Local; to: Local; whole?: Span }
    // deref: the reference that from holds is lent again, as &*from. twoPhase: it counts as
    // lent for changes only from the activate that follows.
    | {
        kind: "borrow";
        armValue?: true; // it is all there is to one way out of an if
        from: Local;
        mutable: boolean;
        deref: boolean;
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

// Each way out of curly brackets forgets every variable inside them, so a program with
// very many of both makes a graph that takes too long to check. No player writes one.
const MOST_FORGOTTEN = 200_000;

type Loop = { head: number; exit: number; depth: number };

class Lowering {
  private readonly graph: Graph;
  private at = 0; // the block that new points go into
  private readonly locals = new Map<Variable, Local>();
  private readonly scopes: Local[][] = []; // the variables to forget at the end of each
  private readonly loops: Loop[] = [];
  private returnTo = 0;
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
  }

  private add(point: Point): void {
    this.graph.blocks[this.at]?.points.push(point);
  }

  private assign(to: Local, span: Span, from: Local[] = [], call = false): void {
    this.add({ kind: "assign", to, from, call, span });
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
    const copy =
      type?.kind !== "named" &&
      type?.kind !== "String" &&
      type?.kind !== "result" &&
      !(type?.kind === "ref" && type.mutable);
    const goes: Destination = { kind: "variable", name };
    const local: Local = { name, span, mutable, copy, ref: type?.kind === "ref", origin, goes };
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
    const ref = type?.kind === "ref";
    return { name: null, span, mutable: true, copy: true, ref, origin: null, goes };
  }

  private operand(expr: Expr, goes: Destination = NOTHING): Local {
    const to = this.temporary(expr.span, goes, expr.type);
    this.lower(expr, to);
    return to;
  }

  // Works out an expression, and puts its value into `to`.
  private lower(expr: Expr, to: Local): void {
    const { span } = expr;
    if ((expr.kind === "if" || expr.kind === "block") && expr.relent) {
      // One more step on the way to the result, which rustc can name in an error.
      const value = this.temporary(span, NOTHING, expr.type);
      this.plain(expr, value);
      return this.add({ kind: "move", from: value, to, span });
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
        const from = this.find(expr.variable);
        if (expr.reborrow) return this.borrow(from, expr.reborrow === "mutable", true, to, span);
        return this.add({ kind: from.copy ? "copy" : "move", from, to, span });
      }
      case "borrow": {
        const from = this.find(expr.target.variable);
        return this.borrow(from, expr.mutable, false, to, span);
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
        this.use(this.operand(expr.value), expr.value.span);
        return this.assign(to, span);
      case "setIndex": {
        const { target } = expr;
        const value = this.operand(expr.value);
        this.use(value, expr.value.span);
        const index = this.operand(target.index);
        this.use(index, target.index.span);
        this.cut();
        // The array is Copy and never lent (typecheck.ts), so this reads and changes it.
        this.use(this.find(target.value.variable), target.value.span);
        return this.assign(to, span);
      }
      case "index": {
        const array = this.operand(expr.value);
        const index = this.operand(expr.index);
        this.use(index, expr.index.span);
        // rustc checks the index before it reads the item.
        this.cut();
        this.use(array, expr.value.span);
        return this.assign(to, span);
      }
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
        } else {
          const value = this.operand(expr.value);
          // rustc checks a division before it reads the variable, and the others after.
          const divides = expr.operator === "/=" || expr.operator === "%=";
          if (divides) this.cut();
          const before = this.temporary(expr.target.span);
          const at = expr.target.span;
          this.add({ kind: "copy", from: target, to: before, span: at, whole: span });
          // A signed division has a second check, which looks at the variable first.
          if (divides && expr.target.variable?.type?.kind === "i32") this.cut();
          this.use(before, expr.target.span);
          this.use(value, expr.value.span);
          if (!divides) this.cut();
          this.assign(target, span);
        }
        return this.assign(to, span);
      }
      case "block":
        return this.block(expr, to);
      case "if":
        return this.if(expr, to);
      case "while":
        this.loop((exit) => {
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
        this.for(expr);
        return this.assign(to, span);
      case "match":
        return this.match(expr, to);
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

  private borrow(
    from: Local,
    mutable: boolean,
    deref: boolean,
    to: Local,
    span: Span,
    twoPhase = false,
  ): void {
    this.add({ kind: "borrow", from, mutable, deref, twoPhase, to, span });
  }

  private call({ name, args, target, span }: CallExpr, to: Local): void {
    const params = target?.kind === "command" ? target.command.params : [];
    const changing: Local[] = [];
    const values = args.map((arg, index) => {
      const goes: Destination = { kind: "argument", call: name, givenTo: params[index]?.givenTo };
      // rustc lets the arguments that follow look at what a &mut variable given here
      // holds, until the call itself.
      if (arg.kind !== "name" || arg.reborrow !== "mutable") return this.operand(arg, goes);
      const value = this.temporary(arg.span, goes, arg.type);
      this.borrow(this.find(arg.variable), true, true, value, arg.span, true);
      changing.push(value);
      return value;
    });
    for (const value of changing) this.add({ kind: "activate", from: value, span });
    for (const value of values) {
      this.add({ kind: "use", from: value, call: span, span: value.span });
    }
    this.cut();
    // By the rules for leaving lifetimes out, a result that is a reference borrows from
    // the one reference that goes in.
    this.assign(to, span, to.ref ? values.filter(({ ref }) => ref) : [], true);
  }

  // The value before the dot, as the method takes it. A String in a variable is lent,
  // and anything else is a value of its own, such as a &str.
  private receiver(expr: MethodExpr): { value: Local; changing: boolean } {
    const { receiver } = expr;
    const changing = method(expr.name)?.receiver === "mutRef";
    if (receiver.kind === "name" && receiver.type?.kind === "String") {
      const type: RustType = { kind: "ref", mutable: changing, to: receiver.type };
      const value = this.temporary(receiver.span, NOTHING, type);
      // rustc lets the values given to the method look at the text, until the call.
      this.borrow(this.find(receiver.variable), changing, false, value, receiver.span, changing);
      return { value, changing };
    }
    return { value: this.operand(receiver), changing: false };
  }

  private method(expr: MethodExpr, to: Local): void {
    const { span } = expr;
    const { value, changing } = this.receiver(expr);
    const args = expr.args.map((arg) => this.operand(arg));
    if (changing) this.add({ kind: "activate", from: value, span });
    for (const given of [value, ...args]) {
      this.add({ kind: "use", from: given, call: span, span: given.span });
    }
    this.cut();
    // trim gives back a &str that borrows from the text it was given.
    this.assign(to, span, expr.name === "trim" ? [value] : [], true);
  }

  // A String in a variable is lent to == and !=, not given away.
  private compared(expr: Expr): Local {
    if (expr.kind !== "name" || expr.type?.kind !== "String") return this.operand(expr);
    const type: RustType = { kind: "ref", mutable: false, to: expr.type };
    const value = this.temporary(expr.span, NOTHING, type);
    this.borrow(this.find(expr.variable), false, false, value, expr.span);
    return value;
  }

  private binary(expr: BinaryExpr, to: Local): void {
    const { operator, left, right, span } = expr;
    if (operator === "&&" || operator === "||") {
      const [then, otherwise] = this.test(left);
      const [settled, open] = operator === "&&" ? [otherwise, then] : [then, otherwise];
      this.at = open;
      this.lower(right, to);
      const end = this.at;
      this.at = settled;
      this.assign(to, span);
      this.at = this.join(end, settled);
      return;
    }
    const comparing = operator === "==" || operator === "!=";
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
    this.use(this.operand(condition), condition.span);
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

  private if({ condition, then, otherwise, span }: IfExpr, to: Local): void {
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
    const value = this.operand(scrutinee);
    this.use(value, scrutinee.span);
    this.add({ kind: "branch", span: scrutinee.span });
    const from = this.at;
    const starts: number[] = [];
    const ends = arms.map(({ patterns, body, span }) => {
      this.at = this.newBlock();
      starts.push(this.at);
      const [first] = patterns;
      if (first?.kind !== "bind") this.lower(body, to);
      else {
        this.scoped(span, (scope) => {
          const local = this.variable(first.variable, "let");
          this.add({ kind: "copy", from: value, to: local, span: first.span });
          scope.push(local);
          this.lower(body, to);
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
    const ends = end ? [this.operand(start), this.operand(end)] : [this.operand(start)];
    for (const value of ends) this.use(value, value.span);
    const range = this.temporary(header);
    this.cut();
    this.assign(range, header, ends);
    this.loop((exit) => {
      this.use(range, header);
      this.cut();
      this.add({ kind: "branch", span: header });
      const done = this.newBlock();
      const more = this.newBlock();
      this.link(this.at, [done, more]);
      this.link(done, [exit]);
      this.at = more;
      this.scoped(body.braces, (scope) => {
        const local = this.variable(variable, "for");
        this.assign(local, variable.span);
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
          this.lower(statement.expr, this.temporary(statement.expr.span));
          continue;
        }
        const local = this.variable(statement.variable, "let");
        if (statement.value) {
          this.lower(statement.value, local);
          if (local.ref) this.add({ kind: "use", from: local, stored: true, span: local.span });
        } else if (local.ref) this.add({ kind: "storageStart", local, span: local.span });
        scope.push(local);
        // let (x, y) = ... copies each part, as every part is a number or a bool.
        for (const variable of statement.pattern?.variables ?? []) {
          const part = this.variable(variable, "let");
          this.add({ kind: "copy", from: local, to: part, span: variable.span });
          scope.push(part);
        }
      }
      if (tail) this.lower(tail, to);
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
