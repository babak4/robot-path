// Gives every expression and variable its type, as rustc would, and reports values of
// the wrong kind or number. Where rustc would say something we have not checked, the
// program is unsupported.
import type {
  AssignExpr,
  BinaryExpr,
  BlockExpr,
  BorrowExpr,
  CallExpr,
  ArrayExpr,
  CastExpr,
  Expr,
  FieldExpr,
  IndexExpr,
  SetExpr,
  SliceExpr,
  DerefExpr,
  TupleExpr,
  MethodExpr,
  PathExpr,
  ForExpr,
  FunctionItem,
  IfExpr,
  JumpExpr,
  LoopExpr,
  NameExpr,
  NumberExpr,
  Program,
  ReturnExpr,
  Statement,
  Target,
  UnaryExpr,
  Variable,
} from "./ast";
import { lacksLifetime } from "./check";
import { method, onEveryType } from "./methods";
import { count, rustType, wants } from "./commands";
import {
  becomesSlice,
  behindShared,
  BOOL,
  coerce,
  ERROR,
  I32,
  inMessage,
  inRust,
  inWords,
  isNumber,
  isNumberKind,
  isUnsigned,
  NEVER,
  newInt,
  resolve,
  U32,
  STR,
  STRING,
  U8,
  unify,
  USIZE,
  UNIT,
  written,
  type Ty,
} from "./infer";
import { Unsupported } from "./lexer";
import { numbersTooBig, type Literal } from "./literals";
import { typeMatch } from "./match";
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";

// What a place wants. lead starts a sentence that the type ends.
type Wanted = { ty: Ty; lead: string } | null;

const condition = (lead: string): Wanted => ({ ty: BOOL, lead });

// Where rustc points when a block should give a value and gives none, and what to say
// if the usual words will not do.
type Empty = { span: Span; plain?: string };

type Loop = { isLoop: boolean; broken: boolean; wanted: Wanted; reported: boolean };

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

// Whether two types look the same, without settling either of them.
const alike = (first: Ty, second: Ty) =>
  (isNumber(first) && isNumber(second)) || inMessage(first) === inMessage(second);

// More words for a mix-up between String and &str, or a Result left unwrapped.
function textAdvice(expr: Expr, actual: Ty, wanted: Ty): string {
  const from = resolve(actual);
  const to = resolve(wanted);
  const isStr = (ty: Ty) => ty.kind === "ref" && !ty.mutable && resolve(ty.to).kind === "str";
  if (to.kind === "String" && isStr(from)) {
    return " Make a String from it, like this: String::from(...).";
  }
  if (isStr(to) && from.kind === "String" && expr.kind === "name") {
    return ` Lend it with &, like this: &${expr.name}.`;
  }
  if (from.kind === "result") return " Add .unwrap() to get the number out.";
  if (from.kind === "ref" && alike(from.to, to) && to.kind !== "slice") {
    if (isPlainCopy(to)) return ` Write a * before it, to get the value that it refers to.`;
    return "";
  }
  if (to.kind === "ref" && expr.kind !== "borrow") {
    const inner = resolve(to.to);
    const list = inner.kind === "slice" && (from.kind === "array" || from.kind === "slice");
    const mut = to.mutable ? "mut " : "";
    if (list || (from.kind !== "ref" && alike(from, inner))) {
      const what = expr.kind === "name" ? `, like this: &${mut}${expr.name}` : "";
      return ` Lend it with &${mut.trimEnd()}${what}.`;
    }
    if (to.mutable && from.kind === "ref" && !from.mutable && alike(from.to, inner)) {
      return " A & can only be used to look. Lend it with &mut.";
    }
  }
  return "";
}

const isPlainCopy = (ty: Ty) => {
  const { kind } = resolve(ty);
  return kind === "bool" || kind === "int" || isNumberKind(kind);
};

// Whether every part of a tuple or array is a number or a bool.
function holdsOnlyCopies(ty: Ty): boolean {
  const found = resolve(ty);
  const part = (item: Ty) => {
    const kind = resolve(item).kind;
    return kind === "bool" || kind === "int" || kind === "error" || isNumberKind(kind);
  };
  if (found.kind === "tuple") return found.items.every(part);
  if (found.kind === "array" || found.kind === "slice") return part(found.of);
  if (found.kind === "ref") return holdsOnlyCopies(found.to);
  return true;
}

// These pass what is wanted of them down to the values inside them.
const passesOn = (expr: Expr) =>
  expr.kind === "block" || expr.kind === "if" || expr.kind === "loop";

const isChanging = (ty: Ty) => {
  const found = resolve(ty);
  return found.kind === "ref" && found.mutable;
};
const sameChanging = (first: Ty, second: Ty) => isChanging(first) && isChanging(second);

// Whether this is a variable or a part of one.
const isPart = ({ kind }: Expr) => ["name", "deref", "field", "index"].includes(kind);

class Checker {
  // cloneable: the command types that have .clone().
  constructor(private readonly cloneable: string[]) {}

  readonly errors: Diagnostic[] = [];
  readonly literals: Literal[] = [];
  private readonly variables = new Map<Variable, Ty>();
  // Ifs that end a block whose kind was open when it began. See if().
  private readonly openBlockTails = new Set<IfExpr>();
  // Made by a let with no value and no type, so that later lines must tell their type.
  private readonly untyped: Variable[] = [];
  private readonly lent: { ty: Ty; span: Span }[] = []; // what each & points to
  // Set when the body calls a function that rustc could not give a type, after which it
  // does not check the body for ownership.
  tainted = false;
  private readonly expressions: [Expr, Ty][] = [];
  private negations: { span: Span; ty: Ty }[] = [];
  private parses: { expr: MethodExpr; ok: Ty; body: number }[] = [];
  // Which body is being checked, and how many errors each body has, for parse.
  bodyIndex = 0;
  readonly bodyErrors: number[] = [];
  // Slices with no & before them, until something says what is wrong there.
  private readonly loose = new Set<Expr>();
  // Sums with a reference to a number that is not settled. rustc knows less of these.
  private readonly pending = new Set<Ty>();
  private loops: (Loop | null)[] = []; // null stands for the condition of a while
  // As in rustc: nothing after this point can be reached.
  private diverges = false;
  private result: Ty = UNIT;
  private returnLead = "";
  // As in rustc: after one return that does not fit, no other return is reported.
  private returnFailed = false;
  private readonly refParameters = new Set<Variable>();
  private returnedValue = false; // whether a return with a value came before
  private lentOn = false; // whether rustc lent on the &mut of a value returned after that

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

  // at is where to point if the checker cannot judge the type yet, such as a call of a
  // command that gives a String.
  private fromRust(type: RustType, at?: Span): Ty {
    if (type.kind === "named") return { kind: "named", name: type.name };
    if (type.kind === "ref") {
      return { kind: "ref", mutable: type.mutable, to: this.fromRust(type.to, at) };
    }
    if (type.kind === "tuple") {
      return { kind: "tuple", items: type.items.map((item) => this.fromRust(item, at)) };
    }
    if (type.kind === "array") {
      return { kind: "array", of: this.fromRust(type.of, at), length: type.length };
    }
    if (type.kind === "slice") return { kind: "slice", of: this.fromRust(type.of, at) };
    const known = {
      u8: U8,
      u32: U32,
      usize: USIZE,
      i32: I32,
      bool: BOOL,
      unit: UNIT,
      String: STRING,
      str: { kind: "str" },
    } as const;
    if (type.kind in known) return known[type.kind as keyof typeof known];
    const span = at ?? { start: 0, end: 0, line: 1 };
    throw new Unsupported(span, `a command that takes or gives ${rustType(type)}`);
  }

  // Checks an expression. When something is wanted of it, says if it does not fit.
  // A block, if or loop whose value does not fit gives an error, as in rustc, so that
  // nothing more is said about it.
  check(expr: Expr, wanted: Wanted): Ty {
    const ty = this.typeOf(expr, wanted);
    if (wanted && !passesOn(expr) && !coerce(ty, wanted.ty)) {
      this.loose.delete(expr);
      const base = `${wanted.lead} ${inWords(wanted.ty)}, but this is ${inWords(ty)}.`;
      this.mismatch(expr.span, wanted, ty, base + textAdvice(expr, ty, wanted.ty));
    }
    return ty;
  }

  private typeOf(expr: Expr, wanted: Wanted): Ty {
    const ty = this.compute(expr, wanted);
    if (wanted && expr.kind === "name") this.reborrow(expr, ty, wanted.ty);
    this.expressions.push([expr, ty]);
    if (resolve(ty).kind === "never") this.diverges = true;
    return ty;
  }

  // Where a reference is wanted, and known to be, rustc lends it on.
  private reborrow(expr: NameExpr, actual: Ty, wanted: Ty): void {
    const to = resolve(wanted);
    if (to.kind !== "ref" || resolve(actual).kind !== "ref") return;
    expr.reborrow = to.mutable ? "mutable" : "shared";
    if (becomesSlice(actual, wanted)) expr.unsized = true;
  }

  private compute(expr: Expr, wanted: Wanted): Ty {
    switch (expr.kind) {
      case "number":
        return this.number(expr);
      case "bool":
        return BOOL;
      case "string":
        return STR;
      case "path":
        return this.path(expr);
      case "method":
        return this.method(expr);
      case "unit":
        return UNIT;
      case "name":
        return (expr.variable && this.variables.get(expr.variable)) || ERROR;
      case "call":
        return this.call(expr);
      case "unary":
        return this.unary(expr, wanted);
      case "cast":
        return this.cast(expr);
      case "tuple":
        return this.tuple(expr, wanted);
      case "array":
        return this.array(expr, wanted);
      case "repeat": {
        const elem = wanted && resolve(wanted.ty);
        const of = elem?.kind === "array" || elem?.kind === "slice" ? elem.of : null;
        const lead = "each item in this array must be";
        const ty = this.check(expr.value, of && { ty: of, lead });
        unify(this.number(expr.count), USIZE);
        if (BigInt(expr.count.text) > 1000n) {
          throw new Unsupported(expr.count.span, "an array of more than 1,000 items");
        }
        return { kind: "array", of: of ?? ty, length: Number(expr.count.text) };
      }
      case "field":
        return this.field(expr);
      case "index":
        return this.index(expr);
      case "slice":
        this.loose.add(expr);
        return this.slice(expr);
      case "deref":
        return this.deref(expr);
      case "set":
        return this.set(expr, wanted);
      case "binary":
        return this.binary(expr);
      case "assign": {
        const boolean = wanted !== null && resolve(wanted.ty).kind === "bool";
        const target = this.check(expr.target, null);
        if (expr.operator !== "=") {
          return this.changeBy(target, expr);
        }
        // It would have to borrow for as long as the caller's reference lasts, which is a
        // lifetime that we do not follow.
        const { variable } = expr.target;
        if (variable && this.refParameters.has(variable)) {
          throw new Unsupported(expr.span, "a new reference given to a parameter");
        }
        // Where only true or false will do, rustc reports the assignment and never compares
        // the value with the variable, which so learns nothing from it.
        if (boolean) {
          const value = this.check(expr.value, null);
          return [target, value].some((ty) => resolve(ty).kind === "error") ? ERROR : UNIT;
        }
        const asked = { ty: target, lead: `${expr.target.name} holds` };
        const value = this.check(expr.value, asked);
        // rustc says no more about an assignment that it could not type, nor about a
        // variable that had no type yet.
        const open = resolve(target);
        if (open.kind === "open" && resolve(value).kind === "error") open.settled = ERROR;
        return [target, value].some((ty) => resolve(ty).kind === "error") ? ERROR : UNIT;
      }
      case "borrow":
        return this.borrow(expr, wanted);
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
        this.check(expr.condition, condition("the condition of a while must be"));
        this.loops.pop();
        this.body(expr.body, false);
        // The condition is part of the loop, so it does not decide what comes after.
        this.diverges = diverges;
        return UNIT;
      }
      case "for":
        return this.for(expr);
      case "match":
        return typeMatch(this.matchChecker(), expr, wanted);
      case "break":
      case "continue":
        return this.jump(expr);
      case "return":
        return this.return(expr);
    }
  }

  private matchChecker() {
    return {
      typeOf: (expr: Expr, wanted: Wanted) => this.typeOf(expr, wanted),
      report: (code: string, message: string, plain: string, span: Span) =>
        this.report(code, message, plain, span),
      mismatch: (span: Span, wanted: NonNullable<Wanted>, actual: Ty) =>
        this.mismatch(span, wanted, actual),
      bind: (variable: Variable, ty: Ty) => void this.variables.set(variable, ty),
      diverges: { get: () => this.diverges, set: (value: boolean) => (this.diverges = value) },
    };
  }

  private number(expr: NumberExpr): Ty {
    const suffix = /(u8|u32|usize|i32)$/.exec(expr.text)?.[0];
    const suffixes: Record<string, Ty> = { u8: U8, u32: U32, usize: USIZE, i32: I32 };
    const ty = (suffix && suffixes[suffix]) || newInt();
    this.literals.push({ expr, ty, negated: false, givenTo: null, excludedEnd: false });
    return ty;
  }

  private path({ name, args, span }: PathExpr): Ty {
    if (name === "new" && args.length === 0) return STRING;
    const [arg] = args;
    if (name !== "from" || !arg || args.length > 1) {
      throw new Unsupported(span, `String::${name} with ${count(args.length, "value")}`);
    }
    const ty = resolve(this.typeOf(arg, null));
    if (ty.kind === "error") return STRING;
    // String::from takes a &str, or a String, or other things that we do not know.
    if (!coerce(ty, STR)) throw new Unsupported(arg.span, "String::from with this kind of value");
    return STRING;
  }

  // The text a method works on: a String, a &str or a &String.
  private text(ty: Ty): "String" | "str" | null {
    const found = resolve(ty);
    if (found.kind === "String") return "String";
    if (found.kind !== "ref") return null;
    const to = resolve(found.to);
    return to.kind === "String" ? "String" : to.kind === "str" ? "str" : null;
  }

  private method(expr: MethodExpr): Ty {
    const { receiver, name, args, span } = expr;
    const found = method(name);
    const ty = resolve(this.typeOf(receiver, null));
    this.loose.delete(receiver);
    if (ty.kind === "error") return ERROR;
    if (!found) return this.unknownMethod(expr, ty);
    if (found.on === "any") return this.clone(expr, ty);
    if (found.on === "result") {
      if (ty.kind !== "result") throw new Unsupported(span, `.${name}() on ${inWords(ty)}`);
      return ty.ok;
    }
    const inner = ty.kind === "ref" ? resolve(ty.to) : ty;
    if (name === "len" && (inner.kind === "array" || inner.kind === "slice")) {
      this.count(expr);
      return USIZE;
    }
    const text = this.text(ty);
    if (!text) throw new Unsupported(span, `.${name}() on ${inWords(ty)}`);
    if (found.receiver === "mutRef" && text === "str") {
      throw new Unsupported(span, `.${name}() on ${inWords(ty)}`);
    }
    if (args.length !== found.params.length) {
      throw new Unsupported(span, `.${name}() with ${count(args.length, "value")}`);
    }
    for (const arg of args) {
      const given = resolve(this.typeOf(arg, null));
      if (given.kind !== "error" && !coerce(given, STR)) {
        throw new Unsupported(arg.span, `.${name}() with this kind of value`);
      }
    }
    if (found.result === "Result" || found.result === "ok") {
      // What parse gives is settled by what is wanted of it, or by parse::<u32>().
      const ok: Ty = expr.turbofish
        ? this.fromRust(expr.turbofish.type)
        : { kind: "open", settled: null };
      this.parses.push({ expr, ok, body: this.bodyIndex });
      return { kind: "result", ok };
    }
    if (found.result === "same") return ty;
    return { usize: USIZE, "&str": STR, String: STRING, unit: UNIT }[found.result];
  }

  // The values given to a method that takes none.
  private count({ args, name, nameSpan }: MethodExpr): void {
    if (args.length === 0) return;
    for (const arg of args) this.typeOf(arg, null);
    const were = args.length === 1 ? "was" : "were";
    this.report(
      "E0061",
      `this method takes 0 arguments but ${count(args.length, "argument")} ${were} supplied`,
      `${name} takes nothing in its brackets. You gave it ${count(args.length, "value")}.`,
      nameSpan,
    );
  }

  // .clone(), which makes a second value of the same kind, where the kind allows it.
  private clone(expr: MethodExpr, ty: Ty): Ty {
    const lent = ty.kind === "ref";
    const inner = lent ? resolve(ty.to) : ty;
    if (inner.kind === "named" && !this.cloneable.includes(inner.name)) {
      if (!lent) return this.noMethod(expr, inner.name);
      // rustc then makes a second reference.
      if (ty.mutable) throw new Unsupported(expr.span, `.clone() on ${inWords(ty)}`);
      this.count(expr);
      return ty;
    }
    if (["open", "never", "slice", "unit", "result"].includes(inner.kind)) {
      throw new Unsupported(expr.span, `.clone() on ${inWords(ty)}`);
    }
    this.count(expr);
    return inner.kind === "str" ? ty : inner;
  }

  // rustc's E0599 for a method that a type does not have.
  private noMethod({ name, nameSpan, args }: MethodExpr, type: string): Ty {
    for (const arg of args) this.typeOf(arg, null);
    const plain =
      name === "clone"
        ? `a ${type} cannot be cloned. There is only one of it, so it can move, or be lent with &.`
        : `a ${type} has no method called ${name}. Give it to a function in brackets, like this: ${name}(...).`;
    const message = `no method named \`${name}\` found for struct \`${type}\` in the current scope`;
    this.report("E0599", message, plain, nameSpan);
    return ERROR;
  }

  private unknownMethod(expr: MethodExpr, ty: Ty): Ty {
    if (ty.kind === "named" && !onEveryType(expr.name)) return this.noMethod(expr, ty.name);
    const advice = "Here, the methods are len, trim, to_string, clone and push_str.";
    throw new Unsupported(expr.nameSpan, `the method ${expr.name}`, advice);
  }

  // A tuple. Where a tuple of the same size is wanted, rustc checks each part.
  private tuple({ items }: TupleExpr, wanted: Wanted): Ty {
    const asked = wanted && resolve(wanted.ty);
    if (asked?.kind === "tuple" && asked.items.length === items.length) {
      const types = items.map((item, index) => {
        const ty = asked.items[index] ?? ERROR;
        this.check(item, { ty, lead: `part ${index} of this tuple must be` });
        return ty;
      });
      return { kind: "tuple", items: types };
    }
    return { kind: "tuple", items: items.map((item) => this.check(item, null)) };
  }

  // Every item of an array has the kind of the first, or of the array that is wanted.
  private array({ items }: ArrayExpr, wanted: Wanted): Ty {
    const asked = wanted && resolve(wanted.ty);
    let of: Ty | null = asked?.kind === "array" || asked?.kind === "slice" ? asked.of : null;
    let failed = false;
    for (const item of items) {
      const lead = "every item in an array must be the same kind. This one must be";
      const ty = this.check(item, failed ? null : of && { ty: of, lead });
      // rustc says it of the first item that does not fit, and then no more.
      failed ||= resolve(ty).kind === "error" || (of !== null && !coerce(ty, of));
      of ??= ty;
    }
    return { kind: "array", of: failed ? ERROR : (of ?? ERROR), length: items.length };
  }

  private field({ value, index, span }: FieldExpr): Ty {
    let ty = resolve(this.typeOf(value, null));
    if (ty.kind === "error") return ERROR;
    if (ty.kind === "ref") ty = resolve(ty.to);
    const item = ty.kind === "tuple" ? ty.items[index] : undefined;
    if (!item) throw new Unsupported(span, `.${index} on ${inWords(ty)}`);
    return item;
  }

  // *value, which needs a reference. rustc's E0614 is for a value that is not one.
  private deref({ value, span }: DerefExpr): Ty {
    const ty = resolve(this.typeOf(value, null));
    if (ty.kind === "error") return ERROR;
    if (ty.kind === "ref" && resolve(ty.to).kind !== "str") return ty.to;
    if (!isPlainCopy(ty) && ty.kind !== "named") {
      throw new Unsupported(span, `* before ${inWords(ty)}`);
    }
    const name = value.kind === "name" ? value.name : "this";
    const plain = `${name} is ${inWords(ty)}, not a reference, so there is nothing for * to follow. Take the * away.`;
    this.report("E0614", `type \`${inMessage(ty)}\` cannot be dereferenced`, plain, span);
    return ERROR;
  }

  // *value = ..., value[index] = ... and value.0 = ..., and the same with += and the like.
  private set(expr: SetExpr, wanted: Wanted): Ty {
    if (wanted && resolve(wanted.ty).kind === "bool") {
      throw new Unsupported(expr.span, "a new value given where true or false is needed");
    }
    const target = this.typeOf(expr.target, null);
    if (expr.operator !== "=") return this.changeBy(target, expr);
    const { ty: of, lead } = { ty: target, lead: "the new value here must be" };
    const value = this.check(expr.value, { ty: of, lead });
    return [target, value].some((ty) => resolve(ty).kind === "error") ? ERROR : UNIT;
  }

  // += and the like. On a reference it is rustc's E0368.
  private changeBy(target: Ty, expr: AssignExpr | SetExpr): Ty {
    const { operator, value, target: place, span } = expr;
    const ty = resolve(target);
    const by = this.check(value, null);
    if (ty.kind === "ref" && isPlainCopy(ty.to) && isPlainCopy(by)) {
      const name = place.kind === "name" ? place.name : "this";
      const plain = `${name} is a reference to a number, and ${operator} works on the number itself. Write *${name} ${operator} ...`;
      const message = `binary assignment operation \`${operator}\` cannot be applied to type \`${inMessage(ty)}\``;
      this.report("E0368", message, plain, span);
      return ERROR;
    }
    if (ty.kind === "ref") throw new Unsupported(span, "a sum with these kinds of value");
    this.sum(target, by, span);
    return UNIT;
  }

  // Says that a list cannot be read by a value of this kind.
  private badIndex(list: Ty, index: string, plain: string, span: Span): void {
    const message = `the type \`[${inMessage(list)}]\` cannot be indexed by \`${index}\``;
    this.report("E0277", message, plain, span);
  }

  // The items of an array or a slice, or of one that a reference refers to.
  private listOf(value: Expr): { of: Ty } | "error" {
    const ty = resolve(this.typeOf(value, null));
    if (ty.kind === "error") return "error";
    const list = ty.kind === "ref" ? resolve(ty.to) : ty;
    if (list.kind === "array" || list.kind === "slice") {
      this.loose.delete(value);
      return { of: list.of };
    }
    throw new Unsupported(value.span, `[] on ${inWords(ty)}`);
  }

  private index({ value, index }: IndexExpr): Ty {
    const name = value.kind === "name" ? value.name : "list";
    if (index.kind === "unary" && index.operator === "-") {
      const last = `${name}[${name}.len() - 1]`;
      const advice = `Rust counts from 0 and has no negative index. The last item is ${last}.`;
      throw new Unsupported(index.span, "a negative index", advice);
    }
    const list = this.listOf(value);
    const at = resolve(this.typeOf(index, null));
    if (list === "error") return ERROR;
    if (at.kind === "error" || at.kind === "usize") return list.of;
    if (at.kind === "int") unify(at, USIZE);
    else if (isNumberKind(at.kind)) {
      // rustc's E0277. It names the items as it knows them at this point.
      const plain = `An array is read by a usize, but this index is ${inWords(at)}. Make it a usize, like this: ${name}[i as usize].`;
      this.badIndex(list.of, at.kind, plain, index.span);
    } else throw new Unsupported(index.span, `an index that is ${inWords(at)}`);
    return list.of;
  }

  // value[start..end]. Each end must be a usize.
  private slice({ value, start, end, inclusive, range }: SliceExpr): Ty {
    const name = value.kind === "name" ? value.name : "list";
    for (const part of [start, end]) {
      if (part?.kind !== "unary" || part.operator !== "-") continue;
      const advice = `Rust counts from 0 and has no negative index. The end of the list is ${name}.len().`;
      throw new Unsupported(part.span, "a negative index", advice);
    }
    const list = this.listOf(value);
    const first = start && this.check(start, null);
    const lead = "both ends of a range must be the same kind. This end must be";
    const last = end && this.check(end, first && { ty: first, lead });
    if (list === "error") return ERROR;
    const slice: Ty = { kind: "slice", of: list.of };
    const at = resolve(first ?? last ?? USIZE);
    if (at.kind === "error" || (last && resolve(last).kind === "error")) return slice;
    if (at.kind === "int") unify(at, USIZE);
    else if (at.kind !== "usize") {
      if (!isNumberKind(at.kind)) {
        throw new Unsupported(range, `a slice with ${inWords(at)} for an end`);
      }
      if (last && !unify(at, last)) return slice;
      const closed = inclusive ? "Inclusive" : "";
      const from = end ? `std::ops::Range${closed}` : "std::ops::RangeFrom";
      const to = inclusive ? "std::ops::RangeToInclusive" : "RangeTo";
      const plain = `A slice is cut with usize numbers, but this range has ${inWords(at)}. Make each end a usize, like this: i as usize.`;
      this.badIndex(list.of, `${start ? from : to}<${at.kind}>`, plain, range);
      return ERROR;
    }
    return slice;
  }

  // as between the number types. rustc gives a number written straight before as the
  // type it is cast to, so 300 as u8 is too big for a u8.
  private cast({ value, to, span }: CastExpr): Ty {
    const target = this.fromRust(to.type);
    // rustc passes the type on through - and ! to a number inside. We copy only -5 as i32.
    if (value.kind === "unary") {
      const signed =
        value.operator === "-" && value.operand.kind === "number" && to.type.kind === "i32";
      if (!signed) throw new Unsupported(span, "as after - or !");
      unify(this.typeOf(value, null), target);
      return target;
    }
    if (value.kind === "number") {
      unify(this.number(value), target);
      return target;
    }
    const ty = resolve(this.typeOf(value, null));
    if (ty.kind !== "error" && !isNumber(ty)) {
      throw new Unsupported(span, "as with a value that is not a whole number");
    }
    return target;
  }

  private unary({ operator, operand, span }: UnaryExpr, wanted: Wanted): Ty {
    // rustc passes what is wanted on through - and !, so that an if or a block inside
    // reports its own values.
    const given = resolve(this.typeOf(operand, wanted));
    const ty = behindShared(given);
    if (ty.kind === "error") return ty;
    if (this.pending.has(ty) || (given !== ty && ty.kind === "int")) {
      throw new Unsupported(span, `${operator} before a number whose kind is not settled`);
    }
    if (operator === "!") {
      if (ty.kind === "bool" || isNumber(ty)) return ty;
      throw new Unsupported(span, "! before something that is not true, false or a number");
    }
    const sign = { start: span.start, end: span.start + 1, line: span.line };
    if (!isNumber(ty) || isUnsigned(ty)) throw new Unsupported(sign, "a negative number");
    if (operand.kind === "number") {
      const literal = this.literals.at(-1);
      if (literal?.expr === operand) literal.negated = true;
    }
    // It may yet turn out to be unsigned, such as a u32, which cannot be negative.
    if (ty.kind === "int") this.negations.push({ span: sign, ty });
    return ty;
  }

  // The two sides of + - * / % and their compound forms. rustc has several errors for
  // these, and we have checked none of them. Either side can be a & of a number.
  private sum(left: Ty, right: Ty, span: Span): Ty {
    if (resolve(left).kind === "error") return ERROR;
    const a = behindShared(left);
    const b = behindShared(right);
    const lent = a !== resolve(left) || b !== resolve(right);
    if (isNumber(a) && (b.kind === "error" || (isNumber(b) && unify(a, b)))) {
      if (lent && resolve(a).kind === "int") this.pending.add(resolve(a));
      return a;
    }
    throw new Unsupported(span, "a sum with these kinds of value");
  }

  // rustc's E0369 and E0277 for a sum with a &mut in it. The number itself needs a *.
  private sumWithMut({ operator, left, right, sign, span }: BinaryExpr, a: Ty, b: Ty): Ty | null {
    const isMut = (ty: Ty) => isChanging(ty) && isPlainCopy((resolve(ty) as { to: Ty }).to);
    if (!isMut(a) && !isMut(b)) return null;
    const first = inMessage(a);
    const second = inMessage(b);
    // rustc's code for it depends on which side has the reference.
    const other = isMut(a) ? b : a;
    if (!isPlainCopy(other)) throw new Unsupported(span, "a sum with these kinds of value");
    const words: Record<string, string> = {
      "+": `cannot add \`${second}\` to \`${first}\``,
      "-": `cannot subtract \`${second}\` from \`${first}\``,
      "*": `cannot multiply \`${first}\` by \`${second}\``,
      "/": `cannot divide \`${first}\` by \`${second}\``,
      "%": `cannot calculate the remainder of \`${first}\` divided by \`${second}\``,
    };
    const lent = isMut(a) ? left : right;
    const name = lent.kind === "name" ? lent.name : "this";
    const plain = `${name} is a reference to a number, and ${operator} works on the number itself. Write *${name} in place of ${name}.`;
    this.report(isMut(a) ? "E0369" : "E0277", words[operator] ?? "", plain, sign);
    return ERROR;
  }

  private binary(expr: BinaryExpr): Ty {
    const { operator, left, right, span } = expr;
    if (operator === "&&" || operator === "||") {
      const wanted = condition(`each side of ${operator} must be`);
      this.check(left, wanted);
      const diverges = this.diverges;
      this.check(right, wanted);
      this.diverges = diverges;
      return BOOL;
    }
    const first = this.check(left, null);
    const text = this.text(first);
    if (text) return this.textOperator(expr, first, text);
    if (["+", "-", "*", "/", "%"].includes(operator)) {
      const second = this.check(right, null);
      return this.sumWithMut(expr, first, second) ?? this.sum(first, second, span);
    }
    this.compare(resolve(first), expr);
    return BOOL;
  }

  // String + &str, and == or != between two texts.
  private textOperator(expr: BinaryExpr, left: Ty, text: "String" | "str"): Ty {
    const { operator, right, span } = expr;
    const second = resolve(this.check(right, null));
    if (second.kind === "error") return operator === "+" ? STRING : BOOL;
    const owned = resolve(left).kind === "String";
    if (operator === "+") {
      if (owned && coerce(second, STR)) return STRING;
      // rustc's E0369, for two pieces of written text or &str.
      const isStr = (ty: Ty) => {
        const found = resolve(ty);
        return found.kind === "ref" && !found.mutable && resolve(found.to).kind === "str";
      };
      if (isStr(left) && isStr(second)) {
        const sign = expr.sign;
        const plain =
          "Two pieces of &str cannot be added with +. Make the first one a String, like this: String::from(...) + ...";
        this.report("E0369", "cannot add `&str` to `&str`", plain, sign);
        return ERROR;
      }
      throw new Unsupported(span, "+ with these kinds of value");
    }
    if (operator === "==" || operator === "!=") {
      // String and &str can be compared each way, but not a &String with a String.
      const kind = (ty: Ty) => {
        const found = resolve(ty);
        if (found.kind === "String") return "String";
        if (found.kind === "ref" && !found.mutable && resolve(found.to).kind === "str")
          return "str";
        return null;
      };
      const a = kind(left);
      const b = kind(second);
      if (a && b) return BOOL;
    }
    void text;
    const advice =
      operator === "*" ? "Rust cannot repeat text with *. Use push_str in a for loop." : undefined;
    throw new Unsupported(span, `${operator} with these kinds of value`, advice);
  }

  private compare(left: Ty, { left: first, right, operator, sign, span }: BinaryExpr): void {
    const lead = "both sides of a comparison must be the same kind. The right side must be";
    if (left.kind === "bool" || isNumberKind(left.kind)) {
      this.check(right, { ty: left, lead });
      return;
    }
    const equality = operator === "==" || operator === "!=";
    if (left.kind === "ref" && isPlainCopy(left.to) && !equality) {
      this.check(right, { ty: left, lead });
      return;
    }
    const second = resolve(this.check(right, null));
    if (left.kind === "error" || second.kind === "error") return;
    if (left.kind === "int" && isNumber(second) && unify(left, second)) return;
    if (left.kind === "ref" && second.kind === "ref" && left.mutable === second.mutable) {
      if (isPlainCopy(left.to) && unify(left.to, second.to)) return;
    }
    // rustc's E0277 for a reference and a number, which it does not compare.
    const lent = left.kind === "ref" ? left : second.kind === "ref" ? second : null;
    const other = lent === left ? second : left;
    if (!lent || !isPlainCopy(lent.to) || !isPlainCopy(other)) {
      throw new Unsupported(span, "a comparison of these kinds of value");
    }
    // rustc settles a number on the left by the reference on the right.
    if (lent === second && !lent.mutable) unify(other, lent.to);
    const written = lent === left ? first : right;
    const name = written.kind === "name" ? written.name : "it";
    const plain = `${name === "it" ? "one side here" : name} is a reference to a value, and the other side is a value. Write *${name} to compare what ${name} refers to.`;
    const message = `can't compare \`${inMessage(left)}\` with \`${inMessage(second)}\``;
    this.report("E0277", message, plain, sign);
  }

  private call(expr: CallExpr): Ty {
    const { target } = expr;
    if (target?.kind === "drop") return this.drop(expr);
    if (target?.kind !== "command" && target?.kind !== "function") {
      for (const arg of expr.args) this.typeOf(arg, null);
      // check.ts found that there is no such function.
      if (target) this.errors.push(target.error);
      return ERROR;
    }
    const called = this.called(target, expr.span);
    const { signature, params, result } = called;
    const given = expr.args.length;
    const wrong: { arg: Expr; span: Span; wanted: NonNullable<Wanted>; ty: Ty }[] = [];
    expr.args.forEach((arg, index) => {
      const ty = params[index];
      const name = signature.params[index]?.name;
      if (!ty) {
        this.typeOf(arg, null);
        return;
      }
      const wanted = { ty, lead: `${expr.name} needs ${name} to be` };
      // rustc lends on the &mut that curly brackets or an if give, as soon as they end.
      if (isChanging(ty) && (arg.kind === "block" || arg.kind === "if")) arg.relent = true;
      if (passesOn(arg)) {
        this.check(arg, wanted);
        return;
      }
      // rustc gathers these, and reports them together.
      const actual = this.typeOf(arg, wanted);
      const literal = this.literals.at(-1);
      if (literal?.expr === arg) literal.givenTo = expr.name;
      if (coerce(actual, ty)) return;
      this.loose.delete(arg);
      wrong.push({ arg, span: arg.span, wanted, ty: actual });
    });

    const [first] = wrong;
    // With too many values and one of the wrong kind, rustc words the count otherwise.
    if (given > params.length && first) {
      throw new Unsupported(
        expr.nameSpan,
        "a call with too many or too few values, of the wrong kind",
      );
    }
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
      const { wanted, ty } = first;
      const plain = `${wanted.lead} ${inWords(wanted.ty)}, but this is ${inWords(ty)}.`;
      this.mismatch(first.span, wanted, ty, plain + textAdvice(first.arg, ty, wanted.ty));
    }
    return result;
  }

  // Rust's own drop, which takes one value of any kind.
  private drop({ args, nameSpan }: CallExpr): Ty {
    for (const arg of args) this.typeOf(arg, null);
    if (args.length !== 1) {
      const were = args.length === 1 ? "was" : "were";
      const gave = args.length === 0 ? "none" : count(args.length, "value");
      this.report(
        "E0061",
        `this function takes 1 argument but ${count(args.length, "argument")} ${were} supplied`,
        `drop needs 1 value in its brackets: the one to let go of. You gave it ${gave}.`,
        nameSpan,
      );
    }
    return UNIT;
  }

  private borrow({ mutable, target, span }: BorrowExpr, wanted: Wanted): Ty {
    // What is wanted of the reference says what is wanted of a list written after the &.
    const asked = wanted && resolve(wanted.ty);
    const list = target.kind === "array" || target.kind === "repeat";
    const inner = list && asked?.kind === "ref" ? { ty: asked.to, lead: wanted?.lead ?? "" } : null;
    const to = this.typeOf(target, inner);
    this.loose.delete(target);
    // rustc says no more about a value that it could not type.
    if (resolve(to).kind === "error") return ERROR;
    this.lent.push({ ty: to, span });
    return { kind: "ref", mutable, to };
  }

  private called(target: Extract<Target, { kind: "command" | "function" }>, at: Span): Called {
    if (target.kind === "command") {
      const { command } = target;
      return {
        signature: command,
        params: command.params.map((param) => this.fromRust(param.type, at)),
        result: this.fromRust(command.result, at),
      };
    }
    const { item } = target;
    const params = item.params.map(({ variable, annotation }) => ({
      name: variable.name,
      type: annotation.type,
    }));
    const result = item.result?.type ?? { kind: "unit" };
    this.tainted ||= lacksLifetime(item);
    return {
      signature: { name: item.name, params, result },
      params: item.params.map(({ annotation }) => this.fromRust(annotation.type)),
      result: this.resultOf(item),
    };
  }

  // To rustc a result with a lifetime missing has no type, and it says no more about it.
  private resultOf(item: FunctionItem): Ty {
    if (lacksLifetime(item)) return ERROR;
    return item.result ? this.fromRust(item.result.type) : UNIT;
  }

  private block(block: BlockExpr, wanted: Wanted, empty: Empty = { span: block.braces }): Ty {
    const before = this.diverges;
    this.diverges = false;
    for (const statement of block.statements) this.statement(statement);
    let ty = UNIT;
    if (block.cutShort) ty = ERROR;
    else if (block.tail) {
      if (block.tail.kind === "if" && wanted && resolve(wanted.ty).kind === "open") {
        this.openBlockTails.add(block.tail);
      }
      ty = this.check(block.tail, wanted);
      const { tail } = block;
      if (wanted && isChanging(wanted.ty) && (tail.kind === "if" || tail.kind === "block")) {
        tail.relent = true;
      }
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
      const lead = "a line that ends with no semicolon here must give";
      this.check(statement.expr, statement.semicolon ? null : { ty: UNIT, lead });
      return;
    }
    const { variable, annotation, value } = statement;
    const declared = annotation && this.fromRust(annotation.type);
    const wanted = declared && { ty: declared, lead: `${variable.name} is declared as` };
    // With no value, the type is what later lines make of it.
    let ty: Ty = declared ?? { kind: "open", settled: null };
    if (!value && !declared) this.untyped.push(variable);
    if (!value && declared && resolve(declared).kind === "array") {
      throw new Unsupported(statement.span, "an array with no value yet");
    }
    if (value) ty = this.check(value, wanted);
    if (resolve(declared ?? ty).kind === "slice") {
      const of = inMessage(declared ?? ty);
      const plain = `${variable.name} would hold a part of a list, and Rust cannot tell how big that is. Lend the part instead, with a & before it.`;
      const message = `the size for values of type \`${of}\` cannot be known at compilation time`;
      this.report("E0277", message, plain, variable.span);
      if (value) this.loose.delete(value);
    }
    if (!declared && value && resolve(ty).kind === "never") {
      throw new Unsupported(statement.span, "a let whose value never arrives");
    }
    // rustc says nothing more about a variable whose value it could not type.
    this.variables.set(variable, resolve(ty).kind === "error" ? ERROR : (declared ?? ty));
    if (statement.pattern) this.pattern(statement.pattern, declared ?? ty);
  }

  // let (x, y) = ..., which needs a tuple with as many parts as there are names.
  private pattern({ variables, span }: { variables: Variable[]; span: Span }, whole: Ty): void {
    const ty = resolve(whole);
    const lost = () => variables.forEach((variable) => this.variables.set(variable, ERROR));
    if (ty.kind === "error") return lost();
    if (ty.kind === "open" || ty.kind === "int" || ty.kind === "never") {
      throw new Unsupported(span, "a let with brackets for a value of unknown kind");
    }
    if (ty.kind === "tuple" && ty.items.length === variables.length) {
      variables.forEach((variable, index) =>
        this.variables.set(variable, ty.items[index] ?? ERROR),
      );
      return;
    }
    const names = variables.map(({ name }) => name).join(", ");
    const plain =
      ty.kind === "tuple"
        ? `This value has ${count(ty.items.length, "part")}, but (${names}) takes ${variables.length}. Give one name for each part.`
        : `(${names}) takes a tuple apart, but this value is ${inWords(ty)}.`;
    this.report("E0308", "mismatched types", plain, span);
    lost();
  }

  private if(expr: IfExpr, wanted: Wanted): Ty {
    const { condition: test, then, otherwise, span } = expr;
    const tested = this.check(test, condition("the condition of an if must be"));
    // rustc says no more about an if whose condition it could not type.
    const lost = resolve(tested).kind === "error";
    const before = this.diverges;
    if (!otherwise) {
      const alone = this.ifAlone(then, wanted, span);
      this.diverges = before;
      return lost ? ERROR : alone;
    }
    // A type that nothing has settled yet asks nothing of the two parts, as in rustc.
    const asked = wanted && resolve(wanted.ty).kind !== "open" ? wanted : null;
    const opened = wanted !== null && asked === null;
    this.diverges = false;
    const first = this.check(then, asked);
    const firstDiverges = this.diverges;
    this.diverges = false;
    const second = this.check(otherwise, asked);
    // As in rustc, two parts that both leave early must still give the same kind.
    this.diverges = before || (firstDiverges && this.diverges);
    const result = asked
      ? this.all(asked.ty, first, second)
      : this.either(first, second, lastValue(otherwise));
    if (lost) return ERROR;
    if (wanted && !asked && !coerce(result, wanted.ty)) {
      // The kind was open when the if began, so a line inside it settled it. When the if
      // ends a block, rustc then reports a part of it, by rules we have not copied.
      if (opened && this.openBlockTails.has(expr)) {
        throw new Unsupported(span, "an if and else that settle the kind of value they must give");
      }
      this.mismatch(span, wanted, result);
      return ERROR;
    }
    return result;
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
    const a = resolve(first);
    const b = resolve(second);
    // rustc settles on &, in a way that we do not copy.
    if (a.kind === "ref" && b.kind === "ref" && a.mutable !== b.mutable && unify(a.to, b.to)) {
      throw new Unsupported(span, "an if and else that give & and &mut");
    }
    if (!unify(first, second)) {
      this.report(
        "E0308",
        "`if` and `else` have incompatible types",
        `both parts of an if and else must give the same kind of value. One gives ${inWords(first)} and the other ${inWords(second)}.`,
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
    this.check(block, { ty: UNIT, lead: "the body of a loop must give" });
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
    if (!end && first.kind === "array") {
      // for v in an array goes through its items, by value.
      this.variables.set(variable, first.of);
      this.body(body, false);
      return UNIT;
    }
    if (!end && first.kind === "ref") {
      // Through a reference, each item is one too.
      const list = resolve(first.to);
      if (list.kind !== "array" && list.kind !== "slice") return refuse();
      this.variables.set(variable, { kind: "ref", mutable: first.mutable, to: list.of });
      this.body(body, false);
      return UNIT;
    }
    if (!end && first.kind !== "error") {
      this.notAnIterator(variable, start, first, refuse);
      this.variables.set(variable, { kind: "open", settled: null });
      this.body(body, false);
      return UNIT;
    }
    if (first.kind !== "error" && !isNumber(first)) refuse();
    if (end && first.kind === "error") {
      // rustc wants nothing of the other end, so an if or a block there agrees with itself.
      this.typeOf(end, { ty: ERROR, lead: "" });
    } else if (end) {
      const lead = "both ends of a range must be the same kind. This end must be";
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

  // rustc's E0277 for a for over one number or bool. Its name for an unsettled number
  // is {integer} only straight from a literal, so anything else is left unjudged.
  private notAnIterator(variable: Variable, start: Expr, first: Ty, refuse: () => never): void {
    const kind = first.kind;
    let rust: string;
    if (kind === "bool" || isNumberKind(kind)) rust = kind;
    else if (kind === "int" && start.kind === "number") rust = "{integer}";
    else return refuse();
    const name = variable.name;
    const plain =
      kind === "bool"
        ? `a for loop goes through a range, such as 1..4, but here ${name} would go through ` +
          "true or false. To repeat while something is true, use while."
        : `a for loop goes through a range, such as 1..4, but here ${name} would go through ` +
          "one number. Write the start and the end, with .. between them.";
    this.report("E0277", `\`${rust}\` is not an iterator`, plain, start.span);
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
    // Where a reference is given back, rustc waits to learn what this one is, and may then
    // put a mistake somewhere else.
    if (resolve(wanted.ty).kind === "ref" && resolve(ty).kind === "open") {
      throw new Unsupported(value.span, "a value given back before its kind is known");
    }
    // After a value of the right kind, rustc puts this mistake on the whole function.
    const given = resolve(ty);
    if (this.returnedValue && !passesOn(value) && isChanging(wanted.ty)) {
      if (given.kind === "ref" && !given.mutable) {
        throw new Unsupported(value.span, "a & given back where a &mut was given before");
      }
    }
    const failed = given.kind === "error";
    if (!failed && !passesOn(value) && !this.returnFailed && !coerce(ty, wanted.ty)) {
      this.mismatch(value.span, wanted, ty);
      this.returnFailed = true;
    }
    this.returnFailed ||= failed;
    // rustc lends a &mut on for the first return of a value. A later one that already has
    // the right kind is moved as it is.
    if (sameChanging(ty, wanted.ty)) {
      // A later return of a parameter has the very type of the result, so it just moves.
      // That ends once a later value has been lent on, as the result is then of its type.
      if (this.returnedValue) {
        const parameter =
          value.kind === "name" && value.variable && this.refParameters.has(value.variable);
        // A block or an if lends its own values on, which leaves the result as it was.
        if (parameter) {
          if (!this.lentOn) delete value.reborrow;
        } else if (!passesOn(value)) this.lentOn = true;
      }
      if (!this.returnedValue && value.kind === "if") value.relent = true;
    }
    this.returnedValue = true;
  }

  private startBody(result: Ty, returnLead: string): void {
    this.result = result;
    this.returnLead = returnLead;
    this.returnFailed = false;
    this.returnedValue = false;
    this.lentOn = false;
    this.diverges = false;
    this.loops = [];
  }

  main(body: BlockExpr): void {
    this.startBody(UNIT, "return here must give");
    this.block(body, { ty: UNIT, lead: "the last line of the program must give" });
  }

  functionBody(item: FunctionItem): void {
    const { name, params, result, body } = item;
    const ty = this.resultOf(item);
    this.startBody(ty, `${name} gives back`);
    for (const { variable, annotation } of params) {
      this.variables.set(variable, this.fromRust(annotation.type));
      if (annotation.type.kind === "ref") this.refParameters.add(variable);
    }
    const lead = `${name} says it gives back`;
    // With no last value at all, rustc points at the result type, and we say what to do.
    const empty = result && {
      span: result.span,
      plain: `${lead} ${inWords(ty)}, but its last line gives nothing. Write the value on the last line, with no semicolon.`,
    };
    this.block(body, { ty, lead }, empty ?? undefined);
    // After a return of a value, rustc moves a block that already has the right kind.
    if (this.returnedValue && body.tail?.kind === "block") delete body.tail.relent;
  }

  // Settles what is left open, and writes the types into the tree.
  finish(): void {
    for (const { span } of this.loose) {
      throw new Unsupported(span, "a part of a list with no & before it", "Write & before it.");
    }
    // rustc asks for the type when nothing settles it (E0284), in words we have not
    // copied. We parse only whole numbers.
    for (const { expr, ok, body } of this.parses) {
      const kind = resolve(ok).kind;
      // After another error in the same body rustc does not ask, and the program will
      // not run.
      if (!isNumberKind(kind) && (this.bodyErrors[body] ?? 0) > 0) continue;
      if (!isNumberKind(kind)) {
        const advice = "Write the type, like this: let number: u32 = text.parse().unwrap();";
        throw new Unsupported(expr.span, "parse into this kind of value", advice);
      }
      expr.parsed = { kind };
    }
    for (const { span, ty } of this.negations) {
      if (isUnsigned(ty)) throw new Unsupported(span, "a negative number");
    }
    // The type of what a & points to may have been settled only later.
    for (const { ty, span } of this.lent) {
      if (resolve(ty).kind === "ref") throw new Unsupported(span, "a reference to a reference");
    }
    // rustc asks for the type to be written. We have not checked when it says so.
    for (const variable of this.untyped) {
      const ty = this.variables.get(variable);
      if (ty && resolve(ty).kind === "open") {
        const advice = `Write its type, like this: let ${variable.name}: u32;`;
        throw new Unsupported(variable.span, "a value whose kind cannot be told", advice);
      }
    }
    // A tuple or an array holds only numbers and bools here, so that it is Copy.
    for (const [expr, ty] of this.expressions) {
      if (!holdsOnlyCopies(ty)) {
        const advice = "Here a tuple or an array holds only numbers and true or false.";
        throw new Unsupported(expr.span, "a tuple or an array of these", advice);
      }
    }
    for (const [variable, ty] of this.variables) variable.type = written(ty);
    for (const [expr, ty] of this.expressions) expr.type = written(ty);
  }
}

export type Checked = {
  errors: Diagnostic[]; // in rustc's order: the main program, then each function
  tooBig: Diagnostic[]; // shown only when there is nothing else to report
  failed: Set<BlockExpr>; // the bodies that rustc takes no further
};

export function typecheck(program: Program, cloneable: string[] = []): Checked {
  const checker = new Checker(cloneable);
  const failed = new Set<BlockExpr>();
  const judge = (body: BlockExpr, check: () => void) => {
    const before = checker.errors.length;
    checker.tainted = false;
    check();
    checker.bodyErrors[checker.bodyIndex] = checker.errors.length - before;
    checker.bodyIndex += 1;
    if (checker.errors.length > before || checker.tainted) failed.add(body);
  };
  judge(program.body, () => checker.main(program.body));
  for (const item of program.functions) judge(item.body, () => checker.functionBody(item));
  checker.finish();
  return { errors: checker.errors, tooBig: numbersTooBig(checker.literals), failed };
}
