// Values as commands are given them and give them back.
import type { Item, RustType, Value } from "./types";

// What a command gives back when nothing answers it: 0, false, "", a new item, or a list
// of defaults of the right length, which for a Vec is none. An Option gives None. null is (). newItem makes an item of a command type.
export function defaultValue(type: RustType, newItem: (type: string) => Item): Value | null {
  switch (type.kind) {
    case "unit":
      return null;
    case "u8":
    case "u32":
    case "usize":
    case "i32":
      return 0;
    case "bool":
      return false;
    case "str":
    case "String":
      return "";
    case "named":
      return newItem(type.name);
    case "ref":
      return defaultValue(type.to, newItem);
    case "slice":
    case "vec":
      return { list: [] };
    case "option":
      return { option: null };
    case "result":
      return { option: defaultValue(type.ok, newItem) };
    case "tuple":
      return { list: type.items.map((item) => defaultValue(item, newItem) ?? { list: [] }) };
    case "array":
      return {
        list: Array.from(
          { length: type.length },
          () => defaultValue(type.of, newItem) ?? { list: [] },
        ),
      };
  }
}

const isItem = (value: object): value is Item => "id" in value;

// Two values are the same if they are equal, or are the same item.
export function sameValue(a: Value | null | undefined, b: Value | null | undefined): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return a === b;
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  if (isItem(a)) return isItem(b) && a.id === b.id && a.type === b.type;
  if ("list" in a) {
    return (
      "list" in b &&
      a.list.length === b.list.length &&
      a.list.every((value, index) => sameValue(value, b.list[index]))
    );
  }
  if ("option" in a) return "option" in b && sameValue(a.option, b.option);
  return false;
}

// The length of text as Rust counts it: in bytes of UTF-8.
export const utf8Length = (text: string) => new TextEncoder().encode(text).length;

// Rust's trim takes off what Unicode calls white space, at both ends.
export function trimRust(text: string): string {
  return text.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

// What a table says of a word of the player's. A word such as toString is found on every plain
// object, so the table itself must have it.
export function entry<T>(table: Partial<Record<string, T>>, word: string): T | undefined {
  return Object.hasOwn(table, word) ? table[word] : undefined;
}

// The name of a type with "a" or "an" before it, as it is said. A name of one letter is said as
// the letter, so it is "an S" and "a U".
export function aOrAn(name: string): string {
  const spoken = name.length === 1 ? /^[AEFHILMNORSX]/ : /^(?!Uni|Use)[AEIOU]/;
  return `${spoken.test(name) ? "an" : "a"} ${name}`;
}

// Whether a value of this type is copied when it is given to something else, and not moved.
export function isCopy(type: RustType | null): boolean {
  switch (type?.kind) {
    case "String":
    case "named":
    case "result":
    case "vec":
      return false;
    case "ref":
      return !type.mutable;
    case "option":
      return isCopy(type.of);
    default:
      return true;
  }
}

// Whether a value of this type is or has in it a reference.
export function holdsRef(type: RustType | null): boolean {
  return type?.kind === "ref" || (type?.kind === "option" && holdsRef(type.of));
}
