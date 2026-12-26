// Patterns, in a match and after let: how they are read, their types, which values they
// cover, and rustc's E0004 when some value is covered by none of them.
import {
  forEachChild,
  type BlockExpr,
  type Expr,
  type LetExpr,
  type LetStatement,
  type MatchArm,
  type MatchExpr,
  type NumberPattern,
  type Pattern,
  type Program,
  type Variable,
} from "./ast";
import {
  BOOL,
  coerce,
  ERROR,
  holdsError,
  inMessage,
  inWords,
  isNumber,
  isNumberKind,
  NEVER,
  resolve,
  unify,
  UNIT,
} from "./infer";
import type { Ty } from "./infer";
import { count } from "./commands";
import { digits, U32_MAX, Unsupported, type Token } from "./lexer";
import { isName } from "./syntax";
import type { Diagnostic, RustType, Span, Value } from "./types";

// ---- Reading

// What the parser lends to read the arms.
export type ArmReader = {
  peek(ahead?: number): Token | undefined;
  next(): Token;
  take(text: string): Token | undefined;
  expect(text: string): Token;
  refuse(token: Token, what?: string, advice?: string): never;
  variable(token: Token): Variable;
  body(blockLike: boolean): Expr; // a block-like body ends at its "}", as a statement does
};

const BLOCK_LIKE = new Set(["{", "if", "match", "while", "loop", "for"]);
const NUMBER = /^\d[\d_]*(u8|u32|usize|i32)?$/;

const through = (first: Span, last: Span): Span => ({
  start: first.start,
  end: last.end,
  line: first.line,
});

function numberPattern(read: ArmReader, first: Token): NumberPattern {
  let token = first;
  const negative = first.text === "-";
  if (negative) token = read.next();
  if (token.kind !== "number") read.refuse(token);
  if (!NUMBER.test(token.text)) read.refuse(token, "a number of this kind in a pattern");
  return { kind: "number", text: token.text, negative, span: through(first.span, token.span) };
}

function pattern(read: ArmReader): Pattern {
  const token = read.next();
  const { text, span } = token;
  if (text === "_") return { kind: "wild", span };
  if (text === "true" || text === "false") return { kind: "bool", value: text === "true", span };
  if (text === "-" || token.kind === "number") {
    const start = numberPattern(read, token);
    const after = read.peek();
    if (after?.text === ".." || after?.text === "...") {
      read.refuse(after, "this kind of range in a pattern", "Write a range like this: 1..=3.");
    }
    if (!read.take("..=")) return start;
    const end = numberPattern(read, read.next());
    return { kind: "range", start, end, span: through(span, end.span) };
  }
  if (text === "&") {
    read.refuse(token, "& in a pattern", "Leave it out, and use * on the name inside the arm.");
  }
  if (text === "None") return { kind: "none", span };
  if (text === "mut" && isName(read.peek())) {
    const name = read.next();
    const variable = { ...read.variable(name), mutable: true };
    return { kind: "bind", variable, span: through(span, name.span) };
  }
  if (text === "mut" || text === "ref") read.refuse(token, `${text} in a pattern`);
  if (!isName(token)) read.refuse(token);
  const after = read.peek()?.text;
  if (after === "(" || text === "Some") return variantPattern(read, token);
  if (after === "::" || after === "{" || after === "@") read.refuse(token);
  return { kind: "bind", variable: read.variable(token), span };
}

// Some(pattern), and the slips in writing it that rustc has errors for.
function variantPattern(read: ArmReader, name: Token): Pattern {
  const { text, span: first } = name;
  const open = read.take("(");
  const inside: Pattern[] = [];
  let span = first;
  while (open) {
    const close = read.take(")");
    if (close) {
      span = through(first, close.span);
      break;
    }
    inside.push(pattern(read));
    const next = read.peek();
    if (!read.take(",") && next?.text !== ")") read.refuse(read.next());
  }
  const [inner] = inside;
  if (text === "Some" && inner && inside.length === 1) return { kind: "some", inner, span };
  const wrong = (code: string, message: string, plain: string, early: boolean): Pattern => {
    const error = { code, message, plain, span, related: [] };
    return { kind: "wrong", error, early, variables: inside.flatMap(boundIn), span };
  };
  if (text !== "Some") {
    if (["Ok", "Err"].includes(text)) read.refuse(name, `${text} in a pattern`);
    const message = `cannot find tuple struct or tuple variant \`${text}\` in this scope`;
    const plain = `there is no pattern called ${text}. An Option is matched with Some(name) and None.`;
    return wrong("E0531", message, plain, true);
  }
  if (!open) {
    const plain =
      "Some holds a value, so its pattern needs brackets with a name in them. Write Some(name).";
    return wrong("E0530", "match bindings cannot shadow tuple variants", plain, true);
  }
  const n = inside.length;
  const message = `this pattern has ${count(n, "field")}, but the corresponding tuple variant has 1 field`;
  const plain = `Some holds one value, so its pattern has one name in its brackets. This one has ${n}. Write Some(name), or Some(_) if you do not need the value.`;
  return wrong("E0023", message, plain, false);
}

// The variables that a pattern makes.
export function boundIn(found: Pattern): Variable[] {
  if (found.kind === "bind") return [found.variable];
  if (found.kind === "some") return boundIn(found.inner);
  return found.kind === "wrong" ? found.variables : [];
}

// The pattern of if let or while let.
export function parseLetPattern(read: ArmReader): Pattern {
  const found = pattern(read);
  const next = read.peek();
  if (next?.text === "|") read.refuse(next);
  // rustc words this one for let, though the pattern is read as an arm's is.
  if (found.kind === "wrong" && found.error.code === "E0530") {
    found.error.message = "let bindings cannot shadow tuple variants";
  }
  return found;
}

// From "{" to "}". Each arm is patterns, "=>" and a value.
export function parseArms(read: ArmReader): MatchArm[] {
  read.expect("{");
  const arms: MatchArm[] = [];
  for (let token = read.peek(); token?.text !== "}"; token = read.peek()) {
    if (!token) return read.refuse(read.next());
    if (token.text === "|") read.refuse(token);
    const patterns = [pattern(read)];
    while (read.take("|")) patterns.push(pattern(read));
    const bound = patterns.find((one) => boundIn(one).length > 0);
    if (bound && patterns.length > 1) {
      throw new Unsupported(bound.span, "a name among patterns joined with |");
    }
    const guard = read.peek();
    if (guard?.text === "if") {
      read.refuse(guard, "an if after a pattern", "Put the if inside the arm, after =>.");
    }
    read.expect("=>");
    const blockLike = BLOCK_LIKE.has(read.peek()?.text ?? "");
    const body = read.body(blockLike);
    const next = read.peek();
    if (!read.take(",") && next?.text !== "}") {
      if (!blockLike) {
        read.refuse(read.next(), "an arm with no comma after it", "Put a comma after each arm.");
      }
      // rustc reads a new arm here. Anything else after curly brackets it reports in
      // ways that we have not copied.
      const startsPattern =
        next &&
        (next.kind === "number" || ["-", "_", "true", "false"].includes(next.text) || isName(next));
      if (!startsPattern) read.refuse(read.next());
    }
    const first = patterns[0]?.span ?? token.span;
    arms.push({ patterns, body, span: through(first, body.span) });
  }
  read.expect("}");
  return arms;
}

// ---- Types

type Wanted = { ty: Ty; lead: string } | null;

// What the type checker lends to check a match.
export type MatchChecker = {
  typeOf(expr: Expr, wanted: Wanted): Ty;
  report(code: string, message: string, plain: string, span: Span): void;
  error(error: Diagnostic): void;
  mismatch(span: Span, wanted: NonNullable<Wanted>, actual: Ty): void;
  bind(variable: Variable, ty: Ty): void;
  // For the names that a pattern takes out of a value with a mistake in it.
  take(variables: Variable[]): void;
  diverges: { get(): boolean; set(value: boolean): void };
};

const GIVES = new Set("u8 u32 usize i32 int bool unit String named vec option".split(" "));
const COMPLEX = new Set(["block", "if", "match", "loop", "while", "for"]);

// How the player would say what the match looks at.
function subject(scrutinee: Expr): string {
  if (scrutinee.kind === "name") return scrutinee.name;
  if (scrutinee.kind === "member" && scrutinee.value.kind === "name") {
    return `${scrutinee.value.name}.${scrutinee.name}`;
  }
  if (scrutinee.kind === "call" && scrutinee.args.length === 0) return `${scrutinee.name}()`;
  return "the value after match";
}

// The type of what a pattern looks at, and whether a reference leads to it.
function looked(ty: Ty): { of: Ty; lent: { mutable: boolean } | null } {
  const found = resolve(ty);
  return found.kind === "ref"
    ? { of: resolve(found.to), lent: { mutable: found.mutable } }
    : { of: found, lent: null };
}

function checkPattern(checker: MatchChecker, found: Pattern, ty: Ty, scrutinee: Expr): void {
  const { of: settled, lent } = looked(ty);
  const lost = settled.kind === "error";
  const lose = () => boundIn(found).forEach((variable) => checker.bind(variable, ERROR));
  if (found.kind === "wrong") {
    // To what is not an Option rustc also says that the pattern does not fit.
    if (found.error.code === "E0023" && !["option", "error"].includes(settled.kind)) {
      const what = "a pattern for Some, put to what is not an Option";
      throw new Unsupported(found.error.span, what);
    }
    if (!found.early) checker.error(found.error);
    return lose();
  }
  if (lost) {
    // A name by itself has the value's own type, but a name inside Some(...) does not.
    if (found.kind === "some") checker.take(boundIn(found));
    return lose();
  }
  if (found.kind === "bind") return checker.bind(found.variable, ty);
  if (found.kind === "wild") return;
  if (found.kind === "some" && settled.kind === "option") {
    const { of } = settled;
    const { inner } = found;
    if (holdsError(of)) checker.take(boundIn(inner));
    // Through a reference, what is inside is only lent too.
    if (lent && inner.kind === "bind") {
      if (resolve(of).kind === "ref") {
        throw new Unsupported(
          inner.span,
          "a name in a pattern that would be a reference to a reference",
        );
      }
      return checker.bind(inner.variable, { kind: "ref", mutable: lent.mutable, to: of });
    }
    if (resolve(of).kind === "open" && inner.kind !== "bind" && inner.kind !== "wild") {
      throw new Unsupported(inner.span, "a pattern for a value whose kind is not known yet");
    }
    return checkPattern(checker, inner, of, scrutinee);
  }
  if (found.kind === "none" && settled.kind === "option") return;
  const wrong = (given: string) =>
    checker.report(
      "E0308",
      "mismatched types",
      `${subject(scrutinee)} is ${inWords(settled)}, so each pattern must be too. This one is ${given}.`,
      found.span,
    );
  if (found.kind === "some" || found.kind === "none") {
    wrong("for an Option");
    return lose();
  }
  if (found.kind === "bool") {
    if (settled.kind !== "bool") wrong("true or false");
    return;
  }
  if (!isNumber(settled)) return wrong("a number");
  for (const number of found.kind === "range" ? [found.start, found.end] : [found]) {
    const suffix = /(u8|u32|usize|i32)$/.exec(number.text)?.[0] as NumberKind | undefined;
    if (suffix && !unify(settled, { kind: suffix })) {
      throw new Unsupported(number.span, "a pattern of another kind of number");
    }
  }
}

// Refuses a value that no pattern here is for.
function checkLooked(scrutinee: Expr, ty: Ty): Ty {
  const { of, lent } = looked(ty);
  const known = ["error", "bool", "option"].includes(of.kind) || isNumber(of);
  if (known && !(lent?.mutable && of.kind !== "option")) return of;
  const advice = "Here, match works on an Option, on whole numbers and on true or false.";
  throw new Unsupported(scrutinee.span, "a match on this kind of value", advice);
}

// let pattern = value, as the test of an if or a while.
export function typeLet(checker: MatchChecker, { pattern: found, value }: LetExpr): Ty {
  const ty = checker.typeOf(value, null);
  if (found.kind === "bind" || found.kind === "wild") {
    const advice = "Write Some(name) to look inside an Option, or use let on a line of its own.";
    throw new Unsupported(found.span, "a let that always fits, as a test", advice);
  }
  checkLooked(value, ty);
  checkPattern(checker, found, ty, value);
  return BOOL;
}

// The type of a match, as rustc's coercion of its arms gives it.
export function typeMatch(checker: MatchChecker, expr: MatchExpr, wanted: Wanted): Ty {
  const { scrutinee, arms } = expr;
  const ty = checker.typeOf(scrutinee, null);
  const settled = checkLooked(scrutinee, ty);
  // rustc's words for this are not those for an Option.
  if (arms.length === 0 && settled.kind !== "option") {
    throw new Unsupported(expr.span, "a match with no arms");
  }
  // rustc checks every pattern before it checks any arm.
  for (const arm of arms)
    for (const found of arm.patterns) checkPattern(checker, found, ty, scrutinee);

  const asked = wanted ? resolve(wanted.ty).kind : null;
  // A line with no ";" asks for nothing, but its arms must still agree. A kind that is
  // still open is settled in ways that we have not checked.
  if (asked === "open")
    throw new Unsupported(expr.span, "a match whose kind of value is not known yet");
  const expected = wanted && asked !== "unit" ? wanted : null;
  let target: Ty | null = expected?.ty ?? null;
  let exact = true; // whether each reference that an arm gives is of the kind wanted
  let gave = false; // whether an arm before gave a value
  // What is looked at may have an error. rustc still takes the arms' kind for the match.
  let failed = false;
  // After an arm with an error, rustc's type for the arms is an error too, which takes
  // every later arm without a word.
  let poisoned = false;
  const before = checker.diverges.get();
  let allDiverge = true;
  for (const { body } of arms) {
    checker.diverges.set(false);
    const complex = COMPLEX.has(body.kind);
    // Curly brackets and an if take what is asked of the match, and report it themselves.
    const armTy = checker.typeOf(body, complex ? wanted : expected);
    allDiverge &&= checker.diverges.get();
    const kind = resolve(armTy).kind;
    if (kind === "error") failed = poisoned = true;
    if (poisoned || kind === "never") continue;
    if (target === null) target = armTy;
    if (resolve(armTy).kind === "ref" && inMessage(armTy) !== inMessage(target)) exact = false;
    if (coerce(armTy, target)) {
      gave = true;
      continue;
    }
    if (complex || (!gave && !expected)) {
      throw new Unsupported(body.span, "match arms that give different kinds of value");
    }
    if (!gave && expected) checker.mismatch(body.span, expected, armTy);
    else {
      const plain = `every arm of a match must give the same kind of value. The ones before give ${inWords(target)}, and this one gives ${inWords(armTy)}.`;
      checker.report("E0308", "`match` arms have incompatible types", plain, body.span);
    }
    failed = poisoned = true;
  }
  checker.diverges.set(before || allDiverge);
  if (failed) return ERROR;
  if (allDiverge) return NEVER;
  const result = target ?? UNIT;
  const kind = resolve(result).kind;
  // Text in quotes in every arm gives a &str that borrows nothing, as step 3.6 needs.
  const allText = arms.every(({ body }) => body.kind === "string");
  // One that gives references must have the same kind of reference in each arm.
  const lent = resolve(result);
  const plainRef = lent.kind === "ref" && !lent.mutable && resolve(lent.to).kind !== "slice";
  if (!GIVES.has(kind) && !allText && !(plainRef && exact)) {
    throw new Unsupported(expr.span, "a match that gives this kind of value");
  }
  if (asked === "unit" && kind !== "unit") {
    throw new Unsupported(expr.span, "a match that gives a value where none is wanted");
  }
  return result;
}

// ---- Which values the arms cover

type NumberKind = "u8" | "u32" | "usize" | "i32";
const LIMITS: Record<NumberKind, [bigint, bigint]> = {
  u8: [0n, 255n],
  usize: [0n, 2n ** 64n - 1n],
  u32: [0n, U32_MAX],
  i32: [-2147483648n, 2147483647n],
};

function valueOf(number: NumberPattern): bigint {
  const value = BigInt(digits(number.text));
  return number.negative ? -value : value;
}

// Whether a pattern takes this value. The checks have made sure that it fits.
export function patternMatches(found: Pattern, value: Value | null): boolean {
  switch (found.kind) {
    case "wild":
    case "bind":
      return true;
    case "bool":
      return found.value === value;
    case "some":
    case "none": {
      if (typeof value !== "object" || value === null || !("option" in value)) return false;
      if (found.kind === "none") return value.option === null;
      return value.option !== null && patternMatches(found.inner, value.option);
    }
    case "wrong":
      return false;
    case "number":
      return typeof value === "number" && BigInt(value) === valueOf(found);
    case "range": {
      if (typeof value !== "number") return false;
      const at = BigInt(value);
      return at >= valueOf(found.start) && at <= valueOf(found.end);
    }
  }
}

// rustc's words for a value or range that no arm covers.
function witness(kind: NumberKind, [low, high]: [bigint, bigint]): string {
  const [min, max] = LIMITS[kind];
  const one = (value: bigint) => {
    if (value === max) return `${kind}::MAX`;
    if (value === min && kind === "i32") return `${kind}::MIN`;
    return `${value}_${kind}`;
  };
  return low === high ? one(low) : `${one(low)}..=${one(high)}`;
}

function notCovered(witnesses: string[]): string {
  const quoted = witnesses.map((one) => `\`${one}\``);
  if (quoted.length === 1) return `${quoted[0]} not covered`;
  if (quoted.length <= 3) {
    return `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)} not covered`;
  }
  return `${quoted.slice(0, 3).join(", ")} and ${quoted.length - 3} more not covered`;
}

function checkNumber(kind: NumberKind, number: NumberPattern): bigint {
  const value = valueOf(number);
  const [min, max] = LIMITS[kind];
  if (number.negative && kind !== "i32") {
    throw new Unsupported(number.span, "a negative number", `A ${kind} cannot be below 0.`);
  }
  if (value < min || value > max) {
    throw new Unsupported(
      number.span,
      `a number that does not fit in an ${kind}`.replace("an u", "a u"),
    );
  }
  return value;
}

// The values of a number type that no arm covers, from smallest to largest.
function gaps(kind: NumberKind, patterns: Pattern[]): [bigint, bigint][] {
  const covered: [bigint, bigint][] = [];
  for (const found of patterns) {
    if (found.kind === "number") {
      const value = checkNumber(kind, found);
      covered.push([value, value]);
    } else if (found.kind === "range") {
      const low = checkNumber(kind, found.start);
      const high = checkNumber(kind, found.end);
      if (low > high) throw new Unsupported(found.span, "a range that goes down");
      covered.push([low, high]);
    } else if (found.kind === "bool") {
      throw new Error("A bool pattern was left on a number.");
    }
  }
  covered.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const [min, max] = LIMITS[kind];
  const found: [bigint, bigint][] = [];
  let next = min;
  for (const [low, high] of covered) {
    if (low > next) found.push([next, low - 1n]);
    if (high + 1n > next) next = high + 1n;
  }
  if (next <= max) found.push([next, max]);
  return found;
}

const catches = (found: Pattern) => found.kind === "wild" || found.kind === "bind";
const catchesAll = (arm: MatchArm) => arm.patterns.some(catches);

// The values of an Option that no arm covers, as rustc writes them.
function optionGaps(of: RustType, patterns: Pattern[], span: Span): string[] {
  const some = patterns.flatMap((found) => (found.kind === "some" ? [found.inner] : []));
  const all = some.some(catches);
  let inside: string[] = [];
  if (!all && some.length === 0) inside = ["_"];
  else if (!all && of.kind === "bool") {
    const seen = some.map((found) => found.kind === "bool" && found.value);
    inside = [false, true].filter((value) => !seen.includes(value)).map(String);
  } else if (!all) {
    const { kind } = of;
    if (kind !== "u8" && kind !== "u32" && kind !== "i32") {
      throw new Unsupported(span, "a match with a pattern like this inside Some");
    }
    inside = gaps(kind, some).map((gap) => witness(kind, gap));
  } else if (isNumberKind(of.kind)) gaps(of.kind, some);
  if (!patterns.some(({ kind }) => kind === "none")) {
    // rustc names only None where the arms look inside Some.
    return inside[0] === "_" ? ["None", "Some(_)"] : ["None"];
  }
  return inside.map((one) => `Some(${one})`);
}

const E0005 = "refutable pattern in local binding";

// rustc's E0005 for let Some(x) = ... with no else.
function refutable({ variable, some, value }: LetStatement): Diagnostic | null {
  if (!some || !value) return null;
  const plain = `this value may be None, and then ${variable.name} would hold nothing. Use if let Some(${variable.name}) = ... { }, or a match.`;
  return { code: "E0005", message: E0005, plain, span: some, related: [] };
}

// Gives rustc's E0004 for a match, if some value is covered by no arm.
function exhaustive(expr: MatchExpr): Diagnostic | null {
  const given: RustType | null = expr.scrutinee.type;
  if (!given) return null;
  const type = given.kind === "ref" ? given.to : given;
  const { kind } = type;
  const lead = given.kind === "ref" ? (given.mutable ? "&mut " : "&") : "";
  const message = (missing: string[]) =>
    `non-exhaustive patterns: ${notCovered(missing.map((one) => `${lead}${one}`))}`;
  if (type.kind === "option") {
    const patterns = expr.arms.flatMap((arm) => arm.patterns);
    if (patterns.some(({ kind: k }) => ["number", "range", "bool", "wrong"].includes(k)))
      return null;
    const missing = optionGaps(type.of, patterns, expr.scrutinee.span);
    const [one] = missing;
    if (expr.arms.some(catchesAll) || !one) return null;
    const who = subject(expr.scrutinee);
    const both = missing.length > 1 && missing.includes("None");
    const plain =
      both || one === "None"
        ? `${who} can also be None, and this match says nothing about that. Add an arm for None${both ? " and one for Some(name)" : ""}.`
        : one === "Some(_)"
          ? `${who} can also be Some, and this match says nothing about that. Add an arm for Some(name).`
          : `${who} can hold other values too, and this match says nothing about them. Add an arm with Some(_), or with _ at the end.`;
    const { span } = expr.scrutinee;
    return { code: "E0004", message: message(missing), plain, span, related: [] };
  }
  if (kind !== "u8" && kind !== "u32" && kind !== "i32" && kind !== "bool") {
    // rustc's words for a usize depend on the size of a pointer, which we have not copied.
    if (kind === "usize" && expr.arms.some(catchesAll)) return null;
    throw new Unsupported(expr.scrutinee.span, `a match on a ${kind} with no _ at the end`);
  }
  // A pattern of the wrong kind is a type error, after which rustc does not get here.
  const isBool = type.kind === "bool";
  const wrongKind = expr.arms.some(({ patterns }) =>
    patterns.some(
      (p) =>
        ["some", "none", "wrong"].includes(p.kind) ||
        ((p.kind === "bool") !== isBool && !catches(p)),
    ),
  );
  if (wrongKind) return null;
  const who = subject(expr.scrutinee);
  const asValue = expr.type !== null && expr.type.kind !== "unit";
  let witnesses: string[];
  let plain: string;
  if (kind === "bool") {
    const seen = new Set(
      expr.arms.flatMap(({ patterns }) =>
        patterns.flatMap((p) => (p.kind === "bool" ? [p.value] : [])),
      ),
    );
    witnesses = [false, true].filter((value) => !seen.has(value)).map(String);
    const missing = witnesses.join(" or ");
    plain =
      witnesses.length === 1
        ? `${who} can also be ${missing}, and this match says nothing about that. Add an arm for ${missing}.`
        : `${who} can be true or false, and this match says nothing about them. Add an arm for each.`;
    if (expr.arms.some(catchesAll)) return null;
  } else {
    const left = gaps(
      kind,
      expr.arms.flatMap((arm) => arm.patterns),
    );
    if (expr.arms.some(catchesAll)) return null;
    witnesses = left.map((gap) => witness(kind, gap));
    const add = asValue
      ? "Add an arm with _ at the end, to give a value for every other number."
      : "Add _ => {} at the end.";
    plain = `${who} can be other numbers too, and this match says nothing about them. ${add}`;
  }
  if (witnesses.length === 0) return null;
  const { span } = expr.scrutinee;
  return { code: "E0004", message: message(witnesses), plain, span, related: [] };
}

function matchesIn(expr: Expr, found: MatchExpr[]): MatchExpr[] {
  if (expr.kind === "match") found.push(expr);
  forEachChild(expr, (child) => matchesIn(child, found));
  return found;
}

function letsIn(expr: Expr, found: LetStatement[]): LetStatement[] {
  if (expr.kind === "block") {
    for (const statement of expr.statements) if (statement.kind === "let") found.push(statement);
  }
  forEachChild(expr, (child) => letsIn(child, found));
  return found;
}

// rustc's E0004 and E0005 for each body, in its order. Run it after the type checker. It also
// refuses a pattern with a number that does not fit, which rustc reports in ways that we
// have not checked.
// failed: the bodies with an error in their types, which rustc takes no further.
export function checkMatches(
  { body, functions }: Program,
  failed: Set<BlockExpr>,
): Map<BlockExpr, Diagnostic[]> {
  const result = new Map<BlockExpr, Diagnostic[]>();
  for (const block of [body, ...functions.map((item) => item.body)]) {
    if (failed.has(block)) continue;
    const errors: { expr: MatchExpr; error: Diagnostic }[] = [];
    for (const expr of matchesIn(block, [])) {
      const error = exhaustive(expr);
      if (error) errors.push({ expr, error });
    }
    const lets = letsIn(block, []).flatMap((statement) => refutable(statement) ?? []);
    // We have not checked the order rustc gives to one inside another.
    for (const { expr } of errors) {
      const inner = errors.find(
        (other) =>
          other.expr !== expr &&
          other.expr.span.start > expr.span.start &&
          other.expr.span.end <= expr.span.end,
      );
      if (inner)
        throw new Unsupported(expr.scrutinee.span, "a match with missing values around another");
    }
    result.set(
      block,
      [...errors.map(({ error }) => error), ...lets].sort((a, b) => a.span.start - b.span.start),
    );
  }
  return result;
}
