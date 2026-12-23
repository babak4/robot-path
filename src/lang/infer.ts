// The types that the checker works with, and how they are worked out. A type variable
// stands for a type that is not yet known.
import type { RustType } from "./types";

// An int is a whole number whose type is not settled yet. Uses of it settle it, and
// one that nothing settles is an i32.
// An open one is not even known to be a number. Anything settles it.
type IntVar = { kind: "int"; settled: Ty | null };
type Open = { kind: "open"; settled: Ty | null };
export type Ty = { kind: "u32" | "i32" | "bool" | "unit" | "never" | "error" } | IntVar | Open;

export const U32: Ty = { kind: "u32" };
export const I32: Ty = { kind: "i32" };
export const BOOL: Ty = { kind: "bool" };
export const UNIT: Ty = { kind: "unit" };
export const NEVER: Ty = { kind: "never" };
export const ERROR: Ty = { kind: "error" };

export const newInt = (): Ty => ({ kind: "int", settled: null });

const settledAs = (ty: Ty): Ty | null =>
  ty.kind === "int" || ty.kind === "open" ? ty.settled : null;

export function resolve(ty: Ty): Ty {
  let end = ty;
  for (let next = settledAs(end); next; next = settledAs(end)) end = next;
  // Points every link on the way straight at the end, or a long program would walk an
  // ever longer chain.
  let link = ty;
  while (link !== end && (link.kind === "int" || link.kind === "open") && link.settled) {
    const next: Ty = link.settled;
    link.settled = end;
    link = next;
  }
  return end;
}

export const isNumber = (ty: Ty) => ["u32", "i32", "int"].includes(resolve(ty).kind);

// Makes two types the same, if they can be. An error goes with anything.
export function unify(first: Ty, second: Ty): boolean {
  const a = resolve(first);
  const b = resolve(second);
  if (a === b || a.kind === "error" || b.kind === "error") return true;
  if (a.kind === "open") a.settled = b;
  else if (b.kind === "open") b.settled = a;
  else if (a.kind === "int" && isNumber(b)) a.settled = b;
  else if (b.kind === "int" && isNumber(a)) b.settled = a;
  else return a.kind === b.kind;
  return true;
}

// Whether a value may be used where another type is wanted.
export const coerce = (actual: Ty, wanted: Ty) =>
  resolve(actual).kind === "never" || unify(actual, wanted);

export function inWords(ty: Ty): string {
  const { kind } = resolve(ty);
  if (kind === "u32") return "a u32";
  if (kind === "i32") return "an i32";
  if (kind === "bool") return "true or false";
  if (kind === "int") return "a whole number";
  return "nothing";
}

// Settles a type for good, and gives it as Rust writes it, if Rust has a word for it.
export function written(ty: Ty): RustType | null {
  const settled = resolve(ty);
  if (settled.kind === "int") settled.settled = I32;
  const { kind } = resolve(ty);
  return kind === "u32" || kind === "i32" || kind === "bool" || kind === "unit" ? { kind } : null;
}
