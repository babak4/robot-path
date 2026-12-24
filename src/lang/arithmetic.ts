// Sums on whole numbers, as Rust does them with overflow checks on. rustc and the
// running program stop at the same ones, and we say unsupported for both.
import type { BinaryOperator } from "./ast";
import { Unsupported } from "./lexer";
import type { RustType, Span } from "./types";

export type NumberType = "u8" | "u32" | "usize" | "i32";

// A usize is 64 bits, as on the computers rustc runs on here. JavaScript numbers hold
// whole numbers exactly only up to 2 ** 53, so we follow a usize only that far.
const RANGE: Record<NumberType, { min: number; max: number }> = {
  u8: { min: 0, max: 255 },
  u32: { min: 0, max: 4294967295 },
  usize: { min: 0, max: Number.MAX_SAFE_INTEGER },
  i32: { min: -2147483648, max: 2147483647 },
};
export const LARGEST: Record<NumberType, bigint> = {
  u8: 255n,
  u32: 4294967295n,
  usize: 18446744073709551615n,
  i32: 2147483647n,
};
const article = (type: NumberType) => (type === "i32" ? "an" : "a");

export function numberType(type: RustType | null): NumberType | null {
  const kind = type?.kind;
  return kind === "u8" || kind === "u32" || kind === "usize" || kind === "i32" ? kind : null;
}

export function outOfRange(type: NumberType, span: Span): never {
  const { min } = RANGE[type];
  const max = LARGEST[type];
  const a = article(type);
  const advice = `${a === "a" ? "A" : "An"} ${type} holds whole numbers from ${min} to ${max}.`;
  const what = `a number outside what ${a} ${type} can hold`;
  throw new Unsupported(span, what, advice);
}

// Whether a sum of two numbers that fit their type gives one that does not.
export function overflows(operator: Sum, left: number, right: number, type: NumberType): boolean {
  if (operator !== "+" && operator !== "-" && operator !== "*") return false;
  const result =
    operator === "+"
      ? BigInt(left) + BigInt(right)
      : operator === "-"
        ? BigInt(left) - BigInt(right)
        : BigInt(left) * BigInt(right);
  const min = type === "i32" ? -2147483648n : 0n;
  return result < min || result > LARGEST[type];
}

function inRange(value: number, type: NumberType, span: Span): number {
  const { min, max } = RANGE[type];
  if (type === "usize" && value > max) throw new Unsupported(span, "a number too big to follow");
  if (value < min || value > max) outOfRange(type, span);
  // -0 is not a number that Rust has.
  return value + 0;
}

export type Sum = "+" | "-" | "*" | "/" | "%";

export const isSum = (operator: BinaryOperator): operator is Sum =>
  ["+", "-", "*", "/", "%"].includes(operator);

export function sum(
  operator: Sum,
  left: number,
  right: number,
  type: NumberType,
  span: Span,
): number {
  if ((operator === "/" || operator === "%") && right === 0) {
    throw new Unsupported(span, "dividing by zero", "Rust cannot divide a number by zero.");
  }
  if (operator === "+") return inRange(left + right, type, span);
  if (operator === "-") return inRange(left - right, type, span);
  // A product too big to hold exactly is still far outside the range.
  if (operator === "*") return inRange(left * right, type, span);
  const quotient = inRange(Math.trunc(left / right), type, span);
  return operator === "/" ? quotient : (left % right) + 0;
}

export const negate = (value: number, type: NumberType, span: Span) => inRange(-value, type, span);

// The ! of a number turns every bit over.
export function invert(value: number, type: NumberType, span: Span): number {
  if (type === "i32") return ~value;
  // !0 of a usize is far past what we can follow.
  if (type === "usize") throw new Unsupported(span, "a number too big to follow");
  return RANGE[type].max - value;
}

export function compare(
  operator: BinaryOperator,
  left: number | boolean,
  right: number | boolean,
): boolean {
  switch (operator) {
    case "==":
      return left === right;
    case "!=":
      return left !== right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    default:
      return left >= right;
  }
}

// value as type, which keeps the lowest bits, as Rust does.
export function cast(value: number, type: NumberType, span: Span): number {
  const whole = BigInt(value);
  if (type === "i32") return Number(BigInt.asIntN(32, whole));
  const bits = { u8: 8, u32: 32, usize: 64 }[type];
  const result = BigInt.asUintN(bits, whole);
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Unsupported(span, "a number too big to follow");
  }
  return Number(result);
}

// text.parse() into a whole number, as Rust does it: an optional sign, then digits and
// nothing else. null where Rust gives an error. An unsigned number takes no minus sign.
export function parseNumber(text: string, type: NumberType, span: Span): number | null {
  const found = /^([+-]?)(\d+)$/.exec(text);
  if (!found) return null;
  const [, sign = "", digits = ""] = found;
  if (sign === "-" && type !== "i32") return null;
  const value = BigInt(`${sign === "-" ? "-" : ""}${digits}`);
  const min = type === "i32" ? -2147483648n : 0n;
  if (value < min || value > LARGEST[type]) return null;
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Unsupported(span, "a number too big to follow");
  }
  return Number(value) + 0;
}
