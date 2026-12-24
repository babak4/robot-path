// The types that the checker works with, and how they are worked out. A type variable
// stands for a type that is not yet known.
import type { RustType } from "./types";
import { aOrAn } from "./values";

// An int is a whole number whose type is not settled yet. Uses of it settle it, and
// one that nothing settles is an i32.
// An open one is not even known to be a number. Anything settles it.
type IntVar = { kind: "int"; settled: Ty | null };
type Open = { kind: "open"; settled: Ty | null };
// named is a command type, such as Crate, or a struct of the player's, and ref is what & and &mut give.
export type Ty =
  | { kind: "u8" | "u32" | "usize" | "i32" | "bool" | "unit" | "never" | "error" }
  | { kind: "String" | "str" } // str only behind a &
  | { kind: "named"; name: string }
  | { kind: "ref"; mutable: boolean; to: Ty }
  | { kind: "result"; ok: Ty } // from .parse()
  | { kind: "tuple"; items: Ty[] }
  | { kind: "array"; of: Ty; length: number }
  | { kind: "slice"; of: Ty } // only behind a &
  | { kind: "vec" | "option"; of: Ty } // Vec<T> and Option<T>
  | IntVar
  | Open;

export const STRING: Ty = { kind: "String" };
export const STR: Ty = { kind: "ref", mutable: false, to: { kind: "str" } };
export const U8: Ty = { kind: "u8" };
export const U32: Ty = { kind: "u32" };
export const USIZE: Ty = { kind: "usize" };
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

export const NUMBER_KINDS = ["u8", "u32", "usize", "i32"] as const;
export type NumberKind = (typeof NUMBER_KINDS)[number];
export const isNumberKind = (kind: string): kind is NumberKind =>
  (NUMBER_KINDS as readonly string[]).includes(kind);
export const isUnsigned = (ty: Ty) => ["u8", "u32", "usize"].includes(resolve(ty).kind);
export const isNumber = (ty: Ty) => {
  const { kind } = resolve(ty);
  return kind === "int" || isNumberKind(kind);
};

// Whether a type has this one somewhere inside it.
export function within(whole: Ty, part: Ty): boolean {
  const found = resolve(whole);
  if (found === part) return true;
  if ("of" in found) return within(found.of, part);
  if (found.kind === "ref") return within(found.to, part);
  if (found.kind === "result") return within(found.ok, part);
  return found.kind === "tuple" && found.items.some((item) => within(item, part));
}

// Whether something in a type is still open.
export function hasOpen(ty: Ty): boolean {
  const found = resolve(ty);
  if (found.kind === "open") return true;
  if ("of" in found) return hasOpen(found.of);
  return found.kind === "ref" && hasOpen(found.to);
}

// Whether a type is, or has inside it, one that could not be worked out. rustc says no more of
// how such a type fits.
export function holdsError(ty: Ty): boolean {
  const found = resolve(ty);
  if (found.kind === "error") return true;
  if ("of" in found) return holdsError(found.of);
  if (found.kind === "ref") return holdsError(found.to);
  if (found.kind === "result") return holdsError(found.ok);
  return found.kind === "tuple" && found.items.some(holdsError);
}

// What is still open in a value of a kind that has an error is not asked for.
export function spoil(ty: Ty): void {
  const found = resolve(ty);
  if (found.kind === "open") found.settled = ERROR;
  else if ("of" in found) spoil(found.of);
  else if (found.kind === "ref") spoil(found.to);
  else if (found.kind === "tuple") found.items.forEach(spoil);
}

// Makes two types the same, if they can be. An error goes with anything, and so does a type
// with one inside it.
export function unify(first: Ty, second: Ty): boolean {
  if (same(first, second)) return true;
  if (!holdsError(first) && !holdsError(second)) return false;
  spoil(first);
  spoil(second);
  return true;
}

function same(first: Ty, second: Ty): boolean {
  const a = resolve(first);
  const b = resolve(second);
  if (a === b) return true;
  if (a.kind === "error" || b.kind === "error") {
    spoil(a);
    spoil(b);
    return true;
  }
  // A type cannot have itself inside it.
  if (a.kind === "open" && within(b, a)) return false;
  if (b.kind === "open" && within(a, b)) return false;
  if (a.kind === "open") a.settled = b;
  else if (b.kind === "open") b.settled = a;
  else if (a.kind === "int" && isNumber(b)) a.settled = b;
  else if (b.kind === "int" && isNumber(a)) b.settled = a;
  else if (a.kind === "named") return b.kind === "named" && a.name === b.name;
  else if (a.kind === "result") return b.kind === "result" && unify(a.ok, b.ok);
  else if (a.kind === "tuple") {
    return (
      b.kind === "tuple" &&
      a.items.length === b.items.length &&
      a.items.every((item, index) => {
        const other = b.items[index];
        return other !== undefined && unify(item, other);
      })
    );
  } else if (a.kind === "array") {
    return b.kind === "array" && a.length === b.length && unify(a.of, b.of);
  } else if (a.kind === "slice" || a.kind === "vec" || a.kind === "option") {
    return b.kind === a.kind && unify(a.of, (b as { of: Ty }).of);
  } else if (a.kind === "ref") {
    return b.kind === "ref" && a.mutable === b.mutable && unify(a.to, b.to);
  } else return a.kind === b.kind;
  return true;
}

// Whether a reference to the first type can be given where a slice is wanted, and is then
// made into one.
export function becomesSlice(actual: Ty, wanted: Ty): boolean {
  const from = resolve(actual);
  const to = resolve(wanted);
  if (from.kind !== "ref" || to.kind !== "ref" || (to.mutable && !from.mutable)) return false;
  return ["array", "vec"].includes(resolve(from.to).kind) && resolve(to.to).kind === "slice";
}

// Whether a value may be used where another type is wanted.
export function coerce(actual: Ty, wanted: Ty): boolean {
  const from = resolve(actual);
  const to = resolve(wanted);
  if (from.kind === "never") return true;
  // A &String may be given where a &str is wanted.
  if (from.kind === "ref" && to.kind === "ref" && !to.mutable) {
    const inner = resolve(from.to);
    if (inner.kind === "String" && resolve(to.to).kind === "str") return true;
  }
  if (from.kind === "ref" && to.kind === "ref" && becomesSlice(from, to)) {
    const array = resolve(from.to);
    const slice = resolve(to.to);
    return "of" in array && "of" in slice && unify(array.of, slice.of);
  }
  // A &mut may be given where a & is wanted.
  if (from.kind === "ref" && to.kind === "ref" && from.mutable && !to.mutable) {
    return unify(from.to, to.to);
  }
  return unify(actual, wanted);
}

// A type as Rust writes it, for after & and &mut.
export function inRust(ty: Ty): string {
  const settled = resolve(ty);
  if (settled.kind === "named") return settled.name;
  if (settled.kind === "ref") {
    return `&${settled.mutable ? "mut " : ""}${inRust(settled.to)}`;
  }
  if (settled.kind === "unit") return "()";
  if (settled.kind === "result") return `Result<${inRust(settled.ok)}, ParseIntError>`;
  if (settled.kind === "tuple") return `(${settled.items.map(inRust).join(", ")})`;
  if (settled.kind === "array") return `[${inRust(settled.of)}; ${settled.length}]`;
  if (settled.kind === "slice") return `[${inRust(settled.of)}]`;
  if (settled.kind === "vec") return `Vec<${inRust(settled.of)}>`;
  if (settled.kind === "option") return `Option<${inRust(settled.of)}>`;
  return settled.kind === "int" || settled.kind === "open" ? "i32" : settled.kind;
}

// A type as rustc writes it in an error, where a number may not be settled yet.
export function inMessage(ty: Ty): string {
  const settled = resolve(ty);
  if (settled.kind === "int") return "{integer}";
  if (settled.kind === "open") return "_";
  if (settled.kind === "vec") return `Vec<${inMessage(settled.of)}>`;
  if (settled.kind === "option") return `Option<${inMessage(settled.of)}>`;
  if (settled.kind === "tuple") return `(${settled.items.map(inMessage).join(", ")})`;
  if (settled.kind === "ref") return `&${settled.mutable ? "mut " : ""}${inMessage(settled.to)}`;
  if (settled.kind === "slice") return `[${inMessage(settled.of)}]`;
  if (settled.kind === "array") return `[${inMessage(settled.of)}; ${settled.length}]`;
  return inRust(settled);
}

export function inWords(ty: Ty): string {
  const settled = resolve(ty);
  const { kind } = settled;
  if (settled.kind === "named") return aOrAn(settled.name);
  if (settled.kind === "ref" && resolve(settled.to).kind === "str") return "a &str";
  if (settled.kind === "ref") return inRust(settled);
  if (kind === "u8" || kind === "u32" || kind === "usize") return `a ${kind}`;
  if (kind === "i32") return "an i32";
  if (kind === "bool") return "true or false";
  if (kind === "String") return "a String";
  if (settled.kind === "tuple") return `a tuple ${inRust(settled)}`;
  if (settled.kind === "array") return `an array ${inRust(settled)}`;
  if (settled.kind === "slice") return `a slice ${inRust(settled)}`;
  if (settled.kind === "vec" || settled.kind === "option") {
    const what = settled.kind === "vec" ? "a Vec" : "an Option";
    if (hasOpen(settled.of)) return what;
    return `${what}, ${inRust(settled)}`;
  }
  if (kind === "result") return "a Result, which may hold a number or a problem";
  if (kind === "int") return "a whole number";
  return "nothing";
}

// Settles a type for good, and gives it as Rust writes it, if Rust has a word for it.
export function written(ty: Ty): RustType | null {
  const settled = resolve(ty);
  if (settled.kind === "int") settled.settled = I32;
  const end = resolve(ty);
  if (end.kind === "named") return { kind: "named", name: end.name };
  if (end.kind === "tuple") {
    const items = end.items.map(written);
    return items.every((item) => item !== null)
      ? { kind: "tuple", items: items as RustType[] }
      : null;
  }
  if (end.kind === "array") {
    const of = written(end.of);
    return of && { kind: "array", of, length: end.length };
  }
  if (end.kind === "slice" || end.kind === "vec" || end.kind === "option") {
    const of = written(end.of);
    return of && { kind: end.kind, of };
  }
  if (end.kind === "result") {
    const ok = written(end.ok);
    return ok && { kind: "result", ok };
  }
  if (end.kind === "ref") {
    const to = written(end.to);
    return to && { kind: "ref", mutable: end.mutable, to };
  }
  const { kind } = end;
  return isNumberKind(kind) ||
    kind === "bool" ||
    kind === "unit" ||
    kind === "String" ||
    kind === "str"
    ? { kind }
    : null;
}

// What a & refers to. A value that is not one is as it is.
export function behindShared(ty: Ty): Ty {
  const found = resolve(ty);
  return found.kind === "ref" && !found.mutable ? resolve(found.to) : found;
}
