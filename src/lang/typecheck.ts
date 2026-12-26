// Gives every expression and variable its type, as rustc would, and reports values of
// the wrong kind or number. Where rustc would say something we have not checked, the
// program is unsupported.
import {
  forEachChild,
  type AssignExpr,
  type BinaryExpr,
  type BlockExpr,
  type BorrowExpr,
  type CallExpr,
  type ArrayExpr,
  type CastExpr,
  type Expr,
  type FieldExpr,
  type IndexExpr,
  type SetExpr,
  type SliceExpr,
  type DerefExpr,
  type TupleExpr,
  type MethodExpr,
  type PathExpr,
  type ForExpr,
  type FunctionItem,
  type IfExpr,
  type JumpExpr,
  type LoopExpr,
  type MemberExpr,
  type NameExpr,
  type NumberExpr,
  type Program,
  type ReturnExpr,
  type SomeExpr,
  type Statement,
  type StructExpr,
  type StructItem,
  type Target,
  type UnaryExpr,
  type TypeNode,
  type Variable,
} from "./ast";
import { alikeNames, lacksLifetime, undeclaredIn, wrongLifetimes } from "./check";
import { method, METHODS, type Method } from "./methods";
import { ON_UNSETTLED_NUMBER, rustHasMethod, type Has } from "./method-names";
import { count, list, wants } from "./commands";
import {
  becomesSlice,
  behindShared,
  BOOL,
  coerce,
  ERROR,
  hasOpen,
  holdsError,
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
  spoil,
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
import { typeLet, typeMatch, type MatchChecker } from "./match";
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";
import { aOrAn, entry, holdsRef } from "./values";

// What a place wants. lead starts a sentence that the type ends.
type Wanted = { ty: Ty; lead: string } | null;

const condition = (lead: string): Wanted => ({ ty: BOOL, lead });

// Where rustc points when a block should give a value and gives none, and what to say
// if the usual words will not do.
type Empty = { span: Span; plain?: string };

type Loop = { isLoop: boolean; broken: boolean; wanted: Wanted; reported: boolean };

// What an error in an argument or a result needs to know about a function.
type Called = { signature: CommandSignature; params: Ty[]; result: Ty; lost?: boolean };

// The span rustc marks in the else of an if whose two parts differ: its last value, or
// its last instruction.
function lastValue(expr: Expr): Span {
  if (expr.kind !== "block") return expr.span;
  if (expr.tail) return lastValue(expr.tail);
  const last = expr.statements.at(-1);
  if (!last) return expr.braces;
  return last.kind === "expr" ? last.expr.span : last.span;
}

const holds = (expr: Expr, kinds: Expr["kind"][]): boolean => {
  let found = kinds.includes(expr.kind);
  forEachChild(expr, (child) => (found ||= holds(child, kinds)));
  return found;
};

const isUnsized = (ty: Ty) => ["str", "slice"].includes(resolve(ty).kind);

// Whether something is kept by value that has no size of its own.
function holdsUnsized(ty: Ty): boolean {
  const found = resolve(ty);
  const kept = "of" in found ? [found.of] : found.kind === "tuple" ? found.items : [];
  return kept.some((part) => isUnsized(part) || holdsUnsized(part));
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
  if (from.kind === "option" && to.kind !== "option" && alike(from.of, to)) {
    const name = expr.kind === "name" ? expr.name : "It";
    return ` ${name} may be None. Take the value out with match, or with if let Some(...).`;
  }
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

const open = (): Ty => ({ kind: "open", settled: null });

// What methods.ts and method-names.ts call the kind of a value.
function hasOf(ty: Ty): { on: Method["on"][number] | null; list: boolean; rust: Has } {
  const { kind } = resolve(ty);
  const list = kind === "vec" || kind === "array" || kind === "slice";
  if (kind === "String" || kind === "str") {
    return { on: "text", list, rust: kind === "String" ? "String" : "other" };
  }
  if (kind === "vec" || kind === "option") return { on: kind, list, rust: kind };
  if (kind === "named") return { on: null, list, rust: "struct" };
  if (kind === "result") return { on: "result", list, rust: "other" };
  const number = kind === "bool" || kind === "int" || isNumberKind(kind);
  return { on: null, list, rust: number ? "number" : "other" };
}

const methodsFor = ({ on, list }: ReturnType<typeof hasOf>) =>
  METHODS.filter((one) => one.on.some((kind) => kind === on || (kind === "list" && list)));

// How a value is lent, for method-names.ts.
const lentAs = (ty: Ty) => (ty.kind === "ref" ? (ty.mutable ? "&mut" : "&") : null);

// Other languages' names for the methods here.
const LIST_SLIPS = { add: "push", append: "push", length: "len", size: "len", count: "len" };
const SLIPS: Partial<Record<Ty["kind"], Record<string, string>>> = {
  vec: LIST_SLIPS,
  array: LIST_SLIPS,
  String: { length: "len", size: "len", strip: "trim", append: "push_str", add: "push_str" },
  option: { exists: "is_some", is_empty: "is_none", get: "unwrap", value: "unwrap" },
};

const SUM_WORDS: Record<string, (a: string, b: string, assign: boolean) => string> = {
  "+": (a, b, assign) => `cannot add${assign ? "-assign" : ""} \`${b}\` to \`${a}\``,
  "-": (a, b, assign) => `cannot subtract${assign ? "-assign" : ""} \`${b}\` from \`${a}\``,
  "*": (a, b, assign) => `cannot multiply${assign ? "-assign" : ""} \`${a}\` by \`${b}\``,
  "/": (a, b, assign) => `cannot divide${assign ? "-assign" : ""} \`${a}\` by \`${b}\``,
  "%": (a, b, assign) =>
    `cannot calculate ${assign ? "and assign " : ""}the remainder of \`${a}\` divided by \`${b}\``,
};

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
  if (found.kind === "array") return part(found.of);
  // A slice is only seen behind a &, and may be a part of a Vec.
  if (found.kind === "vec" || found.kind === "option" || found.kind === "slice") {
    return holdsOnlyCopies(found.of);
  }
  if (found.kind === "ref") return holdsOnlyCopies(found.to);
  return true;
}

// Whether a type keeps a reference where the checks for lending do not follow it.
function keepsRef(ty: Ty): boolean {
  const found = resolve(ty);
  if (found.kind === "vec") return resolve(found.of).kind === "ref" || keepsRef(found.of);
  if (found.kind === "option") {
    const of = resolve(found.of);
    return of.kind === "ref"
      ? of.mutable || keepsRef(of)
      : of.kind === "option"
        ? holdsAny(of)
        : keepsRef(of);
  }
  return found.kind === "ref" && holdsAny(found.to);
}
const holdsAny = (ty: Ty): boolean => {
  const found = resolve(ty);
  return found.kind === "ref" || ("of" in found && holdsAny(found.of));
};

// These pass what is wanted of them down to the values inside them.
const passesOn = (expr: Expr) =>
  expr.kind === "block" || expr.kind === "if" || expr.kind === "loop";

const isChanging = (ty: Ty) => {
  const found = resolve(ty);
  return found.kind === "ref" && found.mutable;
};
const sameChanging = (first: Ty, second: Ty) => isChanging(first) && isChanging(second);

const ONLY_COPIES = "Here a tuple or an array holds only numbers and true or false.";

class Checker {
  // cloneable: the command types that have .clone().
  constructor(
    private readonly program: Program,
    private readonly cloneable: string[],
  ) {
    for (const item of program.structs) this.structs.set(item.name, item);
  }

  private readonly structs = new Map<string, StructItem>();
  private lets: { variable: Variable; ty: Ty }[] = []; // of the body being checked
  private neverGiven = false; // whether a value that never arrives was put in an open type
  private indexedOpen = false; // whether an item was read before its type was known
  private firstExpression = 0; // of the body being checked, among the expressions

  readonly errors: Diagnostic[] = [];
  readonly literals: Literal[] = [];
  private readonly variables = new Map<Variable, Ty>();
  // Ifs that end a block whose kind was open when it began. See if().
  private readonly openBlockTails = new Set<IfExpr>();
  // Made by a let with no value and no type, so that later lines must tell their type.
  private readonly untyped: Variable[] = [];
  // Variables whose type later lines had to fill in.
  private readonly filledLater: Variable[] = [];
  private readonly lent: { ty: Ty; span: Span }[] = []; // what each & points to
  // Set when the body calls a function that rustc could not give a type, after which it
  // does not check the body for ownership.
  tainted = false;
  private readonly expressions: [Expr, Ty][] = [];
  private negations: { span: Span; ty: Ty }[] = [];
  // Such an E0277 that rustc may not have said yet, and how many errors there were then.
  private waiting: { span: Span; what: string; found: number } | null = null;
  private parses: { expr: MethodExpr; ok: Ty; body: number }[] = [];
  // Which body is being checked, and how many errors each body has, for parse.
  bodyIndex = 0;
  readonly bodyErrors: number[] = [];
  // The kinds of the variables of a for that goes over something it cannot.
  private readonly unknown = new Set<Ty>();
  // The names that a pattern took out of a value with a mistake in it, each with its first use.
  private readonly taken = new Map<Variable, Expr | null>();
  readonly late: Diagnostic[] = []; // errors that rustc gives after all others
  // Slices with no & before them, until something says what is wrong there.
  private readonly loose = new Set<Expr>();
  // Sums with a reference to a number that is not settled. rustc knows less of these.
  private readonly pending = new Set<Ty>();
  // The Options that were compared, to look at again once their types are settled.
  private readonly paramRefs = new Map<Variable, NonNullable<TypeNode["refs"]>>();
  private readonly compared: { ty: Ty; span: Span }[] = [];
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
    if (type.kind === "named") {
      // check.ts has reported a type that is not there.
      return this.program.types.includes(type.name) ? { kind: "named", name: type.name } : ERROR;
    }
    if (type.kind === "vec" || type.kind === "option") {
      const of = this.fromRust(type.of, at);
      return of.kind === "error" ? ERROR : { kind: type.kind, of };
    }
    if (type.kind === "ref") {
      const to = this.fromRust(type.to, at);
      return to.kind === "error" ? ERROR : { kind: "ref", mutable: type.mutable, to };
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
    return { kind: "result", ok: this.fromRust((type as { ok: RustType }).ok) };
  }

  // Checks an expression. When something is wanted of it, says if it does not fit.
  // A block, if or loop whose value does not fit gives an error, as in rustc, so that
  // nothing more is said about it.
  check(expr: Expr, wanted: Wanted): Ty {
    const ty = this.typeOf(expr, wanted);
    if (wanted && !passesOn(expr) && !coerce(ty, wanted.ty)) {
      this.loose.delete(expr);
      const base = `${wanted.lead} ${inWords(wanted.ty)}, but this is ${inWords(ty)}.`;
      const sum = expr.kind === "binary" && this.errors.at(-1)?.span === expr.sign;
      if (sum) throw new Unsupported(expr.span, "a sum with these kinds of value");
      this.mismatch(expr.span, wanted, ty, base + textAdvice(expr, ty, wanted.ty));
    }
    return ty;
  }

  // When the left side has no such sign at all, rustc also says that the if and else of a
  // while inside the right side do not match. We have not copied when it does.
  private refuseWhile(expr: Expr, before: number): void {
    if (expr.kind !== "binary" && expr.kind !== "assign" && expr.kind !== "set") return;
    const right = expr.kind === "binary" ? expr.right : expr.value;
    const noSign = this.errors
      .slice(before)
      .some(({ code }) => code === "E0368" || code === "E0369");
    if (noSign && holds(right, ["while"])) {
      throw new Unsupported(right.span, "a while after a sign that this value does not have");
    }
  }

  private typeOf(expr: Expr, wanted: Wanted): Ty {
    const before = this.errors.length;
    const found = this.compute(expr, wanted);
    // Where nothing is wanted of a value with an error inside it, rustc takes the whole to be
    // an error. A tuple is left, as rustc still knows each of its other parts.
    const lost = !wanted && resolve(found).kind !== "tuple" && holdsError(found);
    const ty = lost ? ERROR : found;
    this.refuseWhile(expr, before);
    if (wanted && resolve(wanted.ty).kind === "error") spoil(ty);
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
        return expr.owner === "Vec" ? this.newVec(expr) : this.path(expr);
      case "some":
        return this.some(expr, wanted);
      case "none": {
        const asked = wanted && resolve(wanted.ty);
        return { kind: "option", of: asked?.kind === "option" ? asked.of : open() };
      }
      case "struct":
        return this.struct(expr);
      case "member":
        return this.member(expr);
      case "let":
        return typeLet(this.matchChecker(), expr);
      case "method":
        return this.method(expr);
      case "unit":
        return UNIT;
      case "name":
        if (expr.variable) this.useTaken(expr.variable, expr);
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
        this.refuseTakenPart(expr.value);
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

  private matchChecker(): MatchChecker {
    return {
      error: (error) => void this.errors.push(error),
      typeOf: (expr: Expr, wanted: Wanted) => this.typeOf(expr, wanted),
      report: (code: string, message: string, plain: string, span: Span) =>
        this.report(code, message, plain, span),
      mismatch: (span: Span, wanted: NonNullable<Wanted>, actual: Ty) =>
        this.mismatch(span, wanted, actual),
      bind: (variable: Variable, ty: Ty) => void this.variables.set(variable, ty),
      take: (variables: Variable[]) => this.take(variables),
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

  // The player's method of this name, for a value of this type.
  private ownMethod(ty: Ty, { name, nameSpan }: MethodExpr): FunctionItem | undefined {
    if (ty.kind !== "named") return undefined;
    const [item, other] = this.program.functions.filter(
      (one) => one.owner === ty.name && one.name === name,
    );
    if (other) throw new Unsupported(nameSpan, `two methods called ${name}`);
    return item;
  }

  private method(expr: MethodExpr): Ty {
    const { receiver, name, args, span, nameSpan } = expr;
    const ty = resolve(this.typeOf(receiver, null));
    this.sayWaiting();
    this.loose.delete(receiver);
    if (holdsError(ty)) {
      for (const arg of args) this.typeOf(arg, null);
      return ERROR;
    }
    const inner = ty.kind === "ref" ? resolve(ty.to) : ty;
    const item = this.ownMethod(inner, expr);
    if (item) {
      if (!item.takes) return this.noMethod(expr, ty);
      expr.item = item;
      expr.takes = item.takes;
      const { signature, params, result, lost } = this.called({ kind: "function", item }, span);
      const rest = { ...signature, params: signature.params.slice(1) };
      this.arguments(args, params.slice(1), rest, { what: "method", name, nameSpan, lost });
      return result;
    }
    const found = method(name);
    const has = hasOf(inner);
    if (!found?.on.some((on) => on === "any" || on === has.on || (on === "list" && has.list))) {
      return this.unknownMethod(expr, ty);
    }
    if (name === "clone") return this.clone(expr, ty);
    expr.takes = found.receiver;
    if (found.receiver === "mutRef" && inner.kind === "str") {
      throw new Unsupported(span, `.${name}() on ${inWords(ty)}`);
    }
    const of = "of" in inner ? inner.of : ERROR;
    const params = found.params.map((param): Ty =>
      param === "T" ? of : param === "usize" ? USIZE : STR,
    );
    if (name === "get" && args.length === 1 && args[0]) {
      const at = resolve(this.typeOf(args[0], null));
      // With an index that it could not type, rustc says no more of what get gives.
      if (at.kind === "error") return ERROR;
      this.indexBy(args[0], of, "list", true, at);
    } else {
      const signature: CommandSignature = {
        name,
        params: found.params.map(() => ({ name: "its value", type: { kind: "unit" } })),
        result: { kind: "unit" },
      };
      this.arguments(args, params, signature, { what: "method", name, nameSpan });
    }
    switch (found.result) {
      case "Result": {
        // What parse gives is settled by what is wanted of it, or by parse::<u32>().
        const ok: Ty = expr.turbofish ? this.fromRust(expr.turbofish.type) : open();
        this.parses.push({ expr, ok, body: this.bodyIndex });
        return { kind: "result", ok };
      }
      case "T":
        return inner.kind === "result" ? inner.ok : of;
      case "Option<T>":
        return { kind: "option", of };
      case "Option<&T>": {
        // With no index, or two, rustc cannot tell what get gives.
        const to = name === "get" && args.length !== 1 ? open() : of;
        this.lent.push({ ty: to, span });
        return { kind: "option", of: { kind: "ref", mutable: false, to } };
      }
      case "same":
        return ty;
      case "bool":
        return BOOL;
      default:
        return { usize: USIZE, "&str": STR, String: STRING, unit: UNIT }[found.result];
    }
  }

  // Whether rustc can make a second value like one of this type.
  private canClone(ty: Ty): boolean {
    const found = resolve(ty);
    if (found.kind === "named") return this.cloneable.includes(found.name);
    if (found.kind === "ref") return !found.mutable;
    return "of" in found ? this.canClone(found.of) : true;
  }

  // .clone(), which makes a second value of the same kind, where the kind allows it.
  private clone(expr: MethodExpr, ty: Ty): Ty {
    const { args, name, nameSpan, span } = expr;
    expr.takes = "ref";
    const lent = ty.kind === "ref";
    const inner = lent ? resolve(ty.to) : ty;
    const signature: CommandSignature = { name, params: [], result: { kind: "unit" } };
    const count = () => this.arguments(args, [], signature, { what: "method", name, nameSpan });
    if (["open", "never", "slice", "unit", "result"].includes(inner.kind) || hasOpen(inner)) {
      throw new Unsupported(span, `.clone() on ${inWords(ty)}`);
    }
    if (!this.canClone(inner)) {
      if (lent) {
        // rustc then makes a second reference.
        if (ty.mutable || inner.kind !== "named") {
          throw new Unsupported(span, `.clone() on ${inWords(ty)}`);
        }
        count();
        return ty;
      }
      if (inner.kind === "named") return this.noMethod(expr, ty);
      for (const arg of args) this.typeOf(arg, null);
      const what = inner.kind === "vec" ? "struct" : "enum";
      const message = `the method \`clone\` exists for ${what} \`${inMessage(inner)}\`, but its trait bounds were not satisfied`;
      const plain = `${inWords(inner)}, cannot be cloned, as what it holds cannot be. It can move, or be lent with &.`;
      this.report(
        "E0599",
        message,
        `${plain.slice(0, 1).toLowerCase()}${plain.slice(1)}`,
        nameSpan,
      );
      return ERROR;
    }
    if (inner.kind === "option" && resolve(inner.of).kind === "ref") {
      throw new Unsupported(span, `.clone() on ${inWords(ty)}`);
    }
    count();
    return inner.kind === "str" ? ty : inner;
  }

  // The type of a value as rustc writes it. A parameter itself keeps the names of the
  // lifetimes that were written for it, and what is made from it does not.
  private typeWritten(expr: Expr, ty: Ty): string {
    const refs =
      expr.kind === "name" && expr.variable ? this.paramRefs.get(expr.variable) : undefined;
    let at = 0;
    return inMessage(ty).replace(/&/g, () => {
      const lifetime = refs?.[at++]?.lifetime;
      return lifetime ? `&${lifetime} ` : "&";
    });
  }

  // rustc's E0599 for a method that a type does not have.
  private noMethod({ receiver, name, nameSpan, args }: MethodExpr, ty: Ty): Ty {
    // It names the lifetime of text that is written in the program.
    if (receiver.kind === "string") throw new Unsupported(nameSpan, `the method ${name}`);
    const inner = ty.kind === "ref" ? resolve(ty.to) : ty;
    if (inner.kind === "int") {
      if (ty.kind === "int" && ON_UNSETTLED_NUMBER.ambiguous.has(name)) {
        for (const arg of args) this.typeOf(arg, null);
        const plain = `this is a number, and a number has no ${name} that you can use here.`;
        const message = `can't call method \`${name}\` on ambiguous numeric type \`{integer}\``;
        this.report("E0689", message, plain, nameSpan);
        return ERROR;
      }
      if (!ON_UNSETTLED_NUMBER.missing.has(name)) {
        throw new Unsupported(nameSpan, `the method ${name}`);
      }
    }
    const found = ty.kind === "option" ? "Option<T>" : this.typeWritten(receiver, ty);
    const kinds: Record<string, string> = {
      named: "struct",
      vec: "struct",
      String: "struct",
      option: "enum",
      ref: ty.kind === "ref" && ty.mutable ? "mutable reference" : "reference",
      unit: "unit type",
      array: "array",
      tuple: "tuple",
    };
    const message = `no method named \`${name}\` found for ${kinds[ty.kind] ?? "type"} \`${found}\` in the current scope`;
    this.report("E0599", message, this.noMethodWords(inner, name), nameSpan);
    for (const arg of args) this.typeOf(arg, null);
    return ERROR;
  }

  private noMethodWords(ty: Ty, name: string): string {
    const isStruct = ty.kind === "named" && this.structs.has(ty.name);
    const what = ty.kind === "bool" ? "a bool" : inWords(ty);
    if (name === "clone") {
      return `${what} cannot be cloned. There is only one of it, so it can move, or be lent with &.`;
    }
    const own = this.program.functions.filter(
      (item) => ty.kind === "named" && item.owner === ty.name && item.takes,
    );
    const names =
      ty.kind === "named" ? own.map((item) => item.name) : methodsFor(hasOf(ty)).map((m) => m.name);
    const field = isStruct && this.structs.get(ty.name)?.fields.some((one) => one.name === name);
    if (field)
      return `${name} is a field of ${ty.name}, not a method. Read it with no brackets after it.`;
    const same = this.program.functions.some(
      (item) => ty.kind === "named" && item.owner === ty.name && item.name === name,
    );
    if (same && ty.kind === "named") {
      return `${name} does not take self, so it is not called on a value. Write ${ty.name}::${name}(...).`;
    }
    const slip = entry(SLIPS[ty.kind] ?? {}, name) ?? names.find((one) => alikeNames(one, name));
    if (slip) return `${what} has no method called ${name}. Did you mean ${slip}?`;
    if (isStruct) {
      return `${what} has no method called ${name}. ${names.length > 0 ? `It has ${list(names)}.` : `Write one in impl ${ty.name} { ... }.`}`;
    }
    if (ty.kind === "named") {
      return `${what} has no method called ${name}. Give it to a function in brackets, like this: ${name}(...).`;
    }
    const known = names.length > 0 ? ` Here you can use ${list(names)}.` : "";
    return `${what} has no method called ${name}.${known}`;
  }

  private unknownMethod(expr: MethodExpr, ty: Ty): Ty {
    const { name, nameSpan } = expr;
    const inner = ty.kind === "ref" ? resolve(ty.to) : ty;
    const { rust } = hasOf(inner);
    const known = !["open", "never", "result", "slice"].includes(inner.kind);
    // On a value that is lent, rustc also looks at the methods of the reference.
    if (known && !rustHasMethod(rust, name, lentAs(ty))) {
      return this.noMethod(expr, ty);
    }
    const names = inner.kind === "named" ? [] : methodsFor(hasOf(inner)).map((one) => one.name);
    const advice = names.length > 0 ? `Here, the methods are ${list(names)}.` : undefined;
    throw new Unsupported(nameSpan, `the method ${name}`, advice);
  }

  // Vec::new(), String::new() and String::from(...).
  private newVec({ args, nameSpan }: PathExpr): Ty {
    const signature: CommandSignature = { name: "Vec::new", params: [], result: { kind: "unit" } };
    this.arguments(args, [], signature, { what: "function", name: "Vec::new", nameSpan });
    return { kind: "vec", of: open() };
  }

  // Some(value), which rustc sees as a call that takes one value.
  private some({ args, nameSpan }: SomeExpr, wanted: Wanted): Ty {
    args.forEach((arg) => this.refuseTakenPart(arg));
    const asked = wanted && resolve(wanted.ty);
    const of = asked?.kind === "option" ? asked.of : open();
    const signature: CommandSignature = {
      name: "Some",
      params: [{ name: "its value", type: { kind: "unit" } }],
      result: { kind: "unit" },
    };
    this.arguments(args, [of], signature, { what: "enum variant", name: "Some", nameSpan });
    return { kind: "option", of };
  }

  // Ship { fuel: 90 }, with every field given once.
  private struct({ name, nameSpan, fields, lost, cutShort }: StructExpr): Ty {
    const item = this.structs.get(name);
    if (!item) {
      for (const { value } of fields) this.typeOf(value, null);
      return ERROR;
    }
    const before = this.errors.length;
    const given = new Set<string>();
    let failed = false;
    for (const field of fields) {
      const index = item.fields.findIndex((one) => one.name === field.name);
      const known = item.fields[index];
      const twice = given.has(field.name);
      if (!known) {
        const message = `struct \`${name}\` has no field named \`${field.name}\``;
        // Of a struct with a fn in it, rustc knows only the fields before the fn, and
        // says nothing of any other.
        if (item.broken) this.tainted = true;
        else this.report("E0560", message, this.noField(name, field.name, item), field.span);
      } else if (twice) {
        const plain = `${field.name} is given a value twice here. Give each field one value.`;
        this.report("E0062", `field \`${field.name}\` specified more than once`, plain, field.span);
      }
      if (!known || twice) {
        failed = true;
        this.typeOf(field.value, null);
        continue;
      }
      given.add(field.name);
      field.index = index;
      const ty = this.fromRust(known.type.type);
      if (holdsError(ty)) this.tainted = true;
      this.check(field.value, { ty, lead: `${field.name} holds` });
    }
    // rustc still looks at the name of a field whose value it dropped.
    for (const field of lost) {
      const known = item.fields.some((one) => one.name === field.name);
      if (!known) {
        const message = `struct \`${name}\` has no field named \`${field.name}\``;
        this.report("E0560", message, this.noField(name, field.name, item), field.span);
      } else if (given.has(field.name)) {
        const plain = `${field.name} is given a value twice here. Give each field one value.`;
        this.report("E0062", `field \`${field.name}\` specified more than once`, plain, field.span);
      }
    }
    const missing = item.fields.map((field) => field.name).filter((one) => !given.has(one));
    if (missing.length > 0 && !failed && !cutShort) {
      // rustc then keeps a wrong kind of value in the last field for the very end.
      const last = fields.at(-1)?.value;
      const wrong = this.errors.length > before ? this.errors.at(-1) : undefined;
      // Not of curly brackets or a for, whose kind it has said at once.
      const atOnce = last && (passesOn(last) || last.kind === "for");
      if (last && wrong?.span === last.span && !atOnce) this.late.push(...this.errors.splice(-1));
      else if (last && wrong && wrong.span !== last.span && passesOn(last)) {
        throw new Unsupported(nameSpan, "a missing field beside a value of the wrong kind");
      }
      const shown = [...missing]
        .sort()
        .slice(0, 3)
        .map((one) => `\`${one}\``);
      const more = missing.length - shown.length;
      if (more > 0) shown.push(`${more} other ${more === 1 ? "field" : "fields"}`);
      const message = `missing ${missing.length === 1 ? "field" : "fields"} ${list(shown)} in initializer of \`${name}\``;
      const plain = `${aOrAn(name)} needs a value for every field. This one has none for ${list(missing)}.`;
      this.report("E0063", message, plain, nameSpan);
    }
    return { kind: "named", name };
  }

  private noField(name: string, field: string, { fields }: StructItem): string {
    const names = fields.map((one) => one.name);
    const meant = names.find((one) => alikeNames(one, field));
    if (meant) return `${aOrAn(name)} has no field called ${field}. Did you mean ${meant}?`;
    const has = names.length > 0 ? `Its fields are ${list(names)}.` : "It has no fields.";
    return `${aOrAn(name)} has no field called ${field}. ${has}`;
  }

  // value.name, a field of a struct.
  private member(expr: MemberExpr): Ty {
    const { value, name, nameSpan } = expr;
    const ty = resolve(this.typeOf(value, null));
    this.loose.delete(value);
    if (ty.kind === "error" || (holdsError(ty) && ty.kind === "tuple")) return ERROR;
    const inner = ty.kind === "ref" ? resolve(ty.to) : ty;
    const item = inner.kind === "named" ? this.structs.get(inner.name) : undefined;
    if (item?.broken) {
      // rustc then leaves the ownership in this body alone.
      this.tainted = true;
      return ERROR;
    }
    const index = item?.fields.findIndex((field) => field.name === name) ?? -1;
    const field = item?.fields[index];
    if (field) {
      expr.index = index;
      const found = this.fromRust(field.type.type);
      // A field of a type that is not there ends rustc's look at ownership here.
      if (holdsError(found)) this.tainted = true;
      return found;
    }
    const refuse = (): never => {
      throw new Unsupported(nameSpan, `.${name} on ${inWords(ty)}`);
    };
    if (value.kind === "string" || ["open", "never", "result", "slice"].includes(inner.kind))
      refuse();
    const { rust } = hasOf(inner);
    const type = this.typeWritten(value, ty);
    const own = this.program.functions.find(
      (one) => inner.kind === "named" && one.owner === inner.name && one.name === name,
    );
    if (own && !own.takes) refuse();
    if (inner.kind === "vec" && name === "len") {
      const plain = "len is a method, so it needs brackets after it. Write .len().";
      this.report("E0616", "field `len` of struct `Vec` is private", plain, nameSpan);
      return ERROR;
    }
    const has = own ?? rustHasMethod(rust, name, lentAs(ty));
    if (has) {
      if (!own && (inner.kind === "named" || !method(name))) refuse();
      const plain = `${name} is a method, so it needs brackets after it. Write .${name}(...).`;
      this.report(
        "E0615",
        `attempted to take value of method \`${name}\` on type \`${type}\``,
        plain,
        nameSpan,
      );
      return ERROR;
    }
    if (isPlainCopy(ty)) {
      const message = `\`${type}\` is a primitive type and therefore doesn't have fields`;
      const plain = `this is ${inWords(ty)}, and only a struct has fields. Take .${name} away.`;
      this.report("E0610", message, plain, nameSpan);
      return ERROR;
    }
    const plain = item
      ? this.noField(item.name, name, item)
      : `${inWords(inner)} has no field called ${name}.`;
    this.report("E0609", `no field \`${name}\` on type \`${type}\``, plain, nameSpan);
    return ERROR;
  }

  // A tuple. Where a tuple of the same size is wanted, rustc checks each part.
  private tuple({ items }: TupleExpr, wanted: Wanted): Ty {
    items.forEach((item) => this.refuseTakenPart(item));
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
    items.forEach((item) => this.refuseTakenPart(item));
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
    if (ty.kind === "String") {
      if (operator !== "+=" || !coerce(by, STR)) {
        throw new Unsupported(span, `${operator} with these kinds of value`);
      }
      throw new Unsupported(span, "+= on a String", "Use push_str to add to the end of it.");
    }
    if (ty.kind === "ref" && isPlainCopy(ty.to) && isPlainCopy(by)) {
      const name = place.kind === "name" ? place.name : "this";
      const plain = `${name} is a reference to a number, and ${operator} works on the number itself. Write *${name} ${operator} ...`;
      const message = `binary assignment operation \`${operator}\` cannot be applied to type \`${this.typeWritten(place, ty)}\``;
      this.report("E0368", message, plain, span);
      return ERROR;
    }
    if (ty.kind === "ref") throw new Unsupported(span, "a sum with these kinds of value");
    this.sum(target, by, expr);
    return UNIT;
  }

  // Says that a list cannot be read by a value of this kind.
  private badIndex(list: Ty, index: string, plain: string, span: Span): void {
    const message = `the type \`[${inMessage(list)}]\` cannot be indexed by \`${index}\``;
    this.report("E0277", message, plain, span);
  }

  // The items of an array or a slice, or of one that a reference refers to.
  private listOf(value: Expr): { of: Ty; isVec: boolean } | "error" {
    const ty = resolve(this.typeOf(value, null));
    if (ty.kind === "error") return "error";
    const list = ty.kind === "ref" ? resolve(ty.to) : ty;
    if (list.kind === "array" || list.kind === "slice" || list.kind === "vec") {
      this.loose.delete(value);
      return { of: list.of, isVec: list.kind === "vec" };
    }
    throw new Unsupported(value.span, `[] on ${inWords(ty)}`);
  }

  private index({ value, index }: IndexExpr): Ty {
    const name = value.kind === "name" ? value.name : "list";
    const list = this.listOf(value);
    if (list === "error") {
      this.typeOf(index, null);
      return ERROR;
    }
    const { isVec } = list;
    this.indexedOpen ||= hasOpen(list.of);
    if (index.kind === "unary" && index.operator === "-" && index.operand.kind === "number") {
      return this.negativeIndex(value, index, name);
    }
    // To rustc, an index of a Vec is a call, which then has no result.
    return this.indexBy(index, list.of, name, isVec) || !isVec ? list.of : ERROR;
  }

  // rustc has an error with no code for a list[-1], as Python has it.
  private negativeIndex(value: Expr, index: Expr, name: string): Ty {
    const [, ty] = this.expressions.filter(([expr]) => expr === value).at(-1) ?? [];
    const lent = resolve(ty ?? ERROR);
    const list = lent.kind === "ref" ? lent.to : lent;
    const message = `negative integers cannot be used to index on a \`${inMessage(list)}\``;
    const plain = `Rust counts from 0 and has no negative index. The last item is ${name}[${name}.len() - 1].`;
    this.errors.push({ code: null, message, plain, span: index.span, related: [] });
    return ERROR;
  }

  // The number that a list is read by. any: rustc says the same of any other kind of value.
  private indexBy(index: Expr, of: Ty, name: string, any: boolean, found?: Ty): boolean {
    const at = found ?? resolve(this.typeOf(index, null));
    if (at.kind === "error" || at.kind === "usize" || this.unknown.has(at)) return true;
    if (at.kind === "int") return unify(at, USIZE);
    if (isNumberKind(at.kind)) {
      // rustc's E0277. It names the items as it knows them at this point.
      const how = index.kind === "name" ? index.name : "i";
      const plain = `A list is read by a usize, but this index is ${inWords(at)}. Make it a usize, like this: ${name}[${how} as usize].`;
      this.badIndex(of, at.kind, plain, index.span);
      return false;
    }
    if (!any || at.kind === "open" || at.kind === "never") {
      throw new Unsupported(index.span, `an index that is ${inWords(at)}`);
    }
    const plain = `A list is read by the number of an item, counted from 0, but this is ${inWords(at)}.`;
    this.badIndex(of, inMessage(at), plain, index.span);
    return false;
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
    // rustc says no more about what comes of a value that it could not type.
    if (ty.kind === "error") return ERROR;
    if (!isNumber(ty)) throw new Unsupported(span, "as with a value that is not a whole number");
    return target;
  }

  private unary({ operator, operand, span }: UnaryExpr, wanted: Wanted): Ty {
    // rustc passes what is wanted on through - and !, so that an if or a block inside
    // reports its own values.
    const asked = wanted && resolve(wanted.ty);
    // It does not tell an Option or a Vec what it holds, so their names stay Option<_>.
    const list = operand.kind === "path" && operand.owner === "Vec";
    const holder = list || operand.kind === "none" || operand.kind === "some";
    const given = resolve(this.typeOf(operand, holder ? null : wanted));
    // rustc gives a written number the kind that is wanted.
    if (operand.kind === "number" && given.kind === "int" && asked && isNumberKind(asked.kind)) {
      if (operator === "-" && isUnsigned(asked)) unify(given, asked);
    }
    const ty = behindShared(given);
    if (ty.kind === "error") return ty;
    if (this.pending.has(ty) || (given !== ty && ty.kind === "int")) {
      throw new Unsupported(span, `${operator} before a number whose kind is not settled`);
    }
    if (operator === "!") {
      if (ty.kind === "bool" || isNumber(ty)) return ty;
    }
    const sign = { start: span.start, end: span.start + 1, line: span.line };
    if (operator === "!" || !isNumber(ty) || isUnsigned(ty)) {
      const plainKind = ["String", "named", "vec", "option", "bool"].includes(ty.kind);
      if ((!plainKind && !isUnsigned(ty)) || given.kind === "ref" || hasOpen(ty)) {
        const what = operator === "!" ? "! before this kind of value" : "a negative number";
        throw new Unsupported(sign, what);
      }
      const message = `cannot apply unary operator \`${operator}\` to type \`${inMessage(ty)}\``;
      const plain = isUnsigned(ty)
        ? `a ${ty.kind} cannot be below 0, so there is no - for it.`
        : `${operator} does not work on ${ty.kind === "bool" ? "true or false" : inWords(ty)}.`;
      this.report("E0600", message, plain, span);
      // To rustc an unsigned number with a - is still that number, so it goes on judging
      // what is done with it.
      return isUnsigned(ty) ? ty : ERROR;
    }
    if (operand.kind === "number") {
      const literal = this.literals.at(-1);
      if (literal?.expr === operand) literal.negated = true;
    }
    // It may yet turn out to be unsigned, such as a u32, which cannot be negative.
    if (ty.kind === "int") this.negations.push({ span: sign, ty });
    return ty;
  }

  // The two sides of + - * / % and their compound forms. Either side can be a & of a
  // number.
  private sum(left: Ty, right: Ty, expr: BinaryExpr | AssignExpr | SetExpr): Ty {
    if (resolve(left).kind === "error") return ERROR;
    const a = behindShared(left);
    const b = behindShared(right);
    const lent = a !== resolve(left) || b !== resolve(right);
    if (isNumber(a) && (b.kind === "error" || (isNumber(b) && unify(a, b)))) {
      if (lent && resolve(a).kind === "int") this.pending.add(resolve(a));
      return a;
    }
    return this.wrongSum(resolve(left), resolve(right), expr);
  }

  // rustc reads such a right side more than once, and we have not copied what it then says.
  private refuseInSum(right: Expr): never {
    const what = "a mistake inside the right side of this sum";
    throw new Unsupported(right.span, what, "Put the right side in a variable first.");
  }

  // A sum with two kinds of number, or with something that is not a number.
  private wrongSum(a: Ty, b: Ty, expr: BinaryExpr | AssignExpr | SetExpr): Ty {
    const { sign, span } = expr;
    // To rustc such a sum is then the kind of its left side, behind any &.
    if (b.kind === "error") {
      const right = expr.kind === "binary" ? expr.right : expr.value;
      if (!isNumber(a) && holds(right, ["while"])) this.refuseInSum(right);
      return behindShared(a);
    }
    const refuse = (): never => {
      throw new Unsupported(span, "a sum with these kinds of value");
    };
    const known = (ty: Ty) =>
      isPlainCopy(ty) || ["named", "vec", "option", "unit", "String"].includes(ty.kind);
    if (!known(a) || this.pending.has(a) || this.pending.has(b)) refuse();
    const isStr = b.kind === "ref" && !b.mutable && resolve(b.to).kind === "str";
    if (!known(b) && !isStr) refuse();
    const assign = expr.kind !== "binary";
    const operator = expr.operator.slice(0, 1);
    const right = expr.kind === "binary" ? expr.right : expr.value;
    const message = SUM_WORDS[operator]?.(inMessage(a), inMessage(b), assign) ?? "";
    if (!isNumber(a)) {
      const plain = `${operator} works on numbers, and the left side is ${inWords(a)}.`;
      const get = a.kind === "option" ? " Take the number out first, with match or .unwrap()." : "";
      if (assign) {
        const applied = `binary assignment operation \`${expr.operator}\` cannot be applied to type \`${inMessage(a)}\``;
        this.report("E0368", applied, plain + get, span);
      } else this.report("E0369", message, plain + get, sign);
      return ERROR;
    }
    if (isNumber(b)) {
      const lead = `both sides of ${operator} must be the same kind of number. The right side must be`;
      this.mismatch(right.span, { ty: a, lead }, b);
      const plain = `Rust does not mix ${inWords(a)} and ${inWords(b)} in one sum. Change one with as, like this: x as ${inRust(a)}.`;
      this.report("E0277", message, plain, sign);
      // For a += rustc may say this later than what follows.
      if (assign) this.wait(sign, "a sum with these kinds of value");
      return a;
    }
    const plain = `${operator} works on numbers, and the right side is ${inWords(b)}.`;
    const get = b.kind === "option" ? " Take the number out first, with match or .unwrap()." : "";
    this.report("E0277", message, plain + get, sign);
    if (assign) this.wait(sign, "a sum with these kinds of value");
    return ERROR;
  }

  // rustc has not yet said this error, so another may come before it.
  private wait(span: Span, what: string): void {
    this.waiting = { span, what, found: this.errors.length + this.late.length };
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
    const words = SUM_WORDS[operator]?.(first, second, false) ?? "";
    const lent = isMut(a) ? left : right;
    const name = lent.kind === "name" ? lent.name : "this";
    const plain = `${name} is a reference to a number, and ${operator} works on the number itself. Write *${name} in place of ${name}.`;
    this.report(isMut(a) ? "E0369" : "E0277", words, plain, sign);
    return ERROR;
  }

  private binary(expr: BinaryExpr): Ty {
    const { operator, left, right } = expr;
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
      return this.sumWithMut(expr, first, second) ?? this.sum(first, second, expr);
    }
    this.compare(resolve(first), expr);
    return BOOL;
  }

  // String + &str, and == or != between two texts.
  private textOperator(expr: BinaryExpr, left: Ty, text: "String" | "str"): Ty {
    const { operator, right, span } = expr;
    const second = resolve(this.check(right, null));
    const owned = resolve(left).kind === "String";
    if (second.kind === "error") {
      // As in any sum, the left side, behind any &, is what is left.
      if (["==", "!=", "<", "<=", ">", ">="].includes(operator)) return BOOL;
      if (holds(right, ["while", "if", "match"])) this.refuseInSum(right);
      return behindShared(left);
    }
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
    if (left.kind === "option" && this.comparable(left)) {
      this.check(right, { ty: left, lead });
      // What it holds may be settled only by the right side, or by a later line.
      this.compared.push({ ty: left, span });
      return;
    }
    const second = resolve(this.check(right, null));
    if (left.kind === "error" || second.kind === "error") return;
    const whole = left.kind === "ref" ? resolve(left.to) : left;
    if (["named", "vec", "option"].includes(whole.kind) && !hasOpen(whole)) {
      if (!this.comparable(whole)) {
        const message = `binary operation \`${operator}\` cannot be applied to type \`${inMessage(left)}\``;
        const plain = `Rust cannot compare ${inWords(whole)} with ${operator}. Compare one field or one number of it.`;
        return this.report("E0369", message, plain, sign);
      }
      if (left.kind === "vec" && equality) {
        if (second.kind === "vec" && unify(left, second)) return;
        if (isPlainCopy(second)) {
          const message = `can't compare \`${inMessage(left)}\` with \`${inMessage(second)}\``;
          const plain = `one side is ${inWords(left)}, and the other is ${inWords(second)}. To compare how many it holds, use .len().`;
          return this.report("E0277", message, plain, sign);
        }
      }
    }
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

  // Whether rustc can compare two values of this type.
  private comparable(ty: Ty): boolean {
    const found = resolve(ty);
    if (found.kind === "named") return false;
    if (found.kind === "ref") return this.comparable(found.to);
    if (found.kind === "tuple") return found.items.every((item) => this.comparable(item));
    return "of" in found ? this.comparable(found.of) : true;
  }

  private call(expr: CallExpr): Ty {
    const { target } = expr;
    if (target?.kind === "drop") return this.drop(expr);
    if (target?.kind !== "command" && target?.kind !== "function") {
      // check.ts found that there is no such function. rustc says so before it looks at
      // the values for Owner::name, and after them for a name on its own.
      if (target && expr.owner) this.errors.push(target.error);
      for (const arg of expr.args) this.typeOf(arg, null);
      if (target && !expr.owner) this.errors.push(target.error);
      return ERROR;
    }
    const { signature, params, result, lost } = this.called(target, expr.span);
    const name = expr.owner ? `${expr.owner}::${expr.name}` : expr.name;
    this.arguments(expr.args, params, signature, {
      what: "function",
      lost,
      name,
      nameSpan: expr.nameSpan,
    });
    return result;
  }

  // The values given to a function, a method or Some.
  private arguments(
    args: Expr[],
    params: Ty[],
    signature: CommandSignature,
    called: {
      what: "function" | "method" | "enum variant";
      name: string;
      nameSpan: Span;
      lost?: boolean | undefined; // a parameter's lifetime was never named
    },
  ): void {
    const { what, name: calledName, nameSpan, lost } = called;
    const given = args.length;
    this.sayWaiting();
    const wrong: { arg: Expr; span: Span; wanted: NonNullable<Wanted>; ty: Ty }[] = [];
    args.forEach((arg, index) => {
      const ty = params[index];
      const name = signature.params[index]?.name;
      if (!ty) {
        this.typeOf(arg, null);
        return;
      }
      const wanted = { ty, lead: `${calledName} needs ${name} to be` };
      // rustc lends on the &mut that curly brackets or an if give, as soon as they end.
      if (isChanging(ty) && (arg.kind === "block" || arg.kind === "if")) arg.relent = true;
      // A value that never arrives leaves a type that nothing else tells still to be found.
      const arrives = (actual: Ty) => {
        if (resolve(actual).kind === "never" && hasOpen(ty)) this.neverGiven = true;
      };
      if (passesOn(arg)) {
        arrives(this.check(arg, wanted));
        return;
      }
      // rustc gathers these, and reports them together.
      const actual = this.typeOf(arg, wanted);
      arrives(actual);
      const literal = this.literals.at(-1);
      if (literal?.expr === arg) literal.givenTo = calledName;
      if (coerce(actual, ty)) return;
      if (!holdsRef(signature.result) && this.lentThrough(arg, actual, ty)) return;
      this.loose.delete(arg);
      wrong.push({ arg, span: arg.span, wanted, ty: actual });
    });

    const [first] = wrong;
    // Beside a lifetime that was never named, rustc says this only at times.
    if (lost && given !== params.length) {
      if (params.length !== 1 || !params.every((ty) => resolve(ty).kind === "error")) {
        throw new Unsupported(
          nameSpan,
          "a call with too many or too few values, of the wrong kind",
        );
      }
      if (given > params.length && !first) return;
    }
    // With too many values and one of the wrong kind, rustc words the count otherwise.
    if (given > params.length && first) {
      throw new Unsupported(nameSpan, "a call with too many or too few values, of the wrong kind");
    }
    if (given !== params.length) {
      const gave = given === 0 ? "none" : count(given, "value");
      this.report(
        "E0061",
        `this ${what} takes ${count(params.length, "argument")} but ${count(given, "argument")} ${given === 1 ? "was" : "were"} supplied`,
        `${calledName} ${wants(signature)}. You gave it ${gave}.`,
        nameSpan,
      );
    } else if (wrong.length > 1) {
      this.report(
        "E0308",
        `arguments to this ${what} are incorrect`,
        `${calledName} ${wants(signature)}. Check the kind of each value, and their order.`,
        nameSpan,
      );
    } else if (first) {
      const { wanted, ty } = first;
      const plain = `${wanted.lead} ${inWords(wanted.ty)}, but this is ${inWords(ty)}.`;
      this.mismatch(first.span, wanted, ty, plain + textAdvice(first.arg, ty, wanted.ty));
    }
  }

  // Where one & is wanted, rustc follows a reference to a reference, as in &name when name
  // is a &String. It is only copied where the call gives back no reference, which could keep
  // what was lent. Says whether it did.
  private lentThrough(arg: Expr, actual: Ty, wanted: Ty): boolean {
    if (arg.kind !== "borrow" || arg.mutable) return false;
    const to = resolve(wanted);
    const from = resolve(actual);
    if (to.kind !== "ref" || to.mutable || from.kind !== "ref") return false;
    const inner = resolve(from.to);
    if (inner.kind !== "ref" || !coerce(inner, to)) return false;
    arg.through = true;
    // It is not a reference to a reference after all.
    const lent = this.lent.findIndex(({ span }) => span === arg.span);
    this.lent.splice(lent, 1);
    const [entry] = this.expressions.filter(([expr]) => expr === arg).slice(-1);
    if (entry) entry[1] = wanted;
    return true;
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
    if (asked?.kind !== "ref" || isUnsized(asked.to)) this.refuseTakenPart(target);
    const list = target.kind === "array" || target.kind === "repeat";
    // A - before a number takes its kind from what is wanted of the reference too.
    const passes = list || (target.kind === "unary" && target.operand.kind === "number");
    const inner =
      passes && asked?.kind === "ref" ? { ty: asked.to, lead: wanted?.lead ?? "" } : null;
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
    this.tainted ||= wrongLifetimes(item);
    // Nor does rustc look at the owners in a body that calls a function with a type that is
    // not there.
    const missing = [...params.map(({ type }) => type), result].some((type) =>
      holdsError(this.fromRust(type)),
    );
    if (missing) this.tainted = true;
    return {
      signature: { name: item.name, params, result },
      // rustc says nothing of a value given for a type that has no lifetime to name.
      params: item.params.map(({ annotation }) =>
        undeclaredIn(item, annotation).length > 0 ? ERROR : this.fromRust(annotation.type),
      ),
      result: this.resultOf(item),
      lost: item.params.some(({ annotation }) => undeclaredIn(item, annotation).length > 0),
    };
  }

  // To rustc a result with a lifetime missing, or one that was never named, has no type,
  // and it says no more about it.
  private resultOf(item: FunctionItem): Ty {
    if (lacksLifetime(item) || undeclaredIn(item, item.result).length > 0) return ERROR;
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
      const errors = this.errors.length;
      ty = this.check(block.tail, wanted);
      this.checkNegations(errors);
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
    const before = this.errors.length;
    this.oneStatement(statement);
    this.checkNegations(before);
  }

  private oneStatement(statement: Statement): void {
    if (statement.kind === "expr") {
      const lead = "a line that ends with no semicolon here must give";
      this.check(statement.expr, statement.semicolon ? null : { ty: UNIT, lead });
      return;
    }
    const { variable, annotation, value } = statement;
    if (statement.some && value) return this.letSome(variable, value, statement.some);
    const declared = annotation && this.fromRust(annotation.type);
    const wanted = declared && { ty: declared, lead: `${variable.name} is declared as` };
    // With no value, the type is what later lines make of it.
    let ty: Ty = declared ?? { kind: "open", settled: null };
    if (!value && !declared) this.untyped.push(variable);
    if (!value && declared && resolve(declared).kind === "array") {
      throw new Unsupported(statement.span, "an array with no value yet");
    }
    if (value) ty = this.check(value, wanted);
    if (!declared && hasOpen(ty)) this.filledLater.push(variable);
    const { kind } = resolve(declared ?? ty);
    if (kind === "slice" || kind === "str") {
      const of = inMessage(declared ?? ty);
      const part = kind === "str" ? "text of no set length" : "a part of a list";
      const plain = `${variable.name} would hold ${part}, and Rust cannot tell how big that is. Lend the part instead, with a & before it.`;
      const message = `the size for values of type \`${of}\` cannot be known at compilation time`;
      this.report("E0277", message, plain, variable.span);
      if (value) this.loose.delete(value);
    }
    if (!declared && value && resolve(ty).kind === "never") {
      throw new Unsupported(statement.span, "a let whose value never arrives");
    }
    // rustc says nothing more about a variable whose value it could not type, or, with no type
    // written for it, whose value has such a part.
    const lost = resolve(ty).kind === "error" || (!declared && holdsError(ty));
    this.variables.set(variable, lost ? ERROR : (declared ?? ty));
    if (statement.pattern) this.pattern(statement.pattern, declared ?? ty);
    else this.lets.push({ variable, ty: declared ?? ty });
  }

  private take(variables: Variable[]): void {
    for (const variable of variables) this.taken.set(variable, null);
  }

  // rustc does not give such a name the type of the mistake. So two uses of it can disagree, and
  // we do not copy what rustc then says.
  private useTaken(variable: Variable, use: Expr): void {
    const first = this.taken.get(variable);
    if (first === undefined) return;
    if (first && first !== use) {
      const what = "a second use of a name taken out of a value with a mistake in it";
      throw new Unsupported(use.span, what, "Put right the mistake above first.");
    }
    this.taken.set(variable, use);
  }

  // A name like that inside a &, a list, a tuple or Some makes something whose kind rustc
  // knows in part, so it goes on to report a mismatch.
  private refuseTakenPart(part: Expr): void {
    if (part.kind !== "name" || !part.variable || !this.taken.has(part.variable)) return;
    const what = "a name taken out of a value with a mistake in it, used like this";
    throw new Unsupported(part.span, what, "Put right the mistake above first.");
  }

  // let Some(x) = ..., which gets its E0005 once the types are right.
  private letSome(variable: Variable, value: Expr, span: Span): void {
    const ty = resolve(this.typeOf(value, null));
    this.variables.set(variable, ty.kind === "option" ? ty.of : ERROR);
    if (holdsError(ty)) this.take([variable]);
    if (ty.kind === "option" || holdsError(ty)) return;
    if (ty.kind === "open" || ty.kind === "never" || ty.kind === "ref") {
      throw new Unsupported(span, "a let with Some for this kind of value");
    }
    const plain = `Some(${variable.name}) takes an Option apart, but this value is ${inWords(ty)}.`;
    this.report("E0308", "mismatched types", plain, span);
  }

  // let (x, y) = ..., which needs a tuple with as many parts as there are names.
  private pattern({ variables, span }: { variables: Variable[]; span: Span }, whole: Ty): void {
    const ty = resolve(whole);
    const lost = () => variables.forEach((variable) => this.variables.set(variable, ERROR));
    if (holdsError(ty)) this.take(variables);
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
    if (!end && (first.kind === "array" || first.kind === "vec")) {
      // for v in an array goes through its items, by value.
      this.variables.set(variable, first.of);
      this.body(body, false);
      return UNIT;
    }
    if (!end && first.kind === "ref") {
      // Through a reference, each item is one too.
      const list = resolve(first.to);
      if (list.kind !== "array" && list.kind !== "slice" && list.kind !== "vec") return refuse();
      this.variables.set(variable, { kind: "ref", mutable: first.mutable, to: list.of });
      this.body(body, false);
      return UNIT;
    }
    if (!end) {
      if (first.kind !== "error") this.notAnIterator(variable, start, first, refuse);
      const item = open();
      this.unknown.add(item);
      this.variables.set(variable, item);
      this.body(body, false);
      // What has no size of its own: rustc takes the type from a use, and says more.
      if (["str", "slice"].includes(resolve(item).kind)) {
        const advice = "Put a range after in.";
        throw new Unsupported(start.span, "a use of what this loop gives", advice);
      }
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
    this.variables.set(variable, first.kind === "error" ? open() : first);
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
    const before = this.errors.length + this.late.length;
    const first = this.expressions.length;
    this.startBody(ty, `${name} gives back`);
    for (const { variable, annotation } of params) {
      this.variables.set(variable, this.fromRust(annotation.type));
      this.paramRefs.set(variable, annotation.refs ?? []);
      if (holdsRef(annotation.type)) this.refParameters.add(variable);
      // A self outside an impl has no type.
      if (resolve(this.fromRust(annotation.type)).kind === "error") this.tainted = true;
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
    if (this.errors.length + this.late.length > before) this.refuseLost(item, first);
  }

  // rustc keeps quiet about some of what is done with a parameter whose lifetime was never
  // named, such as a * before it, and says the rest. first: where the body's values begin.
  private refuseLost(item: FunctionItem, first: number): void {
    const lost = new Set(
      item.params
        .filter(({ annotation }) => undeclaredIn(item, annotation).length > 0)
        .map(({ variable }) => variable),
    );
    for (const [expr] of this.expressions.slice(first)) {
      if (expr.kind !== "name" || !expr.variable || !lost.has(expr.variable)) continue;
      const what = "another mistake with a value whose lifetime was never named";
      throw new Unsupported(expr.span, what, "Name the lifetime between < and > first.");
    }
  }

  // rustc's E0277 for a minus before a number that turned out to be unsigned. It says so as
  // soon as it knows. before: how many errors there were when the instruction began.
  private checkNegations(before: number): void {
    const clean = this.errors.length === before;
    const unsigned = this.negations.filter(({ ty }) => isUnsigned(ty));
    this.negations = this.negations.filter(({ ty }) => !isUnsigned(ty));
    // A second one, before rustc has had to say the first, may come in another order.
    if (unsigned.length > 0 && this.waiting) {
      throw new Unsupported(this.waiting.span, "a negative number");
    }
    for (const { span, ty } of unsigned) {
      // Beside another error in the same instruction, we cannot tell which comes first.
      if (!clean) throw new Unsupported(span, "a negative number");
      const { kind } = resolve(ty);
      const index =
        kind === "usize"
          ? " Rust counts from 0. The last item of a list is list[list.len() - 1]."
          : "";
      const plain = `a ${kind} cannot be below 0, so there is no - for it.${index}`;
      this.report("E0277", `the trait bound \`${kind}: Neg\` is not satisfied`, plain, span);
      this.wait(span, "a negative number");
    }
  }

  // rustc may keep the E0277 of checkNegations until something makes it say it, such as a
  // call of a function or a method that is there. Any error before then may come first.
  private sayWaiting(): void {
    const { waiting } = this;
    if (!waiting) return;
    if (this.errors.length + this.late.length > waiting.found) {
      throw new Unsupported(waiting.span, waiting.what);
    }
    this.waiting = null;
  }

  // Looks, at the end of a body, for what nothing in it settled.
  settle(before: number, spoiled: boolean): void {
    this.sayWaiting();
    this.negations = [];
    const unknown = this.lets.find(({ ty }) => {
      const found = resolve(ty);
      return (found.kind === "vec" || found.kind === "option") && hasOpen(found);
    });
    this.lets = [];
    const diverged = this.neverGiven;
    const indexed = this.indexedOpen;
    this.neverGiven = false;
    this.indexedOpen = false;
    if (spoiled || this.errors.length + this.late.length > before)
      return void (this.firstExpression = this.expressions.length);
    // rustc may then settle the type without a word, in a way we have not copied.
    // And after an item of unknown type rustc may ask where that item is, in other words.
    if (unknown && (diverged || indexed)) {
      const advice = "Write the type, such as Option<u32>.";
      throw new Unsupported(unknown.variable.span, "a value whose kind cannot be told", advice);
    }
    if (unknown) {
      const { variable, ty } = unknown;
      const found = resolve(ty);
      const example = found.kind === "vec" ? "Vec<u32>" : "Option<u32>";
      const plain = `nothing here says what ${variable.name} holds, so Rust cannot tell its type. Write the type, like this: let ${variable.name}: ${example} = ...`;
      this.report(
        "E0282",
        `type annotations needed for \`${inMessage(ty)}\``,
        plain,
        variable.span,
      );
      return void (this.firstExpression = this.expressions.length);
    }
    for (const [expr, ty] of this.expressions.slice(this.firstExpression)) {
      const { kind } = resolve(ty);
      if ((kind === "vec" || kind === "option") && hasOpen(ty)) {
        const advice =
          "Put it in a variable with its type written, such as Vec<u32> or Option<u32>.";
        throw new Unsupported(expr.span, "a value whose kind cannot be told", advice);
      }
    }
    this.firstExpression = this.expressions.length;
  }

  // rustc's E0592, which comes before all that is wrong in a body.
  twice(): void {
    const seen = new Map<string, FunctionItem>();
    for (const item of this.program.functions) {
      const key = `${item.owner}::${item.name}`;
      // To rustc an impl of a type that is not there has no functions to compare.
      const first = this.structs.has(item.owner ?? "") ? seen.get(key) : undefined;
      seen.set(key, item);
      if (!first) continue;
      // For two impls, rustc points at the first one.
      if (first.block !== item.block) {
        throw new Unsupported(item.nameSpan, `two functions called ${item.name}`);
      }
      const plain = `${item.owner} has two functions called ${item.name}. Give one of them another name.`;
      this.report(
        "E0592",
        `duplicate definitions with name \`${item.name}\``,
        plain,
        item.nameSpan,
      );
    }
  }

  // A str or a part of a list has no size of its own. rustc gives E0277 when a later line
  // makes a value one of these, sometimes more than once, and we have not copied when.
  private refuseUnsized(): void {
    const advice = "Write the type where the value is made, and lend a part of a list with &.";
    const what = "a value whose size cannot be known";
    for (const variable of this.filledLater) {
      const ty = this.variables.get(variable);
      if (ty && (isUnsized(ty) || holdsUnsized(ty))) {
        throw new Unsupported(variable.span, what, advice);
      }
    }
    for (const [expr, ty] of this.expressions) {
      if (holdsUnsized(ty)) throw new Unsupported(expr.span, what, advice);
    }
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
    // The type of what a & points to may have been settled only later.
    for (const { ty, span } of this.lent) {
      if (holdsAny(ty)) {
        const advice = "One & is enough. Leave out the other.";
        throw new Unsupported(span, "a reference to a reference", advice);
      }
    }
    // rustc asks for the type to be written. We have not checked when it says so.
    for (const variable of this.untyped) {
      const ty = this.variables.get(variable);
      if (ty && resolve(ty).kind === "open") {
        const advice = `Write its type, like this: let ${variable.name}: u32;`;
        throw new Unsupported(variable.span, "a value whose kind cannot be told", advice);
      }
    }
    this.refuseUnsized();
    for (const { ty, span } of this.compared) {
      if (!this.comparable(ty)) throw new Unsupported(span, "a comparison of these kinds of value");
    }
    for (const { fields } of this.program.structs) {
      for (const { type } of fields) {
        if (holdsOnlyCopies(this.fromRust(type.type))) continue;
        throw new Unsupported(type.span, "a tuple or an array of these", ONLY_COPIES);
      }
    }
    for (const [expr, ty] of this.expressions) {
      if (!keepsRef(ty)) continue;
      const advice = "Keep the value itself in it, such as a String or a number.";
      throw new Unsupported(expr.span, `a reference kept in ${inWords(ty)}`, advice);
    }
    // A tuple or an array holds only numbers and bools here, so that it is Copy.
    for (const [expr, ty] of this.expressions) {
      if (!holdsOnlyCopies(ty)) {
        throw new Unsupported(expr.span, "a tuple or an array of these", ONLY_COPIES);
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

// Whether something that stops rustc asking for a type is in the body. For a function that
// is anywhere from its name on, and for the main program any other line of it.
function spoils(program: Program, spans: Span[], item: FunctionItem | null): boolean {
  const inside = ({ nameSpan, body }: FunctionItem, { start }: Span) =>
    start >= nameSpan.start && start < body.close.end;
  if (item) return spans.some((span) => inside(item, span));
  const { statements, tail } = program.body;
  const written = statements.map((one) => (one.kind === "let" ? one.span : one.expr.span));
  const lines = [...written, ...program.dropped, tail?.span];
  return spans.some(
    (span) =>
      !program.functions.some((one) => inside(one, span)) &&
      lines.some((line) => line && line.start <= span.start && span.start <= line.end),
  );
}

// named: where a name or a type is not there.
export function typecheck(program: Program, cloneable: string[] = [], named: Span[] = []): Checked {
  const checker = new Checker(program, cloneable);
  checker.twice();
  const failed = new Set<BlockExpr>();
  const found = () => checker.errors.length + checker.late.length;
  const unasked = [...named, ...program.spoiled];
  const judge = (body: BlockExpr, item: FunctionItem | null, check: () => void) => {
    const before = found();
    checker.tainted = false;
    check();
    // A lifetime that is missing or never named stops it too.
    const lost = item !== null && wrongLifetimes(item);
    checker.settle(before, lost || spoils(program, unasked, item));
    checker.bodyErrors[checker.bodyIndex] = found() - before;
    checker.bodyIndex += 1;
    if (found() > before || checker.tainted) failed.add(body);
  };
  judge(program.body, null, () => checker.main(program.body));
  for (const item of program.functions) {
    judge(item.body, item, () => checker.functionBody(item));
  }
  checker.finish();
  return {
    errors: [...checker.errors, ...checker.late],
    tooBig: numbersTooBig(checker.literals),
    failed,
  };
}
