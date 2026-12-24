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
  rootVariable,
  type BlockExpr,
  type CallExpr,
  type Expr,
  type ForExpr,
  type FunctionItem,
  type IfExpr,
  type MatchExpr,
  type LetExpr,
  type MethodExpr,
  type Pattern,
  type Program,
  type UnaryExpr,
  type Variable,
} from "./ast";
import { borrowKind, Holdings } from "./holdings";
import { digits, Unsupported } from "./lexer";
import { boundIn, patternMatches } from "./match";
import {
  TICK_LIMIT,
  type Host,
  type Item,
  type RustType,
  type Span,
  type TraceEvent,
  type Value as TraceValue,
  type Stopped,
} from "./types";
import { defaultValue, holdsRef, isCopy, trimRust, utf8Length } from "./values";

// The way from a variable to a part of it: an item of a list, some items in a row, or what
// is in the Some of an Option. A struct is a list of its fields, in the order of the struct.
type Step = number | { from: number; to: number } | "some";

// What a reference refers to: a variable of a function that is running, or a part of one.
class Ref {
  constructor(
    readonly variables: Map<Variable, Value>,
    readonly variable: Variable,
    readonly path: Step[] = [],
  ) {}

  part(step: Step): Ref {
    return new Ref(this.variables, this.variable, [...this.path, step]);
  }

  get(): Value {
    const whole = this.variables.get(this.variable);
    // The checks refuse a name with no value, so this is our bug.
    if (whole === undefined) throw new Error("A variable was read before it had a value.");
    return this.path.reduce(partOf, whole);
  }

  // The whole variable, with a new value in this part of it.
  with(value: Value): Value {
    const change = (now: Value, [step, ...rest]: Step[]): Value => {
      if (step === undefined) return value;
      if (step === "some") return { option: change(partOf(now, step), rest) };
      const list = listOf(now);
      if (typeof step === "number") {
        const item = change(partOf(now, step), rest);
        return { list: list.map((old, index) => (index === step ? item : old)) };
      }
      const inside = listOf(change(partOf(now, step), rest));
      return { list: [...list.slice(0, step.from), ...inside, ...list.slice(step.to)] };
    };
    return change(this.variables.get(this.variable) ?? null, this.path);
  }
}

// null is (). What a trace holds has no references: each stands for what it refers to.
type Value =
  | Exclude<TraceValue, { list: unknown } | { option: unknown }>
  | { list: Value[] }
  | { option: Value }
  | Ref
  | null;
type Work = Generator<Work, Value, Value>;

// Thrown to leave the program, a loop or a function from wherever we are.
const TICKS_USED_UP = Symbol("tick limit");
const PANIC = Symbol("panic");
const FINISHED = Symbol("the end of the program");
// After one of these nothing more happens, so nothing is dropped either.
const ENDS: unknown[] = [PANIC, TICKS_USED_UP, FINISHED];
const BREAK = Symbol("break");
const CONTINUE = Symbol("continue");
class Return {
  constructor(readonly value: Value) {}
}

// Text that doubles each time round a loop would soon fill the memory. No player needs this
// much.
const LONGEST_TEXT = 1_000_000;

function joined(first: string, second: string, span: Span): string {
  if (first.length + second.length > LONGEST_TEXT) {
    throw new Unsupported(span, "text of more than 1,000,000 letters");
  }
  return first + second;
}

type Tick = { number: number; span: Span; recorded: boolean };

class Interpreter {
  readonly events: TraceEvent[] = [];
  why = ""; // what stopped the program, if it panicked
  private ticks = 0;
  // The tick of the instruction being worked on.
  private tick: Tick | null = null;
  private variables = new Map<Variable, Value>();
  private items = 0;
  private calls = 0; // how many functions of the player's are running
  // The values that the instruction made and that no variable holds.
  private temporaries: Ref[] = [];
  // The variables of the block of the let that is being worked on.
  private made: Variable[] = [];
  private readonly holdings = new Holdings(this.events);

  constructor(private readonly host: Host | undefined) {}

  // Records what happened, and gives back what the command gives: the host's answer, or
  // else the default for its type.
  private record(
    command: string | null,
    args: TraceValue[],
    span: Span,
    type: RustType = { kind: "unit" },
    atEnd = false,
  ): TraceValue | null {
    const { tick } = this;
    // The type checker lets no call happen outside an instruction, so this is our bug.
    if (!tick) throw new Error("Something happened outside any tick.");
    tick.recorded = true;
    if (command === "drop") this.holdings.drop(args[0] ?? null, tick.number);
    const event = {
      tick: tick.number,
      command,
      args,
      span,
      holdings: [],
      ...(atEnd ? { atEnd } : {}),
    };
    const answer = this.host?.(event) ?? null;
    // A clone made later must not get the id of an item that the host gave.
    for (const { id } of answer === null ? [] : itemsIn(answer)) {
      this.items = Math.max(this.items, id);
    }
    const result = type.kind === "unit" ? null : (answer ?? this.newValue(type));
    this.events.push({ ...event, result });
    return result;
  }

  // The default a command gives back: 0, false, "", a new thing of its own, or a list.
  private newValue(type: RustType): TraceValue | null {
    return defaultValue(type, (name): Item => {
      this.items += 1;
      return { type: name, id: this.items };
    });
  }

  // A value comes to its end. Each item in it gives an event.
  private drop(value: Value, span: Span, atEnd = false): void {
    if (value instanceof Ref) return;
    const around = this.tick;
    // The end of a block is no instruction, so it goes with the one before it.
    this.tick ??= { number: this.ticks, span, recorded: true };
    for (const item of itemsIn(value)) this.record("drop", [item], span, undefined, atEnd);
    this.tick = around;
  }

  // The variables that a block or a function made come to their end, the last made first.
  private forget(made: Variable[], span: Span): void {
    for (const variable of [...made].reverse()) {
      const value = this.variables.get(variable);
      // One that was moved away has no value here.
      if (value === undefined) continue;
      this.variables.delete(variable);
      this.drop(value, span, true);
    }
  }

  // Stops the program where Rust would.
  private panic(why: string): never {
    this.why = why;
    throw PANIC;
  }

  // Runs work, and then lets go of what forget says, however the work ended. Once the
  // program has come to its end, or stops half way, nothing more happens.
  private *ending(work: Work, forget: () => void): Work {
    let value: Value;
    try {
      value = yield work;
    } catch (signal) {
      if (!ENDS.includes(signal)) forget();
      throw signal;
    }
    forget();
    return value;
  }

  // Works something out, and then ends the values that were made only for that.
  private *alone(span: Span, work: Work): Work {
    const around = this.temporaries;
    this.temporaries = [];
    const made = this.temporaries;
    try {
      return yield this.ending(work, () => {
        for (const ref of [...made].reverse()) this.drop(ref.get(), span);
      });
    } finally {
      this.temporaries = around;
    }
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

  // Gives a variable its value, once the instruction that made it has ended.
  private set(variable: Variable, value: Value): void {
    this.variables.set(variable, value);
    this.holdings.set(variable, plain(value), null);
  }

  // Works out some values in order. If one of them leaves for somewhere else, the ones before
  // it come to their end.
  private *all(exprs: Expr[], values: Value[] = []): Work {
    for (const expr of exprs) {
      try {
        values.push(yield this.value(expr));
      } catch (signal) {
        if (!ENDS.includes(signal)) {
          for (const value of values.reverse()) this.drop(value, expr.span);
        }
        throw signal;
      }
    }
    return { list: values };
  }

  // Puts a new value in a place, which may be in a variable of another function. through: a
  // reference leads there.
  private put(place: Ref, value: Value, through: boolean): void {
    const { variables, variable } = place;
    // What an old reference refers to may be gone.
    const before = holdsRef(variable.type) ? null : plain(variables.get(variable) ?? null);
    const whole = place.with(value);
    variables.set(variable, whole);
    this.holdings.replace(variable, before, plain(whole), through, this.tick?.number ?? null);
  }

  // Gives a place a new value. The old one comes to its end.
  private change(place: Ref, value: Value, span: Span, through: boolean): void {
    const old = place.variables.has(place.variable) ? place.get() : null;
    this.drop(old, span);
    this.put(place, value, through);
  }

  // An instruction or a last value. An if, a loop or a block is not a tick itself.
  private instruction(expr: Expr, span = expr.span): Work {
    return isBlockLike(expr)
      ? this.value(expr)
      : this.alone(span, this.ticked(span, this.value(expr)));
  }

  // A line whose value is not kept. Rust made that value last, so it drops it first, before
  // whatever was made on the way to it.
  private *discarded(expr: Expr, span: Span): Work {
    this.drop(yield this.ticked(span, this.value(expr)), span);
    return null;
  }

  private block(block: BlockExpr): Work {
    const made: Variable[] = [];
    return this.ending(this.statements(block, made), () => this.forget(made, block.close));
  }

  private *statements({ statements, tail }: BlockExpr, made: Variable[]): Work {
    for (const statement of statements) {
      if (statement.kind === "expr") {
        const { expr } = statement;
        if (isBlockLike(expr)) this.drop(yield this.instruction(expr), expr.span);
        else yield this.alone(expr.span, this.discarded(expr, expr.span));
        continue;
      }
      const { value, variable, span, pattern } = statement;
      made.push(variable);
      if (value) {
        const around = this.made;
        this.made = made;
        // let _ = ... keeps nothing.
        if (variable.name === "_") yield this.alone(span, this.discarded(value, span));
        else this.set(variable, yield this.alone(span, this.ticked(span, this.value(value))));
        this.made = around;
      } else this.end(this.begin(span));
      if (pattern) {
        const parts = listOf(this.read(variable));
        made.push(...pattern.variables);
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
      case "none":
        return { option: null };
      case "some":
        return { option: (yield this.value(expr.args[0] ?? expr)) ?? { list: [] } };
      case "struct": {
        const values = listOf(yield this.all(expr.fields.map(({ value }) => value)));
        const list: Value[] = [];
        expr.fields.forEach(({ index }, at) => (list[index] = values[at] ?? null));
        return { list };
      }
      case "let":
        throw new Error("A let was used outside a test.");
      case "path":
        if (expr.owner === "Vec") return { list: [] };
        return expr.name === "new" ? "" : String(yield this.value(expr.args[0] ?? expr));
      case "method":
        return yield this.method(expr);
      case "unit":
        return null;
      case "name": {
        const { variable, reborrow } = expr;
        const value = this.read(variable);
        // A value that is not copied leaves the variable.
        if (variable && !reborrow && !isCopy(variable.type)) this.variables.delete(variable);
        return value;
      }
      case "borrow": {
        const place = refOf(yield this.place(expr.target));
        return expr.through ? place.get() : place;
      }
      case "deref":
      case "field":
      case "member":
      case "index":
      case "slice":
        return this.taken(refOf(yield this.place(expr)), expr.type);
      case "call":
        return yield this.call(expr);
      case "unary":
        return yield this.unary(expr);
      case "tuple":
      case "array": {
        const list: Value[] = [];
        for (const item of expr.items) list.push((yield this.value(item)) ?? { list: [] });
        return { list };
      }
      case "repeat": {
        const value = (yield this.value(expr.value)) ?? { list: [] };
        return { list: Array.from({ length: Number(expr.count.text) }, () => value) };
      }
      case "set": {
        const { operator, target, value: by } = expr;
        const given = yield this.value(by);
        const place = refOf(yield this.place(target));
        const value = this.changed(operator, place, given, target.type, expr.span);
        this.change(place, value, expr.span, rootVariable(target) !== place.variable);
        return null;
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
          const { condition } = expr;
          if (condition.kind === "let") {
            const fits = yield this.ifLet(condition, this.pass(expr.body), null);
            if (!fits) return null;
            continue;
          }
          const { span } = condition;
          const test = yield this.alone(span, this.ticked(span, this.value(condition)));
          if (!test || !(yield this.pass(expr.body))) return null;
        }
      case "loop":
        for (;;) {
          // Each new pass is a tick, with nothing to work out.
          this.end(this.begin(expr.keyword));
          if (!(yield this.pass(expr.body))) return null;
        }
      case "for":
        return yield this.alone(expr.span, this.for(expr));
      case "match":
        return yield this.alone(expr.span, this.match(expr));
      case "break":
        throw BREAK;
      case "continue":
        throw CONTINUE;
      case "return": {
        // What return is given is done first, in the main program as in a function.
        const value = expr.value ? yield this.value(expr.value) : null;
        if (this.calls === 0) throw FINISHED;
        throw new Return(value);
      }
    }
  }

  // The part of a variable that an expression names. A value that is in no variable is
  // kept until the instruction ends.
  private *place(expr: Expr): Work {
    switch (expr.kind) {
      case "name":
        if (expr.variable) this.holdings.use(expr.variable, this.tick?.number ?? null);
        return new Ref(this.variables, expr.variable ?? missing(expr.name));
      case "deref":
        return yield this.behind(expr.value);
      case "field":
      case "member":
        return refOf(yield this.behind(expr.value)).part(expr.index);
      case "index": {
        const list = refOf(yield this.behind(expr.value));
        const at = Number(plain(yield this.value(expr.index)));
        // Rust stops the program at an index past the end.
        const { length } = listOf(list.get());
        if (at >= length) this.panic(`there is no index ${at} in a list of ${length}`);
        return list.part(at);
      }
      case "slice": {
        const list = refOf(yield this.behind(expr.value));
        const { length } = listOf(list.get());
        const from = expr.start ? Number(plain(yield this.value(expr.start))) : 0;
        const last = expr.end ? Number(plain(yield this.value(expr.end))) : length;
        const to = expr.inclusive ? last + 1 : last;
        if (from > to) this.panic(`a slice cannot start at ${from} and end at ${to}`);
        if (to > length) this.panic(`a slice cannot end at ${to} in a list of ${length}`);
        return list.part({ from, to });
      }
      default: {
        const { span, type } = expr;
        const variable: Variable = { name: "", span, mutable: true, type };
        if (!expr.extended) {
          const ref = new Ref(new Map([[variable, yield this.value(expr)]]), variable);
          this.temporaries.push(ref);
          return ref;
        }
        // A let keeps this one for as long as its own variable.
        const { variables, made } = this;
        const kept = yield this.value(expr);
        variables.set(variable, kept);
        this.holdings.set(
          { ...variable, name: "a value with no name" },
          plain(kept),
          this.tick?.number ?? null,
        );
        made.push(variable);
        return new Ref(variables, variable);
      }
    }
  }

  // The same, or what it refers to if it is a reference.
  private *behind(expr: Expr): Work {
    const place = refOf(yield this.place(expr));
    const value = place.get();
    return value instanceof Ref ? value : place;
  }

  // The value in a place. One that is not copied leaves it.
  private taken(place: Ref, type: RustType | null): Value {
    const value = place.get();
    if (!isCopy(type)) place.variables.set(place.variable, place.with(null));
    return value;
  }

  // The value of something that is only looked at.
  private *look(expr: Expr): Work {
    return isPart(expr) ? refOf(yield this.place(expr)).get() : yield this.value(expr);
  }

  // Gives the names in a pattern their values. place is what the pattern is held against.
  private bind(found: Pattern, place: Ref, type: RustType | null): Variable[] {
    const made = boundIn(found);
    for (const variable of made) {
      if (found.kind !== "some") this.set(variable, this.taken(place, type));
      else {
        const whole = place.get();
        // Through a reference, a name in the pattern is one too.
        const inside = (whole instanceof Ref ? whole : place).part("some");
        this.set(variable, whole instanceof Ref ? inside : this.taken(inside, variable.type));
      }
    }
    return made;
  }

  // if let or while let. What was made to work out the value is gone before the else.
  // Gives whether the pattern fitted, and for an if the value of the part that ran.
  private *ifLet({ pattern, value, span }: LetExpr, then: Work, otherwise: Work | null): Work {
    const around = this.temporaries;
    this.temporaries = [];
    const made = this.temporaries;
    const forget = () => {
      for (const ref of made.splice(0).reverse()) this.drop(ref.get(), span);
    };
    try {
      const place = refOf(yield this.ticked(span, this.place(value)));
      if (patternMatches(pattern, plain(place.get()))) {
        const names = this.bind(pattern, place, value.type);
        const end = { start: span.end, end: span.end, line: span.line };
        const run = this.ending(then, () => this.forget(names, end));
        return yield this.ending(run, forget);
      }
      forget();
    } finally {
      this.temporaries = around;
    }
    return otherwise ? yield otherwise : null;
  }

  private *match({ scrutinee, arms }: MatchExpr): Work {
    const { type } = scrutinee;
    const option = type?.kind === "option" || (type?.kind === "ref" && type.to.kind === "option");
    if (option) {
      const place = refOf(yield this.ticked(scrutinee.span, this.place(scrutinee)));
      const looked = plain(place.get());
      const taken = arms.find(({ patterns }) =>
        patterns.some((one) => patternMatches(one, looked)),
      );
      const [found] = taken?.patterns ?? [];
      if (!taken || !found) throw new Error("No arm of a match took the value.");
      const names = this.bind(found, place, type);
      const { body } = taken;
      return yield this.ending(this.instruction(body), () => this.forget(names, body.span));
    }
    const given = yield this.ticked(scrutinee.span, this.value(scrutinee));
    const value = plain(given);
    const arm = arms.find(({ patterns }) => patterns.some((one) => patternMatches(one, value)));
    // The checks refuse a match that leaves out a value.
    if (!arm) throw new Error("No arm of a match took the value.");
    const [first] = arm.patterns;
    if (first?.kind === "bind") this.set(first.variable, given);
    return yield this.instruction(arm.body);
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
    const { span } = condition;
    if (condition.kind === "let") {
      return yield this.ifLet(condition, this.value(then), otherwise && this.value(otherwise));
    }
    const test = yield this.alone(span, this.ticked(span, this.value(condition)));
    const branch = test ? then : otherwise;
    return branch ? yield this.value(branch) : null;
  }

  private *for(expr: ForExpr): Work {
    // What the loop has taken and not yet given out, which it drops when it is left.
    const waiting: Value[] = [];
    return yield this.ending(this.passes(expr, waiting), () => {
      for (const item of waiting) this.drop(item, expr.body.close, true);
    });
  }

  private *passes(
    { variable, start, end, inclusive, body, header }: ForExpr,
    waiting: Value[],
  ): Work {
    // With no range, the checks let only an array, a Vec or a reference to one through.
    let items: Value[] | null = null;
    let next = 0;
    let last = 0;
    for (let first = true; ; first = false) {
      // Each check is a tick. The first one also works out both ends of the range.
      const around = this.begin(header);
      try {
        if (first && end) {
          next = Number(plain(yield this.value(start)));
          last = Number(plain(yield this.value(end)));
          if (!inclusive) last -= 1;
        } else if (first) {
          const list = yield this.value(start);
          items =
            list instanceof Ref
              ? listOf(list.get()).map((_, index) => list.part(index))
              : listOf(list);
          if (!(list instanceof Ref)) waiting.push(...items);
          last = items.length - 1;
        }
      } finally {
        this.end(around);
      }
      if (next > last) return null;
      waiting.shift();
      this.set(variable, items ? (items[next] ?? null) : next);
      next += 1;
      // The item goes at the end of its pass, however the pass ends.
      const pass = this.ending(this.pass(body), () => this.forget([variable], body.close));
      if (!(yield pass)) return null;
    }
  }

  private *call({ name, args, target, span }: CallExpr): Work {
    const values = listOf(yield this.all(args));
    if (target?.kind === "drop") {
      for (const value of values) this.drop(value, span);
      return null;
    }
    if (target?.kind === "command") {
      const { command } = target;
      // A value named by its own variable shows that variable, and not the command too.
      command.params.forEach(({ type, givenTo }, index) => {
        if (borrowKind(type) !== null && args[index]?.kind === "name") return;
        this.holdings.pass(
          plain(values[index] ?? null),
          type,
          givenTo ?? name,
          this.tick?.number ?? 0,
        );
      });
      // No command takes (), so every value is one a trace can hold.
      return this.record(name, values.map(plain) as TraceValue[], span, command.result);
    }
    // The checks refuse a call of anything else.
    if (target?.kind !== "function") throw new Error(`There is no function called ${name}.`);
    return yield this.invoke(target.item, values);
  }

  // Runs one of the player's functions or methods.
  private *invoke({ name, params, body }: FunctionItem, values: Value[]): Work {
    const caller = this.variables;
    const outside = this.holdings.enter(name);
    this.variables = new Map();
    params.forEach(({ variable }, index) => {
      const value = values[index] ?? null;
      this.variables.set(variable, value);
      this.holdings.param(variable, plain(value), this.tick?.number ?? 0);
    });
    const made = params.map(({ variable }): Variable => variable);
    this.calls += 1;
    try {
      return yield this.ending(this.block(body), () => this.forget(made, body.close));
    } catch (signal) {
      if (signal instanceof Return) return signal.value;
      throw signal;
    } finally {
      this.calls -= 1;
      this.variables = caller;
      this.holdings.leave(outside);
    }
  }

  private *method(expr: MethodExpr): Work {
    const { receiver, name, args, parsed, span, takes, item } = expr;
    const place = takes === "value" ? null : refOf(yield this.behind(receiver));
    const self = place ?? (yield this.value(receiver));
    const given = self instanceof Ref ? self.get() : self;
    if (item) {
      return yield this.invoke(item, listOf(yield this.all(args, [self])));
    }
    if (place && typeof given === "object" && given !== null && "list" in given) {
      const [arg] = args;
      const value = arg ? ((yield this.value(arg)) ?? { list: [] }) : null;
      return this.listMethod(expr, place, value, listOf(place.get()));
    }
    if (name === "is_some") return optionOf(given) !== null;
    if (name === "is_none") return optionOf(given) === null;
    if (name === "unwrap") {
      // Rust stops the program when there is no number to unwrap.
      if (typeof given !== "object" || given === null || !("option" in given)) {
        throw new Error("unwrap on something that is not a Result.");
      }
      if (given.option === null) this.panic(".unwrap() found no value");
      return given.option;
    }
    if (name === "clone") {
      // Where the value cannot be cloned, rustc makes a second reference to it.
      return place && expr.type?.kind === "ref" && typeof given === "object"
        ? place
        : this.cloned(given);
    }
    const text = String(given);
    if (name === "parse")
      return { option: parseNumber(text, numberType(parsed ?? null) ?? "i32", span) };
    const values: Value[] = [];
    for (const arg of args) values.push(yield this.value(arg));
    switch (name) {
      case "is_empty":
        return text === "";
      case "len":
        return utf8Length(text);
      case "trim":
        return trimRust(text);
      case "push_str":
        place?.variables.set(
          place.variable,
          place.with(joined(text, String(plain(values[0] ?? null)), span)),
        );
        return null;
      default:
        return text; // to_string
    }
  }

  // The methods of a Vec, an array and a slice.
  private listMethod(
    { name, receiver }: MethodExpr,
    place: Ref,
    given: Value,
    list: Value[],
  ): Value {
    const change = (items: Value[]) =>
      this.put(place, { list: items }, rootVariable(receiver) !== place.variable);
    switch (name) {
      case "len":
        return list.length;
      case "is_empty":
        return list.length === 0;
      case "push":
        change([...list, given]);
        return null;
      case "pop": {
        const last = list.at(-1) ?? null;
        change(list.slice(0, -1));
        // A () that was in the list is still something.
        return { option: list.length > 0 ? (last ?? { list: [] }) : null };
      }
      case "get":
      case "first": {
        const at = name === "first" ? 0 : Number(plain(given));
        return { option: at < list.length ? place.part(at) : null };
      }
      default:
        return this.cloned({ list });
    }
  }

  // A second value like the first, with new items in it. A second reference refers to the
  // same thing.
  private cloned(value: Value): Value {
    if (typeof value !== "object" || value === null || value instanceof Ref) return value;
    if ("list" in value) return { list: value.list.map((item) => this.cloned(item)) };
    if ("option" in value) return { option: this.cloned(value.option) };
    return this.newValue({ kind: "named", name: value.type });
  }

  private *unary({ operator, operand, type, span }: UnaryExpr): Work {
    // -2147483648 fits an i32, though 2147483648 does not.
    if (operator === "-" && operand.kind === "number") return -Number(digits(operand.text)) + 0;
    const value = plain(yield this.value(operand));
    if (typeof value === "boolean") return !value;
    const number = numberType(type) ?? "i32";
    return operator === "-"
      ? negate(Number(value), number, span)
      : invert(Number(value), number, span);
  }

  private *binary({ operator, left, right, type, span }: BinaryExpr): Work {
    // Only a sum takes what it is given. Everything else just looks at it.
    const work = (side: Expr) => (isSum(operator) ? this.value(side) : this.look(side));
    if (operator === "&&" || operator === "||") {
      // What each side makes on the way is gone before the other side starts.
      const test = yield this.alone(left.span, this.value(left));
      if (Boolean(test) === (operator === "||")) return test;
      return yield this.alone(right.span, this.value(right));
    }
    const first = plain(yield work(left));
    const second = plain(yield work(right));
    if (!isSum(operator)) return compare(operator, first, second);
    if (typeof first === "string") return joined(first, String(second), span);
    return sum(operator, Number(first), Number(second), numberType(type) ?? "i32", span);
  }

  private *assign({ operator, target, value, span }: AssignExpr): Work {
    const given = yield this.value(value);
    const { variable } = target;
    if (!variable) throw new Error(`There is no variable called ${target.name}.`);
    const place = new Ref(this.variables, variable);
    this.change(place, this.changed(operator, place, given, variable.type, span), span, false);
    return null;
  }

  // What a place holds after = or += and the like.
  private changed(
    operator: AssignExpr["operator"],
    place: Ref,
    given: Value,
    type: RustType | null,
    span: Span,
  ): Value {
    if (operator === "=") return given;
    const sign = operator.slice(0, 1) as Sum;
    return sum(sign, Number(place.get()), Number(plain(given)), numberType(type) ?? "i32", span);
  }

  // Once the program has ended, for whatever reason.
  finish(): TraceEvent[] {
    this.holdings.finish();
    return this.events;
  }

  *program({ body }: Program): Work {
    // What is left at the end of the program goes with it, so that is no event.
    return yield this.statements(body, []);
  }
}

// What is in an Option, or null for None.
function optionOf(value: Value): Value {
  if (typeof value === "object" && value !== null && "option" in value) return value.option;
  throw new Error("An Option was expected.");
}

// The parts of a tuple, a struct or a list.
function listOf(value: Value): Value[] {
  if (typeof value === "object" && value !== null && "list" in value) return value.list;
  throw new Error("A tuple or an array was expected.");
}

function partOf(value: Value, step: Step): Value {
  if (step === "some") return optionOf(value);
  const list = listOf(value);
  if (typeof step === "number") return list[step] ?? null;
  return { list: list.slice(step.from, step.to) };
}

function refOf(value: Value): Ref {
  if (value instanceof Ref) return value;
  throw new Error("A reference was expected.");
}

function missing(name: string): never {
  throw new Error(`There is no variable called ${name}.`);
}

const isPart = ({ kind }: Expr) => ["name", "deref", "field", "index", "member"].includes(kind);

// A value as a trace holds it, with what each reference refers to in its place.
function plain(value: Value): TraceValue | null {
  if (value instanceof Ref) return plain(value.get());
  if (typeof value !== "object" || value === null) return value;
  if ("list" in value) return { list: value.list.map((item) => plain(item) ?? { list: [] }) };
  if ("option" in value) {
    // A reference to a () in a Some stays something.
    return { option: value.option === null ? null : (plain(value.option) ?? { list: [] }) };
  }
  return value;
}

// The items that a value owns, in the order that Rust drops them.
function itemsIn(value: Value): Item[] {
  if (typeof value !== "object" || value === null || value instanceof Ref) return [];
  if ("list" in value) return value.list.flatMap(itemsIn);
  if ("option" in value) return itemsIn(value.option);
  return [value];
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
  stopped: Stopped;
  why?: string;
} {
  const interpreter = new Interpreter(host);
  try {
    drive(interpreter.program(program));
  } catch (signal) {
    if (signal === TICKS_USED_UP) return { events: interpreter.finish(), stopped: "tickLimit" };
    if (signal === PANIC)
      return { events: interpreter.finish(), stopped: "panic", why: interpreter.why };
    // A return in the main program ends it.
    if (signal !== FINISHED) throw signal;
  }
  return { events: interpreter.finish(), stopped: "finished" };
}
