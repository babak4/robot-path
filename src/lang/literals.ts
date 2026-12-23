// Every number written in the program, and those that are too big for their type.
import type { NumberExpr } from "./ast";
import { inWords, resolve, type Ty } from "./infer";
import { digits, Unsupported } from "./lexer";
import type { Diagnostic } from "./types";

export type Literal = {
  expr: NumberExpr;
  ty: Ty;
  negated: boolean;
  givenTo: string | null;
  excludedEnd: boolean; // written after ".."
};

const MAXIMUM = { u32: 4294967295n, i32: 2147483647n };

// rustc looks for numbers that are too big only once everything else is right.
export function numbersTooBig(literals: Literal[]): Diagnostic[] {
  const tooBig = literals.flatMap(({ expr, ty, negated, givenTo, excludedEnd }) => {
    const type = resolve(ty).kind === "u32" ? "u32" : "i32";
    const max = MAXIMUM[type] + (negated ? 1n : 0n);
    const value = BigInt(digits(expr.text));
    if (value <= max) return [];
    // rustc words this one differently, and marks the whole range.
    if (excludedEnd && value === max + 1n) {
      throw new Unsupported(expr.token, "a range that ends one past the largest number");
    }
    const plain = givenTo
      ? `${expr.text} is too big for ${givenTo}. The largest number it can take is ${MAXIMUM[type]}.`
      : `${expr.text} is too big for ${inWords(ty)}. The largest ${type} is ${MAXIMUM[type]}.`;
    const message = `literal out of range for \`${type}\``;
    return [{ code: "overflowing_literals", message, plain, span: expr.token, related: [] }];
  });
  return tooBig.sort((a, b) => a.span.start - b.span.start);
}
