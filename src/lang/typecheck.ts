// Gives every expression and variable its type, as rustc would, and reports values of
// the wrong kind or number. Where rustc would say something we have not checked, the
// program is unsupported.
import type {
  BinaryExpr,
  BlockExpr,
  CallExpr,
  Expr,
  ForExpr,
  FunctionItem,
  IfExpr,
  JumpExpr,
  LoopExpr,
  NumberExpr,
  Program,
  ReturnExpr,
  Statement,
  Target,
  UnaryExpr,
  Variable,
} from "./ast";
import { count, wants } from "./commands";
import { digits, Unsupported } from "./lexer";
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";

// An int is a whole number whose type is not settled yet. Uses of it settle it, and
// one that nothing settles is an i32.
// An open one is not even known to be a number. Anything settles it.
type IntVar = { kind: "int"; settled: Ty | null };
type Open = { kind: "open"; settled: Ty | null };
type Ty = { kind: "u32" | "i32" | "bool" | "unit" | "never" | "error" } | IntVar | Open;

const U32: Ty = { kind: "u32" };
const I32: Ty = { kind: "i32" };
const BOOL: Ty = { kind: "bool" };
const UNIT: Ty = { kind: "unit" };
const NEVER: Ty = { kind: "never" };
const ERROR: Ty = { kind: "error" };

const newInt = (): Ty => ({ kind: "int", settled: null });

const settledAs = (ty: Ty): Ty | null =>
  ty.kind === "int" || ty.kind === "open" ? ty.settled : null;

function resolve(ty: Ty): Ty {
  let end = ty;
  for (let next = settledAs(end); next; next = settledAs(end)) end = next;
  // Points every link on the way straight at the end, or a long program would walk an
  // ever longer chain.
  let link = ty;
  while (link !== end && (link.kind === "int" || link.kind === "open") && link.settled) {
    const next: Ty = link.settled;
    link.settled = end;
    link = next;
  }
  return end;
}

const isNumber = (ty: Ty) => ["u32", "i32", "int"].includes(resolve(ty).kind);

// Makes two types the same, if they can be. An error goes with anything.
function unify(first: Ty, second: Ty): boolean {
  const a = resolve(first);
  const b = resolve(second);
  if (a === b || a.kind === "error" || b.kind === "error") return true;
  if (a.kind === "open") a.settled = b;
  else if (b.kind === "open") b.settled = a;
  else if (a.kind === "int" && isNumber(b)) a.settled = b;
  else if (b.kind === "int" && isNumber(a)) b.settled = a;
  else return a.kind === b.kind;
  return true;
}

// Whether a value may be used where another type is wanted.
const coerce = (actual: Ty, wanted: Ty) =>
  resolve(actual).kind === "never" || unify(actual, wanted);

function inWords(ty: Ty): string {
  const { kind } = resolve(ty);
  if (kind === "u32") return "a u32";
  if (kind === "i32") return "an i32";
  if (kind === "bool") return "true or false";
  if (kind === "int") return "a whole number";
  return "nothing";
}

// What a place wants. lead starts a sentence that the type ends.
type Wanted = { ty: Ty; lead: string } | null;

const condition = (lead: string): Wanted => ({ ty: BOOL, lead });

// Where rustc points when a block should give a value and gives none, and what to say
// if the usual words will not do.
type Empty = { span: Span; plain?: string };

type Loop = { isLoop: boolean; broken: boolean; wanted: Wanted; reported: boolean };

type Literal = {
  expr: NumberExpr;
  ty: Ty;
  negated: boolean;
  givenTo: string | null;
  excludedEnd: boolean; // written after ".."
};

const MAXIMUM = { u32: 4294967295n, i32: 2147483647n };

// What an error in an argument or a result needs to know about a function.
type Called = { signature: CommandSignature; params: Ty[]; result: Ty };

// The span rustc marks in the else of an if whose two parts differ: its last value, or
// its last instruction.
function lastValue(expr: Expr): Span {
  if (expr.kind !== "block") return expr.span;
  if (expr.tail) return lastValue(expr.tail);
  const last = expr.statements.at(-1);
  if (!last) return expr.braces;
  return last.kind === "expr" ? last.expr.span : last.span;
}

// These pass what is wanted of them down to the values inside them.
const passesOn = (expr: Expr) =>
  expr.kind === "block" || expr.kind === "if" || expr.kind === "loop";

class Checker {
  readonly errors: Diagnostic[] = [];
  readonly literals: Literal[] = [];
  private readonly variables = new Map<Variable, Ty>();
  private readonly expressions: [Expr, Ty][] = [];
  private negations: { span: Span; ty: Ty }[] = [];
  private loops: (Loop | null)[] = []; // null stands for the condition of a while
  // As in rustc: nothing after this point can be reached.
  private diverges = false;
  private result: Ty = UNIT;
  private returnLead = "";
  // As in rustc: after one return that does not fit, no other return is reported.
  private returnFailed = false;

  private report(code: string, message: string, plain: string, span: Span): void {
    this.errors.push({ code, message, plain, span, related: [] });
  }

  private mismatch(
    span: Span,
    wanted: NonNullable<Wanted>,
    actual: Ty,
    plain = `${wanted.lead} ${inWords(wanted.ty)}, but this is ${inWords(actual)}.`,
  ): void {
    this.report("E0308", "mismatched types", plain, span);
  }

  private fromRust(type: RustType, span: Span): Ty {
    if (type.kind === "named") throw new Unsupported(span, `the type ${type.name}`);
    if (type.kind === "ref") throw new Unsupported(span, "borrowing with &");
    return { u32: U32, i32: I32, bool: BOOL, unit: UNIT }[type.kind];
  }

  // Checks an expression. When something is wanted of it, says if it does not fit.
  // A block, if or loop whose value does not fit gives an error, as in rustc, so that
  // nothing more is said about it.
  check(expr: Expr, wanted: Wanted): Ty {
    const ty = this.typeOf(expr, wanted);
    if (wanted && !passesOn(expr) && !coerce(ty, wanted.ty)) {
      this.mismatch(expr.span, wanted, ty);
    }
    return ty;
  }

  private typeOf(expr: Expr, wanted: Wanted): Ty {
    const ty = this.compute(expr, wanted);
    this.expressions.push([expr, ty]);
    if (resolve(ty).kind === "never") this.diverges = true;
    return ty;
  }

  private compute(expr: Expr, wanted: Wanted): Ty {
    switch (expr.kind) {
      case "number":
        return this.number(expr);
      case "bool":
        return BOOL;
      case "unit":
        return UNIT;
      case "name":
        return (expr.variable && this.variables.get(expr.variable)) || ERROR;
      case "call":
        return this.call(expr);
      case "unary":
        return this.unary(expr, wanted);
      case "binary":
        return this.binary(expr);
      case "assign": {
        const target = this.check(expr.target, null);
        if (expr.operator !== "=") {
          this.sum(target, this.check(expr.value, null), expr.span);
          return UNIT;
        }
        const wanted = { ty: target, lead: `${expr.target.name} holds` };
        const value = this.check(expr.value, wanted);
        // rustc says no more about an assignment that it could not type.
        return [target, value].some((ty) => resolve(ty).kind === "error") ? ERROR : UNIT;
      }
      case "borrow":
        throw new Unsupported(expr.span, "borrowing with &");
      case "block":
        return this.block(expr, wanted);
      case "if":
        return this.if(expr, wanted);
      case "loop":
        return this.loop(expr, wanted);
      case "while": {
        const diverges = this.diverges;
        // rustc does not let break or continue in the condition reach an outer loop.
        this.loops.push(null);
        this.check(expr.condition, condition("The condition of a while must be"));
        this.loops.pop();
        this.body(expr.body, false);
        // The condition is part of the loop, so it does not decide what comes after.
        this.diverges = diverges;
        return UNIT;
      }
      case "for":
        return this.for(expr);
      case "break":
      case "continue":
        return this.jump(expr);
      case "return":
        return this.return(expr);
    }
  }

  private number(expr: NumberExpr): Ty {
    const suffix = /[iu]32$/.exec(expr.text)?.[0];
    let ty = newInt();
    if (suffix) ty = suffix === "u32" ? U32 : I32;
    this.literals.push({ expr, ty, negated: false, givenTo: null, excludedEnd: false });
    return ty;
  }

  private unary({ operator, operand, span }: UnaryExpr, wanted: Wanted): Ty {
    // rustc passes what is wanted on through - and !, so that an if or a block inside
    // reports its own values.
    const ty = resolve(this.typeOf(operand, wanted));
    if (ty.kind === "error") return ty;
    if (operator === "!") {
      if (ty.kind === "bool" || isNumber(ty)) return ty;
      throw new Unsupported(span, "! before something that is not true, false or a number");
    }
    const sign = { start: span.start, end: span.start + 1, line: span.line };
    if (!isNumber(ty) || ty.kind === "u32") throw new Unsupported(sign, "a negative number");
    if (operand.kind === "number") {
      const literal = this.literals.at(-1);
      if (literal?.expr === operand) literal.negated = true;
    }
    // It may yet turn out to be a u32, which cannot be negative.
    if (ty.kind === "int") this.negations.push({ span: sign, ty });
    return ty;
  }

  // The two sides of + - * / % and their compound forms. rustc has several errors for
  // these, and we have checked none of them.
  private sum(left: Ty, right: Ty, span: Span): Ty {
    const a = resolve(left);
    if (a.kind === "error") return a;
    if (isNumber(a) && (resolve(right).kind === "error" || (isNumber(right) && unify(a, right)))) {
      return a;
    }
    throw new Unsupported(span, "a sum with these kinds of value");
  }

  private binary(expr: BinaryExpr): Ty {
    const { operator, left, right, span } = expr;
    if (operator === "&&" || operator === "||") {
      const wanted = condition(`Each side of ${operator} must be`);
      this.check(left, wanted);
      const diverges = this.diverges;
      this.check(right, wanted);
      this.diverges = diverges;
      return BOOL;
    }
    const first = this.check(left, null);
    if (["+", "-", "*", "/", "%"].includes(operator)) {
      return this.sum(first, this.check(right, null), span);
    }
    this.compare(resolve(first), right, span);
    return BOOL;
  }

  private compare(left: Ty, right: Expr, span: Span): void {
    if (["u32", "i32", "bool"].includes(left.kind)) {
      const lead = "Both sides of a comparison must be the same kind. The right side must be";
      this.check(right, { ty: left, lead });
      return;
    }
    const second = resolve(this.check(right, null));
    if (left.kind === "error") return;
    const fits = second.kind === "error" || (isNumber(second) && unify(left, second));
    if (left.kind !== "int" || !fits) {
      throw new Unsupported(span, "a comparison of these kinds of value");
    }
  }

  private call(expr: CallExpr): Ty {
    const { target } = expr;
    if (target?.kind !== "command" && target?.kind !== "function") {
      for (const arg of expr.args) this.check(arg, null);
      // check.ts found that there is no such function.
      if (target) this.errors.push(target.error);
      return ERROR;
    }
    const called = this.called(target, expr.nameSpan);
    const { signature, params, result } = called;
    const given = expr.args.length;
    const wrong: { span: Span; wanted: NonNullable<Wanted>; ty: Ty }[] = [];
    expr.args.forEach((arg, index) => {
      const ty = params[index];
      const name = signature.params[index]?.name;
      if (!ty) {
        this.check(arg, null);
        return;
      }
      const wanted = { ty, lead: `${expr.name} needs ${name} to be` };
      if (passesOn(arg)) {
        this.check(arg, wanted);
        return;
      }
      // rustc gathers these, and reports them together.
      const actual = this.typeOf(arg, wanted);
      const literal = this.literals.at(-1);
      if (literal?.expr === arg) literal.givenTo = expr.name;
      if (!coerce(actual, ty)) wrong.push({ span: arg.span, wanted, ty: actual });
    });

    const [first] = wrong;
    if (given !== params.length) {
      const gave = given === 0 ? "none" : count(given, "value");
      this.report(
        "E0061",
        `this function takes ${count(params.length, "argument")} but ${count(given, "argument")} ${given === 1 ? "was" : "were"} supplied`,
        `${expr.name} ${wants(signature)}. You gave it ${gave}.`,
        expr.nameSpan,
      );
    } else if (wrong.length > 1) {
      this.report(
        "E0308",
        "arguments to this function are incorrect",
        `${expr.name} ${wants(signature)}. Check the kind of each value, and their order.`,
        expr.nameSpan,
      );
    } else if (first) {
      this.mismatch(first.span, first.wanted, first.ty);
    }
    return result;
  }

  private called(target: Exclude<Target, { kind: "unknown" }>, nameSpan: Span): Called {
    if (target.kind === "command") {
      const { command } = target;
      return {
        signature: command,
        params: command.params.map((param) => this.fromRust(param.type, nameSpan)),
        result: this.fromRust(command.result, nameSpan),
      };
    }
    const { item } = target;
    const params = item.params.map(({ variable, annotation }) => ({
      name: variable.name,
      type: annotation.type,
    }));
    const result = item.result?.type ?? { kind: "unit" };
    return {
      signature: { name: item.name, params, result },
      params: item.params.map(({ annotation }) => this.fromRust(annotation.type, annotation.span)),
      result: item.result ? this.fromRust(item.result.type, item.result.span) : UNIT,
    };
  }

  private block(block: BlockExpr, wanted: Wanted, empty: Empty = { span: block.braces }): Ty {
    const before = this.diverges;
    this.diverges = false;
    for (const statement of block.statements) this.statement(statement);
    let ty = UNIT;
    if (block.cutShort) ty = ERROR;
    else if (block.tail) {
      ty = this.check(block.tail, wanted);
      if (wanted && !coerce(ty, wanted.ty)) ty = ERROR;
    } else if (this.diverges) ty = NEVER;
    else if (wanted && !coerce(UNIT, wanted.ty)) {
      this.mismatch(empty.span, wanted, UNIT, empty.plain);
      ty = ERROR;
    }
    this.diverges ||= before;
    return ty;
  }

  private statement(statement: Statement): void {
    if (statement.kind === "expr") {
      const lead = "A line that ends with no semicolon here must give";
      this.check(statement.expr, statement.semicolon ? null : { ty: UNIT, lead });
      return;
    }
    const { variable, annotation, value } = statement;
    const declared = annotation && this.fromRust(annotation.type, annotation.span);
    const wanted = declared && { ty: declared, lead: `${variable.name} is declared as` };
    // check.ts has refused a let with no value.
    const ty = value ? this.check(value, wanted) : ERROR;
    if (!declared && resolve(ty).kind === "never") {
      throw new Unsupported(statement.span, "a let whose value never arrives");
    }
    // rustc says nothing more about a variable whose value it could not type.
    this.variables.set(variable, resolve(ty).kind === "error" ? ERROR : (declared ?? ty));
  }

  private if({ condition: test, then, otherwise, span }: IfExpr, wanted: Wanted): Ty {
    const tested = this.check(test, condition("The condition of an if must be"));
    // rustc says no more about an if whose condition it could not type.
    const lost = resolve(tested).kind === "error";
    const before = this.diverges;
    if (!otherwise) {
      const alone = this.ifAlone(then, wanted, span);
      this.diverges = before;
      return lost ? ERROR : alone;
    }
    this.diverges = false;
    const first = this.check(then, wanted);
    const firstDiverges = this.diverges;
    this.diverges = false;
    const second = this.check(otherwise, wanted);
    // As in rustc, two parts that both leave early must still give the same kind.
    this.diverges = before || (firstDiverges && this.diverges);
    const result = wanted
      ? this.all(wanted.ty, first, second)
      : this.either(first, second, lastValue(otherwise));
    return lost ? ERROR : result;
  }

  private all(wanted: Ty, ...branches: Ty[]): Ty {
    return branches.some((ty) => resolve(ty).kind === "error") ? ERROR : wanted;
  }

  private ifAlone(then: BlockExpr, wanted: Wanted, span: Span): Ty {
    if (wanted && resolve(wanted.ty).kind === "unit") {
      return resolve(this.check(then, wanted)).kind === "error" ? ERROR : UNIT;
    }
    const ty = resolve(this.check(then, null));
    if (wanted || !["unit", "never", "error"].includes(ty.kind)) {
      throw new Unsupported(span, "an if with no else, where a value is needed");
    }
    return ty.kind === "error" ? ERROR : UNIT;
  }

  // The type of an if and else when nothing outside says what it should be.
  private either(first: Ty, second: Ty, span: Span): Ty {
    if (resolve(first).kind === "never") return second;
    if (resolve(second).kind === "never") return first;
    if (!unify(first, second)) {
      this.report(
        "E0308",
        "`if` and `else` have incompatible types",
        `Both parts of an if and else must give the same kind of value. One gives ${inWords(first)} and the other ${inWords(second)}.`,
        span,
      );
      return ERROR;
    }
    return resolve(second).kind === "error" ? second : first;
  }

  // The body of a loop. What happens inside does not decide what comes after.
  private body(block: BlockExpr, isLoop: boolean, wanted: Wanted = null): Loop {
    const loop = { isLoop, broken: false, wanted, reported: false };
    const diverges = this.diverges;
    this.loops.push(loop);
    this.check(block, { ty: UNIT, lead: "The body of a loop must give" });
    this.loops.pop();
    this.diverges = diverges;
    return loop;
  }

  private loop({ body }: LoopExpr, wanted: Wanted): Ty {
    const { broken, reported } = this.body(body, true, wanted);
    if (!broken) return NEVER;
    if (reported) return ERROR;
    return wanted ? wanted.ty : UNIT;
  }

  private for({ variable, start, end, inclusive, body }: ForExpr): Ty {
    const first = resolve(this.check(start, null));
    const refuse = (): never => {
      throw new Unsupported(start.span, "a for over something that is not a range of numbers");
    };
    if (first.kind !== "error" && (!end || !isNumber(first))) refuse();
    if (end && first.kind === "error") {
      // rustc wants nothing of the other end, so an if or a block there agrees with itself.
      this.typeOf(end, { ty: ERROR, lead: "" });
    } else if (end) {
      const lead = "Both ends of a range must be the same kind. This end must be";
      this.check(end, { ty: first, lead });
    }
    const last = this.literals.at(-1);
    if (last && last.expr === end && !inclusive) last.excludedEnd = true;
    // With a start it cannot type, rustc takes the variable's kind from its first use.
    const open: Ty = { kind: "open", settled: null };
    this.variables.set(variable, first.kind === "error" ? open : first);
    this.body(body, false);
    return UNIT;
  }

  private jump({ kind, span }: JumpExpr): Ty {
    const loop = this.loops.at(-1);
    if (!loop) throw new Unsupported(span, `${kind} outside a loop`);
    if (kind === "continue" || !loop.isLoop) return NEVER;
    loop.broken = true;
    const { wanted } = loop;
    // rustc reports only the first break that does not fit.
    if (wanted && !loop.reported && !coerce(UNIT, wanted.ty)) {
      this.mismatch(span, wanted, UNIT);
      loop.reported = true;
    }
    return NEVER;
  }

  private return({ value, span }: ReturnExpr): Ty {
    if (value) this.returned(value);
    else if (this.result.kind !== "unit") throw new Unsupported(span, "return with no value");
    return NEVER;
  }

  private returned(value: Expr): void {
    const wanted = { ty: this.result, lead: this.returnLead };
    // A block or an if reports its own values, whatever came before.
    const ty = this.typeOf(value, wanted);
    const failed = resolve(ty).kind === "error";
    if (!failed && !passesOn(value) && !this.returnFailed && !coerce(ty, wanted.ty)) {
      this.mismatch(value.span, wanted, ty);
      this.returnFailed = true;
    }
    this.returnFailed ||= failed;
  }

  private startBody(result: Ty, returnLead: string): void {
    this.result = result;
    this.returnLead = returnLead;
    this.returnFailed = false;
    this.diverges = false;
    this.loops = [];
  }

  main(body: BlockExpr): void {
    this.startBody(UNIT, "return here must give");
    this.block(body, { ty: UNIT, lead: "The last line of the program must give" });
  }

  functionBody({ name, params, result, body }: FunctionItem): void {
    const ty = result ? this.fromRust(result.type, result.span) : UNIT;
    this.startBody(ty, `${name} gives back`);
    for (const { variable, annotation } of params) {
      this.variables.set(variable, this.fromRust(annotation.type, annotation.span));
    }
    const lead = `${name} says it gives back`;
    // With no last value at all, rustc points at the result type, and we say what to do.
    const empty = result && {
      span: result.span,
      plain: `${lead} ${inWords(ty)}, but its last line gives nothing. Write the value on the last line, with no semicolon.`,
    };
    this.block(body, { ty, lead }, empty ?? undefined);
  }

  // Settles what is left open, and writes the types into the tree.
  finish(): void {
    for (const { span, ty } of this.negations) {
      if (resolve(ty).kind === "u32") throw new Unsupported(span, "a negative number");
    }
    const written = (ty: Ty): RustType | null => {
      const settled = resolve(ty);
      if (settled.kind === "int") settled.settled = I32;
      const { kind } = resolve(ty);
      return kind === "u32" || kind === "i32" || kind === "bool" || kind === "unit"
        ? { kind }
        : null;
    };
    for (const [variable, ty] of this.variables) variable.type = written(ty);
    for (const [expr, ty] of this.expressions) expr.type = written(ty);
  }

  // rustc looks for numbers that are too big only once everything else is right.
  numbersTooBig(): Diagnostic[] {
    const tooBig = this.literals.flatMap(({ expr, ty, negated, givenTo, excludedEnd }) => {
      const type = resolve(ty).kind === "u32" ? "u32" : "i32";
      const max = MAXIMUM[type] + (negated ? 1n : 0n);
      const value = BigInt(digits(expr.text));
      if (value <= max) return [];
      // rustc words this one differently, and marks the whole range.
      if (excludedEnd && value === max + 1n) {
        throw new Unsupported(expr.token, "a range that ends one past the largest number");
      }
      const plain = givenTo
        ? `${expr.text} is too big for ${givenTo}. The largest number it can take is ${MAXIMUM[type]}.`
        : `${expr.text} is too big for ${inWords(ty)}. The largest ${type} is ${MAXIMUM[type]}.`;
      const message = `literal out of range for \`${type}\``;
      return [{ code: "overflowing_literals", message, plain, span: expr.token, related: [] }];
    });
    return tooBig.sort((a, b) => a.span.start - b.span.start);
  }
}

// errors are in rustc's order: the main program, then each function. tooBig is shown
// only when there is nothing else to report.
export function typecheck(program: Program): { errors: Diagnostic[]; tooBig: Diagnostic[] } {
  const checker = new Checker();
  checker.main(program.body);
  for (const item of program.functions) checker.functionBody(item);
  checker.finish();
  return { errors: checker.errors, tooBig: checker.numbersTooBig() };
}
