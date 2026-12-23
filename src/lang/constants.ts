// Follows the values that are fixed before the program runs, and refuses the program if
// one of them overflows or divides by zero. rustc has lints that do the same, in ways
// that we do not copy. So we look everywhere, also in code that never runs.
import {
  compare,
  invert,
  isSum,
  negate,
  numberType,
  outOfRange,
  sum,
  type Sum,
} from "./arithmetic";
import {
  forEachChild,
  type AssignExpr,
  type BinaryExpr,
  type BlockExpr,
  type Expr,
  type IfExpr,
  type Program,
  type UnaryExpr,
  type Variable,
} from "./ast";
import { digits, U32_MAX } from "./lexer";
import type { Span } from "./types";

// A number that does not fit its type. rustc cuts it short in a way we do not copy.
const TOO_BIG = Symbol("too big");

// undefined: not fixed.
type Value = number | boolean | typeof TOO_BIG | undefined;
type Values = Map<Variable, Value>;

type Branch = { value: Value; changed: Values };

// The variables that the expression gives a new value.
function assigned(expr: Expr, found = new Set<Variable>()): Set<Variable> {
  if (expr.kind === "assign" && expr.target.variable) found.add(expr.target.variable);
  forEachChild(expr, (child) => assigned(child, found));
  return found;
}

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
      return !meets(expr.body, "break");
    case "while":
      return jumpsAway(expr.condition);
    case "for":
      return jumpsAway(expr.start) || (expr.end !== null && jumpsAway(expr.end));
    case "if": {
      const { condition, then, otherwise } = expr;
      if (jumpsAway(condition)) return true;
      return otherwise !== null && jumpsAway(then) && jumpsAway(otherwise);
    }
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

// Whether this has a break or continue that can be reached, and that belongs to the
// loop around it.
function meets(expr: Expr, jump: "break" | "continue"): boolean {
  if (expr.kind === jump) return true;
  if (expr.kind === "loop" || expr.kind === "while" || expr.kind === "for") return false;
  if (expr.kind === "if") {
    const { condition, then, otherwise } = expr;
    if (meets(condition, jump)) return true;
    if (jumpsAway(condition)) return false;
    return meets(then, jump) || (otherwise !== null && meets(otherwise, jump));
  }
  let found = false;
  let gone = false;
  forEachChild(expr, (child) => {
    if (gone) return;
    found ||= meets(child, jump);
    gone = jumpsAway(child);
  });
  return found;
}

// Whether the body can lead back to its start.
const goesRound = (body: BlockExpr) => !jumpsAway(body) || meets(body, "continue");

type Loop = { isLoop: boolean; changing: Variable[]; exits: Values[] };

class Constants {
  private values: Values = new Map();
  private journal: [Variable, Value][] = [];
  private loops: Loop[] = [];

  private set(variable: Variable, value: Value): void {
    this.journal.push([variable, this.values.get(variable)]);
    this.values.set(variable, value);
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
      this.set(variable, one === other ? one : undefined);
    }
  }

  private forget(variables: Variable[]): void {
    for (const variable of variables) this.set(variable, undefined);
  }

  follow(expr: Expr): Value {
    switch (expr.kind) {
      case "number": {
        const value = BigInt(digits(expr.text));
        const max = expr.type?.kind === "u32" ? U32_MAX : 2147483647n;
        return value > max ? TOO_BIG : Number(value);
      }
      case "bool":
        return expr.value;
      case "name":
        return expr.variable ? this.values.get(expr.variable) : undefined;
      case "unary":
        return this.unary(expr);
      case "binary":
        return this.binary(expr);
      case "assign":
        return this.assign(expr);
      case "block":
        return this.block(expr);
      case "if":
        return this.if(expr);
      case "while": {
        // The test is followed once, with the values from before the loop: a later go
        // knows less, so it would find nothing new. Following it again would double
        // the work at each while inside a test.
        const test = this.branch(() => this.follow(expr.condition));
        this.loop(expr, expr.body, false, () => this.keep(test));
        // It runs at least once, and "while false" changes nothing else.
        if (this.keep(test) !== false) this.forget([...assigned(expr)]);
        return undefined;
      }
      case "loop": {
        const { changing, exits } = this.loop(expr, expr.body, true);
        for (const variable of exits.length > 0 ? changing : []) {
          const [first, ...rest] = exits.map((exit) => exit.get(variable));
          this.set(variable, rest.every((value) => value === first) ? first : undefined);
        }
        return undefined;
      }
      case "for": {
        this.follow(expr.start);
        if (expr.end) this.follow(expr.end);
        this.loop(expr, expr.body, false, () => this.set(expr.variable, undefined));
        this.forget([...assigned(expr)]);
        return undefined;
      }
      case "break": {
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
    const { loops } = this;
    for (const statement of statements) {
      if (statement.kind === "expr") this.follow(statement.expr);
      else if (statement.value) this.set(statement.variable, this.follow(statement.value));
      // What comes after a jump is still looked at, but a break there leaves no loop.
      const expr = statement.kind === "expr" ? statement.expr : statement.value;
      if (expr && jumpsAway(expr)) this.loops = [];
    }
    const value = tail ? this.follow(tail) : undefined;
    this.loops = loops;
    return value;
  }

  private if({ condition, then, otherwise }: IfExpr): Value {
    const test = this.follow(condition);
    const yes = this.branch(() => this.follow(then));
    const no = this.branch(() => (otherwise ? this.follow(otherwise) : undefined));
    // When only one part leads on, what follows comes from it. rustc does not always
    // know which part runs, so this holds even when we do.
    const thenJumps = jumpsAway(then);
    if (thenJumps !== (otherwise !== null && jumpsAway(otherwise))) {
      return this.keep(thenJumps ? no : yes);
    }
    if (test === true) return this.keep(yes);
    if (test === false) return this.keep(no);
    this.merge(yes.changed, no.changed);
    return yes.value === no.value ? yes.value : undefined;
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
    if (value === undefined || !number) return undefined;
    return operator === "-" ? negate(value, number, span) : invert(value, number);
  }

  private binary(expr: BinaryExpr): Value {
    const { operator, left, right, span } = expr;
    if (operator === "&&" || operator === "||") return this.either(expr);
    const first = this.follow(left);
    const second = this.follow(right);
    if (isSum(operator)) return this.sum(operator, first, second, expr.type?.kind, span);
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
    const type = kind === "u32" || kind === "i32" ? kind : null;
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
    const second = this.branch(() => this.follow(right));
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

export function checkConstants({ body, functions }: Program): void {
  for (const block of [body, ...functions.map((item) => item.body)]) new Constants().follow(block);
}
