// Sums on whole numbers, as Rust does them with overflow checks on. rustc and the
// running program stop at the same ones, and we say unsupported for both.
import type { BinaryOperator } from "./ast";
import { Unsupported } from "./lexer";
import type { RustType, Span } from "./types";

export type NumberType = "u32" | "i32";

const RANGE = {
  u32: { min: 0, max: 4294967295 },
  i32: { min: -2147483648, max: 2147483647 },
};

export function numberType(type: RustType | null): NumberType | null {
  return type?.kind === "u32" || type?.kind === "i32" ? type.kind : null;
}

export function outOfRange(type: NumberType, span: Span): never {
  const { min, max } = RANGE[type];
  const advice = `${type === "u32" ? "A u32" : "An i32"} holds whole numbers from ${min} to ${max}.`;
  const what = `a number outside what ${type === "u32" ? "a u32" : "an i32"} can hold`;
  throw new Unsupported(span, what, advice);
}

function inRange(value: number, type: NumberType, span: Span): number {
  const { min, max } = RANGE[type];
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
export const invert = (value: number, type: NumberType) =>
  type === "u32" ? RANGE.u32.max - value : ~value;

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
