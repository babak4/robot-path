// Runs a program that has passed every check, and records what it does.
//
// Each method is a generator: to have something worked out, it yields the generator
// that does it, and run() keeps them on a list of its own. So even very deep recursion
// in the player's program cannot use up the JavaScript stack.
import {
  cast,
  compare,
  invert,
  parseNumber,
  isSum,
  negate,
  numberType,
  sum,
  type Sum,
} from "./arithmetic";
import {
  isBlockLike,
  type AssignExpr,
  type BinaryExpr,
  type BlockExpr,
  type CallExpr,
  type Expr,
  type ForExpr,
  type IfExpr,
  type MethodExpr,
  type Program,
  type UnaryExpr,
  type Variable,
} from "./ast";
import { borrowKind, Holdings } from "./holdings";
import { digits } from "./lexer";
import { patternMatches } from "./match";
import {
  TICK_LIMIT,
  type Host,
  type Item,
  type RustType,
  type Span,
  type TraceEvent,
  type Value as TraceValue,
} from "./types";
import { defaultValue, trimRust, utf8Length } from "./values";

// null is (). A borrowed value is the value itself: nothing can tell them apart yet.
type Value = TraceValue | null;
type Work = Generator<Work, Value, Value>;

// Thrown to leave the program, a loop or a function from wherever we are.
const TICKS_USED_UP = Symbol("tick limit");
const PANIC = Symbol("panic");
const BREAK = Symbol("break");
const CONTINUE = Symbol("continue");
class Return {
  constructor(readonly value: Value) {}
}

type Tick = { number: number; span: Span; recorded: boolean };

class Interpreter {
  readonly events: TraceEvent[] = [];
  private ticks = 0;
  // The tick of the instruction being worked on.
  private tick: Tick | null = null;
  private variables = new Map<Variable, Value>();
  private items = 0;
  private readonly holdings = new Holdings(this.events);

  constructor(private readonly host: Host | undefined) {}

  // Records what happened, and gives back what the command gives: the host's answer, or
  // else the default for its type.
  private record(
    command: string | null,
    args: TraceValue[],
    span: Span,
    type: RustType = { kind: "unit" },
  ): TraceValue | null {
    const { tick } = this;
    // The type checker lets no call happen outside an instruction, so this is our bug.
    if (!tick) throw new Error("Something happened outside any tick.");
    tick.recorded = true;
    if (command === "drop") this.holdings.drop(args[0] ?? null, tick.number);
    const event = { tick: tick.number, command, args, span, holdings: [] };
    const answer = this.host?.(event) ?? null;
    const result = type.kind === "unit" ? null : (answer ?? this.made(type));
    this.events.push({ ...event, result });
    return result;
  }

  // The default a command gives back: 0, false, "", a new thing of its own, or a list.
  private made(type: RustType): TraceValue | null {
    return defaultValue(type, (name): Item => {
      this.items += 1;
      return { type: name, id: this.items };
    });
  }

  // Every tick gives at least one event, so that each line that runs can be shown.
  private recordIfSilent(): void {
    if (this.tick && !this.tick.recorded) this.record(null, [], this.tick.span);
  }

  // Starts a tick. end() needs the tick of the instruction around it, which this gives.
  private begin(span: Span): Tick | null {
    // The instruction around this one has started, so it is shown first.
    this.recordIfSilent();
    if (this.ticks === TICK_LIMIT) throw TICKS_USED_UP;
    const around = this.tick;
    this.ticks += 1;
    this.tick = { number: this.ticks, span, recorded: false };
    return around;
  }

  private end(around: Tick | null): void {
    this.recordIfSilent();
    this.tick = around;
  }

  // Does work as one tick.
  private *ticked(span: Span, work: Work): Work {
    const around = this.begin(span);
    try {
      return yield work;
    } finally {
      this.end(around);
    }
  }

  private read(variable: Variable | null): Value {
    const value = variable ? this.variables.get(variable) : undefined;
    // The checks refuse a name with no value, so this is our bug.
    if (value === undefined) throw new Error("A variable was read before it had a value.");
    if (variable) this.holdings.use(variable, this.tick?.number ?? null);
    return value;
  }

  // Gives a variable its value. during: the instruction is still being worked on.
  private set(variable: Variable, value: Value, during = false): void {
    this.variables.set(variable, value);
    this.holdings.set(variable, value, during ? (this.tick?.number ?? null) : null);
  }

  // An instruction or a last value. An if, a loop or a block is not a tick itself.
  private instruction(expr: Expr, span = expr.span): Work {
    return isBlockLike(expr) ? this.value(expr) : this.ticked(span, this.value(expr));
  }

  private *block({ statements, tail }: BlockExpr): Work {
    for (const statement of statements) {
      if (statement.kind === "expr") {
        yield this.instruction(statement.expr);
        continue;
      }
      const { value, variable, span, pattern } = statement;
      if (value) this.set(variable, yield this.ticked(span, this.value(value)));
      else this.end(this.begin(span));
      if (pattern) {
        const parts = listOf(this.read(variable));
        pattern.variables.forEach((part, index) => this.set(part, parts[index] ?? null));
      }
    }
    return tail ? yield this.instruction(tail) : null;
  }

  private *value(expr: Expr): Work {
    switch (expr.kind) {
      case "number":
        return Number(digits(expr.text));
      case "bool":
      case "string":
        return expr.value;
      case "path":
        return expr.name === "new" ? "" : String(yield this.value(expr.args[0] ?? expr));
      case "method":
        return yield this.method(expr);
      case "unit":
        return null;
      case "name":
        return this.read(expr.variable);
      case "borrow":
        return this.read(expr.target.variable);
      case "call":
        return yield this.call(expr);
      case "unary":
        return yield this.unary(expr);
      case "tuple":
      case "array": {
        const list: TraceValue[] = [];
        for (const item of expr.items) list.push((yield this.value(item)) ?? { list: [] });
        return { list };
      }
      case "repeat": {
        const value = (yield this.value(expr.value)) ?? { list: [] };
        return { list: Array.from({ length: Number(expr.count.text) }, () => value) };
      }
      case "field":
        return listOf(yield this.value(expr.value))[expr.index] ?? null;
      case "setIndex": {
        const given = (yield this.value(expr.value)) ?? { list: [] };
        const { variable } = expr.target.value;
        const at = Number(yield this.value(expr.target.index));
        const list = listOf(this.read(variable));
        if (at >= list.length) throw PANIC;
        if (variable)
          this.set(variable, { list: list.map((item, i) => (i === at ? given : item)) }, true);
        return null;
      }
      case "index": {
        const list = listOf(this.read(expr.value.variable));
        const at = Number(yield this.value(expr.index));
        // Rust stops the program at an index past the end.
        if (at >= list.length) throw PANIC;
        return list[at] ?? null;
      }
      case "cast": {
        const value = Number(yield this.value(expr.value));
        return cast(value, numberType(expr.to.type) ?? "i32", expr.span);
      }
      case "binary":
        return yield this.binary(expr);
      case "assign":
        return yield this.assign(expr);
      case "block":
        return yield this.block(expr);
      case "if":
        return yield this.if(expr);
      case "while":
        for (;;) {
          const test = yield this.ticked(expr.condition.span, this.value(expr.condition));
          if (!test || !(yield this.pass(expr.body))) return null;
        }
      case "loop":
        for (;;) {
          // Each new pass is a tick, with nothing to work out.
          this.end(this.begin(expr.keyword));
          if (!(yield this.pass(expr.body))) return null;
        }
      case "for":
        return yield this.for(expr);
      case "match": {
        const value = yield this.ticked(expr.scrutinee.span, this.value(expr.scrutinee));
        const arm = expr.arms.find(({ patterns }) =>
          patterns.some((found) => patternMatches(found, value as number | boolean)),
        );
        // The checks refuse a match that leaves out a value.
        if (!arm) throw new Error("No arm of a match took the value.");
        const [first] = arm.patterns;
        if (first?.kind === "bind") this.set(first.variable, value);
        return yield this.instruction(arm.body);
      }
      case "break":
        throw BREAK;
      case "continue":
        throw CONTINUE;
      case "return":
        throw new Return(expr.value ? yield this.value(expr.value) : null);
    }
  }

  // One pass through the body of a loop. false means that it met a break.
  private *pass(body: BlockExpr): Work {
    try {
      yield this.block(body);
    } catch (signal) {
      if (signal === BREAK) return false;
      if (signal !== CONTINUE) throw signal;
    }
    return true;
  }

  private *if({ condition, then, otherwise }: IfExpr): Work {
    const test = yield this.ticked(condition.span, this.value(condition));
    const branch = test ? then : otherwise;
    return branch ? yield this.value(branch) : null;
  }

  private *for({ variable, start, end, inclusive, body, header }: ForExpr): Work {
    // With no range, the checks let only an array through.
    let items: TraceValue[] | null = null;
    let next = 0;
    let last = 0;
    for (let first = true; ; first = false) {
      // Each check is a tick. The first one also works out both ends of the range.
      const around = this.begin(header);
      try {
        if (first && end) {
          next = Number(yield this.value(start));
          last = Number(yield this.value(end));
          if (!inclusive) last -= 1;
        } else if (first) {
          items = listOf(yield this.value(start));
          last = items.length - 1;
        }
      } finally {
        this.end(around);
      }
      if (next > last) return null;
      this.set(variable, items ? (items[next] ?? null) : next);
      next += 1;
      if (!(yield this.pass(body))) return null;
    }
  }

  private *call({ name, args, target, span }: CallExpr): Work {
    const values: Value[] = [];
    for (const arg of args) values.push(yield this.value(arg));
    if (target?.kind === "command") {
      const { command } = target;
      // A value named by its own variable shows that variable, and not the command too.
      command.params.forEach(({ type, givenTo }, index) => {
        if (borrowKind(type) !== null && args[index]?.kind === "name") return;
        this.holdings.pass(values[index] ?? null, type, givenTo ?? name, this.tick?.number ?? 0);
      });
      // No command takes (), so every value is one a trace can hold.
      return this.record(name, values as TraceValue[], span, command.result);
    }
    // The checks refuse a call of anything else.
    if (target?.kind !== "function") throw new Error(`There is no function called ${name}.`);
    const caller = this.variables;
    const outside = this.holdings.enter(name);
    this.variables = new Map();
    target.item.params.forEach(({ variable }, index) =>
      this.set(variable, values[index] ?? null, true),
    );
    try {
      return yield this.block(target.item.body);
    } catch (signal) {
      if (signal instanceof Return) return signal.value;
      throw signal;
    } finally {
      this.variables = caller;
      this.holdings.leave(outside);
    }
  }

  private *method({ receiver, name, args, parsed, span }: MethodExpr): Work {
    const given = yield this.value(receiver);
    if (name === "unwrap") {
      // Rust stops the program when there is no number to unwrap.
      if (typeof given !== "object" || given === null || !("option" in given)) {
        throw new Error("unwrap on something that is not a Result.");
      }
      if (given.option === null) throw PANIC;
      return given.option;
    }
    if (name === "len" && typeof given === "object" && given !== null && "list" in given) {
      return given.list.length;
    }
    const text = String(given);
    if (name === "parse")
      return { option: parseNumber(text, numberType(parsed ?? null) ?? "i32", span) };
    const values: Value[] = [];
    for (const arg of args) values.push(yield this.value(arg));
    switch (name) {
      case "len":
        return utf8Length(text);
      case "trim":
        return trimRust(text);
      case "push_str": {
        // The type checker lets push_str change only a variable.
        if (receiver.kind !== "name" || !receiver.variable) throw new Error("push_str on a value.");
        this.variables.set(receiver.variable, text + String(values[0]));
        return null;
      }
      default:
        return text; // to_string and clone
    }
  }

  private *unary({ operator, operand, type, span }: UnaryExpr): Work {
    // -2147483648 fits an i32, though 2147483648 does not.
    if (operator === "-" && operand.kind === "number") return -Number(digits(operand.text)) + 0;
    const value = yield this.value(operand);
    if (typeof value === "boolean") return !value;
    const number = numberType(type) ?? "i32";
    return operator === "-"
      ? negate(Number(value), number, span)
      : invert(Number(value), number, span);
  }

  private *binary({ operator, left, right, type, span }: BinaryExpr): Work {
    const first = yield this.value(left);
    if (operator === "&&") return first ? yield this.value(right) : false;
    if (operator === "||") return first ? true : yield this.value(right);
    const second = yield this.value(right);
    if (typeof first === "string") {
      if (operator === "+") return first + String(second);
      return operator === "==" ? first === second : first !== second;
    }
    if (!isSum(operator)) return compare(operator, first as number, second as number);
    return sum(operator, Number(first), Number(second), numberType(type) ?? "i32", span);
  }

  private *assign({ operator, target, value, span }: AssignExpr): Work {
    const given = yield this.value(value);
    const { variable } = target;
    if (!variable) throw new Error(`There is no variable called ${target.name}.`);
    if (operator === "=") {
      this.set(variable, given, true);
      return null;
    }
    const sign = operator.slice(0, 1) as Sum;
    const type = numberType(variable.type) ?? "i32";
    const now = Number(this.read(variable));
    this.variables.set(variable, sum(sign, now, Number(given), type, span));
    return null;
  }

  // Once the program has ended, for whatever reason.
  finish(): TraceEvent[] {
    this.holdings.finish();
    return this.events;
  }

  *program({ body }: Program): Work {
    return yield this.block(body);
  }
}

// The parts of a tuple or an array.
function listOf(value: Value): TraceValue[] {
  if (typeof value === "object" && value !== null && "list" in value) return value.list;
  throw new Error("A tuple or an array was expected.");
}

// Works through the generators. What one of them throws is thrown into the one that
// asked for it.
function drive(first: Work): void {
  const stack: Work[] = [first];
  let answer: Value = null;
  let thrown: { signal: unknown } | null = null;
  for (let work = stack.at(-1); work; work = stack.at(-1)) {
    try {
      const step: IteratorResult<Work, Value> = thrown
        ? work.throw(thrown.signal)
        : work.next(answer);
      thrown = null;
      if (step.done) {
        stack.pop();
        answer = step.value;
      } else {
        stack.push(step.value);
        answer = null;
      }
    } catch (signal) {
      stack.pop();
      thrown = { signal };
    }
  }
  if (thrown) throw thrown.signal;
}

export function interpret(
  program: Program,
  host?: Host,
): {
  events: TraceEvent[];
  stopped: "finished" | "tickLimit" | "panic";
} {
  const interpreter = new Interpreter(host);
  try {
    drive(interpreter.program(program));
  } catch (signal) {
    if (signal === TICKS_USED_UP) return { events: interpreter.finish(), stopped: "tickLimit" };
    if (signal === PANIC) return { events: interpreter.finish(), stopped: "panic" };
    // A return in the main program ends it.
    if (!(signal instanceof Return)) throw signal;
  }
  return { events: interpreter.finish(), stopped: "finished" };
}
