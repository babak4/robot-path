// match on a number or on true and false: its arms, their types, which values they
// cover, and rustc's E0004 when some value is covered by none of them.
import {
  forEachChild,
  type BlockExpr,
  type Expr,
  type MatchArm,
  type MatchExpr,
  type NumberPattern,
  type Pattern,
  type Program,
  type Variable,
} from "./ast";
import {
  behindShared,
  coerce,
  ERROR,
  inWords,
  isNumber,
  NEVER,
  resolve,
  unify,
  UNIT,
} from "./infer";
import type { Ty } from "./infer";
import { digits, U32_MAX, Unsupported, type Token } from "./lexer";
import { isName } from "./syntax";
import type { Diagnostic, RustType, Span } from "./types";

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
  if (text === "mut" || text === "ref") read.refuse(token, `${text} in a pattern`);
  if (!isName(token)) read.refuse(token);
  const after = read.peek()?.text;
  if (after === "(" || after === "::" || after === "{" || after === "@") read.refuse(token);
  return { kind: "bind", variable: read.variable(token), span };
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
    const bound = patterns.find((one) => one.kind === "bind");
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
  if (arms.length === 0) read.refuse(read.next(), "a match with no arms");
  read.expect("}");
  return arms;
}

// ---- Types

type Wanted = { ty: Ty; lead: string } | null;

// What the type checker lends to check a match.
export type MatchChecker = {
  typeOf(expr: Expr, wanted: Wanted): Ty;
  report(code: string, message: string, plain: string, span: Span): void;
  mismatch(span: Span, wanted: NonNullable<Wanted>, actual: Ty): void;
  bind(variable: Variable, ty: Ty): void;
  diverges: { get(): boolean; set(value: boolean): void };
};

const COMPLEX = new Set(["block", "if", "match", "loop", "while", "for"]);

// How the player would say what the match looks at.
function subject(scrutinee: Expr): string {
  if (scrutinee.kind === "name") return scrutinee.name;
  if (scrutinee.kind === "call" && scrutinee.args.length === 0) return `${scrutinee.name}()`;
  return "the value after match";
}

function checkPattern(checker: MatchChecker, found: Pattern, ty: Ty, scrutinee: Expr): void {
  const settled = behindShared(ty);
  const lost = settled.kind === "error";
  if (found.kind === "bind") return checker.bind(found.variable, lost ? ERROR : ty);
  if (found.kind === "wild" || lost) return;
  const wrong = (given: string) =>
    checker.report(
      "E0308",
      "mismatched types",
      `${subject(scrutinee)} is ${inWords(settled)}, so each pattern must be too. This one is ${given}.`,
      found.span,
    );
  if (found.kind === "bool") {
    if (settled.kind !== "bool") wrong("true or false");
    return;
  }
  if (settled.kind === "bool") return wrong("a number");
  for (const number of found.kind === "range" ? [found.start, found.end] : [found]) {
    const suffix = /(u8|u32|usize|i32)$/.exec(number.text)?.[0] as NumberKind | undefined;
    if (suffix && !unify(settled, { kind: suffix })) {
      throw new Unsupported(number.span, "a pattern of another kind of number");
    }
  }
}

// The type of a match, as rustc's coercion of its arms gives it.
export function typeMatch(checker: MatchChecker, expr: MatchExpr, wanted: Wanted): Ty {
  const { scrutinee, arms } = expr;
  const ty = checker.typeOf(scrutinee, null);
  const settled = behindShared(ty);
  if (settled.kind !== "error" && settled.kind !== "bool" && !isNumber(settled)) {
    throw new Unsupported(
      scrutinee.span,
      "a match on this kind of value",
      "Here, match works on whole numbers and on true or false.",
    );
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
  let gave = false; // whether an arm before gave a value
  let failed = settled.kind === "error";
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
  if (!["u32", "i32", "int", "bool", "unit"].includes(kind) && !allText) {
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
export function patternMatches(found: Pattern, value: number | boolean): boolean {
  switch (found.kind) {
    case "wild":
    case "bind":
      return true;
    case "bool":
      return found.value === value;
    case "number":
      return BigInt(value as number) === valueOf(found);
    case "range": {
      const at = BigInt(value as number);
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
function gaps(kind: NumberKind, arms: MatchArm[]): [bigint, bigint][] {
  const covered: [bigint, bigint][] = [];
  for (const { patterns } of arms) {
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

const catchesAll = (arm: MatchArm) =>
  arm.patterns.some((found) => found.kind === "wild" || found.kind === "bind");

// Gives rustc's E0004 for a match, if some value is covered by no arm.
function exhaustive(expr: MatchExpr): Diagnostic | null {
  const given: RustType | null = expr.scrutinee.type;
  if (!given) return null;
  const type = given.kind === "ref" ? given.to : given;
  const { kind } = type;
  if (kind !== "u8" && kind !== "u32" && kind !== "i32" && kind !== "bool") {
    // rustc's words for a usize depend on the size of a pointer, which we have not copied.
    if (kind === "usize" && expr.arms.some(catchesAll)) return null;
    throw new Unsupported(expr.scrutinee.span, `a match on a ${kind} with no _ at the end`);
  }
  // A pattern of the wrong kind is a type error, after which rustc does not get here.
  const isBool = type.kind === "bool";
  const wrongKind = expr.arms.some(({ patterns }) =>
    patterns.some((p) => (p.kind === "bool") !== isBool && p.kind !== "wild" && p.kind !== "bind"),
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
    const left = gaps(kind, expr.arms);
    if (expr.arms.some(catchesAll)) return null;
    witnesses = left.map((gap) => witness(kind, gap));
    const add = asValue
      ? "Add an arm with _ at the end, to give a value for every other number."
      : "Add _ => {} at the end.";
    plain = `${who} can be other numbers too, and this match says nothing about them. ${add}`;
  }
  if (witnesses.length === 0) return null;
  const message = `non-exhaustive patterns: ${notCovered(witnesses.map((one) => (given.kind === "ref" ? `&${one}` : one)))}`;
  return { code: "E0004", message, plain, span: expr.scrutinee.span, related: [] };
}

function matchesIn(expr: Expr, found: MatchExpr[]): MatchExpr[] {
  if (expr.kind === "match") found.push(expr);
  forEachChild(expr, (child) => matchesIn(child, found));
  return found;
}

// rustc's E0004 for each body, in its order. Run it after the type checker. It also
// refuses a pattern with a number that does not fit, which rustc reports in ways that we
// have not checked.
export function checkMatches({ body, functions }: Program): Map<BlockExpr, Diagnostic[]> {
  const result = new Map<BlockExpr, Diagnostic[]>();
  for (const block of [body, ...functions.map((item) => item.body)]) {
    const errors: { expr: MatchExpr; error: Diagnostic }[] = [];
    for (const expr of matchesIn(block, [])) {
      const error = exhaustive(expr);
      if (error) errors.push({ expr, error });
    }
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
      errors.map(({ error }) => error),
    );
  }
  return result;
}
