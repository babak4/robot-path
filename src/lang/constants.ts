// Follows the values that are fixed before the program runs, and refuses the program if
// one of them overflows or divides by zero. rustc has lints that do the same, in ways
// that we do not copy. So we look everywhere, also in code that never runs.
import {
  cast,
  compare,
  invert,
  isSum,
  LARGEST,
  negate,
  numberType,
  outOfRange,
  overflows,
  sum,
  type Sum,
} from "./arithmetic";
import {
  forEachChild,
  rootVariable,
  type AssignExpr,
  type BinaryExpr,
  type BlockExpr,
  type Expr,
  type IfExpr,
  type IndexExpr,
  type MatchExpr,
  type Program,
  type SetExpr,
  type UnaryExpr,
  type Variable,
} from "./ast";
import { isNumberKind } from "./infer";
import { digits, Unsupported } from "./lexer";
import { boundIn, patternMatches } from "./match";
import type { Diagnostic, Span } from "./types";

// A number that does not fit its type. rustc cuts it short in a way we do not copy.
const TOO_BIG = Symbol("too big");

// undefined: not fixed.
// An array of values is a tuple or an array.
type Value = number | boolean | typeof TOO_BIG | undefined | Value[];

const same = (a: Value, b: Value): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, index) => same(value, b[index]))
    : a === b;
type Values = Map<Variable, Value>;

type Branch = { value: Value; changed: Values };

// What rustc can reach decides what it knows. It throws away code that no run can get
// to, and then knows more about a variable with fewer changes left. A jump or an endless
// loop is what puts code out of reach, so everything here asks jumpsAway about that.
// Rather than copy what rustc makes of a change, a break or a continue that is out of
// reach, we do not judge a program that has one. So every one that is left can happen.
const jumping = new WeakMap<Expr, boolean>();

// Whether the end of this is never reached: it always jumps away, or loops for ever.
function jumpsAway(expr: Expr): boolean {
  let jumps = jumping.get(expr);
  if (jumps === undefined) jumping.set(expr, (jumps = alwaysJumps(expr)));
  return jumps;
}

function alwaysJumps(expr: Expr): boolean {
  switch (expr.kind) {
    case "break":
    case "continue":
    case "return":
      return true;
    case "loop":
      return !jumpsOut(expr.body, "break");
    case "while":
      return jumpsAway(expr.condition);
    case "for":
      return jumpsAway(expr.start) || (expr.end !== null && jumpsAway(expr.end));
    case "if": {
      const { condition, then, otherwise } = expr;
      if (jumpsAway(condition)) return true;
      return otherwise !== null && jumpsAway(then) && jumpsAway(otherwise);
    }
    case "match":
      return jumpsAway(expr.scrutinee) || expr.arms.every(({ body }) => jumpsAway(body));
    default: {
      // The right side of && and || may not run.
      if (expr.kind === "binary" && (expr.operator === "&&" || expr.operator === "||")) {
        return jumpsAway(expr.left);
      }
      let found = false;
      forEachChild(expr, (child) => (found ||= jumpsAway(child)));
      return found;
    }
  }
}

// Whether this has a break or continue for the loop around it.
function jumpsOut(expr: Expr, jump: "break" | "continue"): boolean {
  if (expr.kind === jump) return true;
  // The jumps in a loop are that loop's own, but not those in the range of a for.
  if (expr.kind === "loop" || expr.kind === "while") return false;
  if (expr.kind === "for") {
    return jumpsOut(expr.start, jump) || (expr.end !== null && jumpsOut(expr.end, jump));
  }
  let found = false;
  forEachChild(expr, (child) => (found ||= jumpsOut(child, jump)));
  return found;
}

// Refuses a change or a jump that no run can reach. gone means that this is such a place.
function refuseOutOfReach(expr: Expr, gone: boolean): void {
  if (expr.kind === "if") {
    // Neither part runs after the other.
    refuseOutOfReach(expr.condition, gone);
    const never = gone || jumpsAway(expr.condition);
    refuseOutOfReach(expr.then, never);
    if (expr.otherwise) refuseOutOfReach(expr.otherwise, never);
    return;
  }
  if (expr.kind === "match") {
    // No arm runs after another.
    refuseOutOfReach(expr.scrutinee, gone);
    const never = gone || jumpsAway(expr.scrutinee);
    for (const { body } of expr.arms) refuseOutOfReach(body, never);
    return;
  }
  // The parts run in this order, so nothing runs after one that jumps away.
  let never = gone;
  forEachChild(expr, (child) => {
    refuseOutOfReach(child, never);
    never ||= jumpsAway(child);
  });
  // An assignment is made after its value is worked out, so the value can jump past it.
  const jump = expr.kind === "break" || expr.kind === "continue";
  const change = expr.kind === "assign" || expr.kind === "set";
  if ((jump && gone) || (change && never)) {
    const advice =
      "Nothing reaches this line, as a jump or an endless loop always comes before it.";
    throw new Unsupported(expr.span, "an instruction that can never run", advice);
  }
}

// The variables that the expression gives a new value.
function assigned(expr: Expr, found = new Set<Variable>()): Set<Variable> {
  if (expr.kind === "assign" && expr.target.variable) found.add(expr.target.variable);
  if (expr.kind === "set") {
    const variable = rootVariable(expr.target);
    if (variable) found.add(variable);
  }
  forEachChild(expr, (child) => assigned(child, found));
  return found;
}

// The variables that are lent with &mut somewhere in the expression.
function lentToChange(expr: Expr, found = new Set<Variable>()): Set<Variable> {
  const variable = expr.kind === "borrow" && expr.mutable ? rootVariable(expr.target) : null;
  if (variable) found.add(variable);
  // To rustc, += with a reference is a call that is lent the variable.
  if (expr.kind === "assign" && expr.value.type?.kind === "ref" && expr.target.variable) {
    found.add(expr.target.variable);
  }
  // So is a method that takes &mut self.
  const changed = expr.kind === "method" && expr.takes === "mutRef" && rootVariable(expr.receiver);
  if (changed) found.add(changed);
  forEachChild(expr, (child) => lentToChange(child, found));
  return found;
}

// Whether a jump could leave from somewhere in this, so that what follows may not run.
function mayJump(expr: Expr): boolean {
  if (expr.kind === "break" || expr.kind === "continue" || expr.kind === "return") return true;
  // A loop or a while may never end.
  if (expr.kind === "loop" || expr.kind === "while") return true;
  let found = false;
  forEachChild(expr, (child) => (found ||= mayJump(child)));
  return found;
}

// A sum of numbers written in the program, worked out in one expression.
function written(expr: Expr): boolean {
  if (expr.kind === "number") return true;
  if (expr.kind === "unary") return expr.operator === "-" && expr.operand.kind === "number";
  return (
    expr.kind === "binary" && isSum(expr.operator) && written(expr.left) && written(expr.right)
  );
}

// rustc's arithmetic_overflow lint. We give it only where we are sure that rustc looks:
// in a sum of written numbers that every run of the body reaches.
function overflowLint(span: Span): Diagnostic {
  return {
    code: "arithmetic_overflow",
    message: "this arithmetic operation will overflow",
    plain:
      "This sum gives a number too big or too small for its type, so Rust stops here. " +
      "Use smaller numbers, or a type that holds more.",
    span,
    related: [],
  };
}

// The number of items of an array, or of one that a reference refers to.
function lengthOf(list: Expr): number | undefined {
  const type = list.type?.kind === "ref" ? list.type.to : list.type;
  return type?.kind === "array" ? type.length : undefined;
}

function indexLint({ span, value }: IndexExpr, at: number, length: number): Diagnostic {
  const name = value.kind === "name" ? value.name : "this array";
  const last = value.kind === "name" ? `${name}[${length - 1}]` : `number ${length - 1}`;
  const missing = value.kind === "name" ? `${name}[${at}]` : `number ${at}`;
  return {
    code: "unconditional_panic",
    message: "this operation will panic at runtime",
    plain:
      `${name} has ${length} items, counted from 0, so the last is ${last}. ` +
      `There is no ${missing}.`,
    span,
    related: [],
  };
}

// Whether the body can lead back to its start.
const goesRound = (body: BlockExpr) => !jumpsAway(body) || jumpsOut(body, "continue");

type Loop = { isLoop: boolean; changing: Variable[]; exits: Values[] };

class Constants {
  readonly lints: Diagnostic[] = [];
  // Whether every run of the body reaches the place being followed.
  private certain = true;
  private values: Values = new Map();
  private journal: [Variable, Value][] = [];
  private loops: Loop[] = [];

  // changing: the variables that a &mut can change from somewhere else.
  constructor(private readonly changing: Set<Variable>) {}

  private set(variable: Variable, value: Value): void {
    this.journal.push([variable, this.values.get(variable)]);
    this.values.set(variable, this.changing.has(variable) ? undefined : value);
  }

  // Follows a part of the program that may or may not run, then takes it back.
  private branch(follow: () => Value): Branch {
    const start = this.journal.length;
    const value = follow();
    const changed: Values = new Map();
    for (const [variable] of this.journal.slice(start)) {
      changed.set(variable, this.values.get(variable));
    }
    for (const [variable, before] of this.journal.splice(start).reverse()) {
      this.values.set(variable, before);
    }
    return { value, changed };
  }

  private keep({ changed, value }: Branch): Value {
    for (const [variable, after] of changed) this.set(variable, after);
    return value;
  }

  // After either of two parts, only what both agree on is fixed.
  private merge(first: Values, second: Values): void {
    for (const variable of new Set([...first.keys(), ...second.keys()])) {
      const now = this.values.get(variable);
      const one = first.has(variable) ? first.get(variable) : now;
      const other = second.has(variable) ? second.get(variable) : now;
      this.set(variable, same(one, other) ? one : undefined);
    }
  }

  // Follows a part that a run may not reach.
  private perhaps<T>(follow: () => T): T {
    const before = this.certain;
    this.certain = false;
    try {
      return follow();
    } finally {
      this.certain = before;
    }
  }

  private forget(variables: Variable[]): void {
    for (const variable of variables) this.set(variable, undefined);
  }

  follow(expr: Expr): Value {
    switch (expr.kind) {
      case "number": {
        const value = BigInt(digits(expr.text));
        const max = LARGEST[numberType(expr.type) ?? "i32"];
        return value > max ? TOO_BIG : Number(value);
      }
      case "bool":
        return expr.value;
      case "name":
        return expr.variable ? this.values.get(expr.variable) : undefined;
      case "unary":
        return this.unary(expr);
      case "tuple":
      case "array":
        return expr.items.map((item) => this.follow(item));
      case "repeat": {
        const value = this.follow(expr.value);
        return Array.from({ length: Number(expr.count.text) }, () => value);
      }
      case "field": {
        const value = this.follow(expr.value);
        return Array.isArray(value) ? value[expr.index] : undefined;
      }
      case "struct": {
        const values: Value[] = [];
        for (const { index, value } of expr.fields) values[index] = this.follow(value);
        return values;
      }
      case "member": {
        const value = this.follow(expr.value);
        return Array.isArray(value) ? value[expr.index] : undefined;
      }
      case "let":
        this.follow(expr.value);
        for (const variable of boundIn(expr.pattern)) this.set(variable, undefined);
        return undefined;
      case "index":
        return this.index(expr);
      case "set":
        this.setPart(expr);
        return undefined;
      case "cast": {
        const value = this.follow(expr.value);
        const type = numberType(expr.to.type);
        // A number too big for its type stays so: rustc's lint on it is enough.
        if (value === TOO_BIG) return TOO_BIG;
        return typeof value === "number" && type ? cast(value, type, expr.span) : undefined;
      }
      case "binary":
        return this.binary(expr);
      case "assign":
        return this.assign(expr);
      case "block":
        return this.block(expr);
      case "if":
        return this.if(expr);
      case "match":
        return this.match(expr);
      case "while": {
        // The test is followed once, with the values from before the loop: a later go
        // knows less, so it would find nothing new. Following it again would double
        // the work at each while inside a test.
        const test = this.branch(() => this.follow(expr.condition));
        this.perhaps(() => this.loop(expr, expr.body, false, () => this.keep(test)));
        // It runs at least once, and "while false" changes nothing else.
        if (this.keep(test) !== false) this.forget([...assigned(expr)]);
        return undefined;
      }
      case "loop": {
        const { changing, exits } = this.loop(expr, expr.body, true);
        for (const variable of exits.length > 0 ? changing : []) {
          const [first, ...rest] = exits.map((exit) => exit.get(variable));
          this.set(variable, rest.every((value) => same(value, first)) ? first : undefined);
        }
        return undefined;
      }
      case "for": {
        this.follow(expr.start);
        if (expr.end) this.follow(expr.end);
        this.perhaps(() =>
          this.loop(expr, expr.body, false, () => this.set(expr.variable, undefined)),
        );
        this.forget([...assigned(expr)]);
        return undefined;
      }
      case "return":
        forEachChild(expr, (child) => this.follow(child));
        // Nothing after this in the same expression can be reached.
        this.certain = false;
        return undefined;
      case "continue":
        this.certain = false;
        return undefined;
      case "break": {
        this.certain = false;
        const loop = this.loops.at(-1);
        if (loop?.isLoop) {
          const exit = loop.changing.map(
            (variable) => [variable, this.values.get(variable)] as const,
          );
          loop.exits.push(new Map(exit));
        }
        return undefined;
      }
      default:
        forEachChild(expr, (child) => this.follow(child));
        return undefined;
    }
  }

  // Looks at one pass through a loop, which stands for all of them.
  private loop(expr: Expr, body: BlockExpr, isLoop: boolean, before: () => void = () => {}): Loop {
    const loop: Loop = { isLoop, changing: [...assigned(expr)], exits: [] };
    this.branch(() => {
      // A later pass may start with other values than the first.
      if (goesRound(body)) this.forget(loop.changing);
      before();
      this.loops.push(loop);
      this.follow(body);
      this.loops.pop();
      return undefined;
    });
    return loop;
  }

  private block({ statements, tail }: BlockExpr): Value {
    const before = this.certain;
    for (const statement of statements) {
      if (statement.kind === "expr") {
        this.follow(statement.expr);
        if (mayJump(statement.expr)) this.certain = false;
      } else if (statement.value) {
        const value = this.follow(statement.value);
        this.set(statement.variable, value);
        statement.pattern?.variables.forEach((part, index) => {
          this.set(part, Array.isArray(value) ? value[index] : undefined);
        });
        if (mayJump(statement.value)) this.certain = false;
      }
    }
    const value = tail ? this.follow(tail) : undefined;
    this.certain = before;
    return value;
  }

  private if({ condition, then, otherwise }: IfExpr): Value {
    const test = this.follow(condition);
    const yes = this.perhaps(() => this.branch(() => this.follow(then)));
    const no = this.perhaps(() =>
      this.branch(() => (otherwise ? this.follow(otherwise) : undefined)),
    );
    // When only one part leads on, what follows comes from it. rustc does not always
    // know which part runs, so this holds even when we do.
    const thenJumps = jumpsAway(then);
    if (thenJumps !== (otherwise !== null && jumpsAway(otherwise))) {
      return this.keep(thenJumps ? no : yes);
    }
    if (test === true) return this.keep(yes);
    if (test === false) return this.keep(no);
    this.merge(yes.changed, no.changed);
    return same(yes.value, no.value) ? yes.value : undefined;
  }

  // As for an if: each arm may run. When the value looked at is known, so is the arm.
  private match({ scrutinee, arms }: MatchExpr): Value {
    const test = this.follow(scrutinee);
    const known = typeof test === "number" || typeof test === "boolean";
    const branches = arms.map(({ patterns, body }) => ({
      jumps: jumpsAway(body),
      takes: known && patterns.some((found) => patternMatches(found, test)),
      branch: this.branch(() => {
        for (const variable of patterns.flatMap(boundIn)) this.set(variable, test);
        return this.follow(body);
      }),
    }));
    const on = branches.filter(({ jumps }) => !jumps);
    if (on.length === 1 && on[0]) return this.keep(on[0].branch);
    const taken = known ? branches.find(({ takes }) => takes) : undefined;
    if (taken) return this.keep(taken.branch);
    const all = on.length > 0 ? on : branches;
    const variables = new Set(all.flatMap(({ branch }) => [...branch.changed.keys()]));
    for (const variable of variables) {
      const now = this.values.get(variable);
      const [first, ...rest] = all.map(({ branch }) =>
        branch.changed.has(variable) ? branch.changed.get(variable) : now,
      );
      this.set(variable, rest.every((value) => value === first) ? first : undefined);
    }
    const [first, ...rest] = all.map(({ branch }) => branch.value);
    return rest.every((value) => value === first) ? first : undefined;
  }

  private unary({ operator, operand, type, span }: UnaryExpr): Value {
    const number = numberType(type);
    // A minus before a number is part of the number, so -2147483648 fits an i32.
    if (operator === "-" && operand.kind === "number") {
      const value = -BigInt(digits(operand.text));
      return value < -2147483648n ? TOO_BIG : Number(value) + 0;
    }
    const value = this.follow(operand);
    if (value === TOO_BIG) outOfRange(number ?? "i32", span);
    if (typeof value === "boolean") return !value;
    if (typeof value !== "number" || !number) return undefined;
    return operator === "-" ? negate(value, number, span) : invert(value, number, span);
  }

  private binary(expr: BinaryExpr): Value {
    const { operator, left, right, span } = expr;
    if (operator === "&&" || operator === "||") return this.either(expr);
    const first = this.follow(left);
    const second = this.follow(right);
    if (!isSum(operator)) return this.compared(operator, first, second);
    const type = numberType(expr.type);
    if (
      this.certain &&
      type &&
      written(left) &&
      written(right) &&
      typeof first === "number" &&
      typeof second === "number" &&
      overflows(operator, first, second, type)
    ) {
      this.lints.push(overflowLint(span));
      return undefined;
    }
    return this.sum(operator, first, second, expr.type?.kind, span);
  }

  // An index past the end is rustc's unconditional_panic lint, where we are sure that
  // rustc looks: a written number, that every run of the body reaches.
  private index(expr: IndexExpr): Value {
    const array = this.follow(expr.value);
    const at = this.follow(expr.index);
    if (typeof at !== "number") return undefined;
    if (this.outOfBounds(expr, at)) return undefined;
    return Array.isArray(array) ? array[at] : undefined;
  }

  // A part of a variable is given a new value, or what a reference refers to is. rustc
  // follows an item of an array, but not a += on one.
  private setPart({ target, operator, value, span }: SetExpr): void {
    const given = this.follow(value);
    // rustc refuses this wherever it stands, so also where nothing runs it.
    if ((operator === "/=" || operator === "%=") && given === 0) {
      throw new Unsupported(span, "dividing by zero", "Rust cannot divide a number by zero.");
    }
    const variable = rootVariable(target);
    if (target.kind !== "index") forEachChild(target, (child) => this.follow(child));
    else {
      this.follow(target.value);
      const at = this.follow(target.index);
      this.outOfBounds(target, at);
      const array =
        variable && target.value.kind === "name" ? this.values.get(variable) : undefined;
      if (variable && Array.isArray(array) && typeof at === "number" && operator === "=") {
        this.set(
          variable,
          array.map((item, index) => (index === at ? given : item)),
        );
        return;
      }
    }
    if (variable) this.set(variable, undefined);
  }

  // Whether a known index is past the end, which gives the lint or is refused.
  private outOfBounds(expr: IndexExpr, at: Value): boolean {
    const length = lengthOf(expr.value);
    if (typeof at !== "number" || length === undefined || at < length) return false;
    if (!this.certain || expr.index.kind !== "number") {
      throw new Unsupported(expr.span, "an index past the end of the array");
    }
    this.lints.push(indexLint(expr, at, length));
    return true;
  }

  private compared(operator: BinaryExpr["operator"], first: Value, second: Value): Value {
    const known = (value: Value) => typeof value === "number" || typeof value === "boolean";
    return known(first) && known(second)
      ? compare(operator, first as number, second as number)
      : undefined;
  }

  private sum(
    operator: Sum,
    first: Value,
    second: Value,
    kind: string | undefined,
    span: Span,
  ): Value {
    const type = kind && isNumberKind(kind) ? kind : null;
    if (first === TOO_BIG || second === TOO_BIG) outOfRange(type ?? "i32", span);
    // Zero as a divisor is enough on its own.
    const byZero = (operator === "/" || operator === "%") && second === 0;
    if (byZero) return sum(operator, 0, 0, type ?? "i32", span);
    if (typeof first !== "number" || typeof second !== "number" || !type) return undefined;
    return sum(operator, first, second, type, span);
  }

  // && and ||, which may not look at their right side.
  private either({ operator, left, right }: BinaryExpr): Value {
    const decides = operator === "||";
    const first = this.follow(left);
    const second = this.perhaps(() => this.branch(() => this.follow(right)));
    // Only the left side can lead on, past a right side that jumps away.
    if (jumpsAway(right) || first === decides) return decides;
    if (first === !decides) return this.keep(second);
    this.merge(second.changed, new Map());
    return second.value === decides ? decides : undefined;
  }

  private assign({ operator, target, value, span }: AssignExpr): Value {
    const given = this.follow(value);
    const { variable } = target;
    if (!variable) return undefined;
    if (operator === "=") this.set(variable, given);
    else {
      const sign = operator.slice(0, 1) as Sum;
      const now = this.values.get(variable);
      this.set(variable, this.sum(sign, now, given, variable.type?.kind, span));
    }
    return undefined;
  }
}

// Gives the arithmetic_overflow lints, in rustc's order: the main program, then each
// function. Any other overflow or division by zero is refused as unsupported.
// failed: the bodies with an error in their types, which rustc takes no further.
export function checkConstants({ body, functions }: Program, failed: Set<BlockExpr>): Diagnostic[] {
  return [body, ...functions.map((item) => item.body)].flatMap((block) => {
    if (failed.has(block)) return [];
    const constants = new Constants(lentToChange(block));
    constants.follow(block);
    return constants.lints.sort((a, b) => a.span.start - b.span.start);
  });
}

// For the bodies that rustc goes on to lint. See "What rustc can reach" above.
export function checkReach(bodies: BlockExpr[]): void {
  for (const block of bodies) refuseOutOfReach(block, false);
}
