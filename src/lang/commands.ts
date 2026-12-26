import type { CommandSignature, RustType } from "./types";

export function rustType(type: RustType): string {
  switch (type.kind) {
    case "named":
      return type.name;
    case "ref":
      return `&${type.mutable ? "mut " : ""}${rustType(type.to)}`;
    case "unit":
      return "()";
    case "tuple":
      return `(${type.items.map(rustType).join(", ")})`;
    case "array":
      return `[${rustType(type.of)}; ${type.length}]`;
    case "slice":
      return `[${rustType(type.of)}]`;
    case "vec":
      return `Vec<${rustType(type.of)}>`;
    case "option":
      return `Option<${rustType(type.of)}>`;
    case "result":
      return `Result<${rustType(type.ok)}, ParseIntError>`;
    default:
      return type.kind;
  }
}

export function rustSignature(command: CommandSignature): string {
  const params = command.params.map((param) => `${param.name}: ${rustType(param.type)}`).join(", ");
  const result = command.result.kind === "unit" ? "" : ` -> ${rustType(command.result)}`;
  return `fn ${command.name}(${params})${result}`;
}

export function list(words: string[]): string {
  const last = words.at(-1) ?? "";
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${last}` : last;
}

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

// What a command wants between its brackets, in words for the player.
export function wants(command: CommandSignature): string {
  if (command.params.length === 0) return "takes nothing in its brackets";
  const names = list(command.params.map((param) => param.name));
  return `needs ${count(command.params.length, "value")} in its brackets: ${names}`;
}

// The command types that the commands take or give back, such as Crate.
export function commandTypes(commands: CommandSignature[]): string[] {
  const names = new Set<string>();
  const add = (type: RustType) => {
    if (type.kind === "named") names.add(type.name);
    else if (type.kind === "ref") add(type.to);
    else if ("of" in type) add(type.of);
    else if (type.kind === "tuple") type.items.forEach(add);
  };
  for (const { params, result } of commands) {
    params.forEach((param) => add(param.type));
    add(result);
  }
  return [...names];
}

// The same default a command gives in our interpreter with no host, as Rust writes it.
// null: () or a reference, which a stand-in cannot make.
function defaultInRust(type: RustType): string | null {
  switch (type.kind) {
    case "unit":
    case "ref":
      return null;
    case "u8":
    case "u32":
    case "usize":
    case "i32":
      return "0";
    case "bool":
      return "false";
    case "str":
    case "slice":
    case "result":
      return null;
    case "vec":
      return "Vec::new()";
    case "option":
      return "None";
    case "String":
      return "String::new()";
    case "named":
      return type.name;
    case "tuple": {
      const items = type.items.map(defaultInRust);
      return items.every((item) => item !== null) ? `(${items.join(", ")})` : null;
    }
    case "array": {
      const item = defaultInRust(type.of);
      if (item === null) return null;
      return `[${Array.from({ length: type.length }, () => item).join(", ")}]`;
    }
  }
}

// A command as rustc needs it: it must compile, and give no warning.
function standIn(command: CommandSignature): string {
  const value = defaultInRust(command.result);
  const body = value === null ? "" : ` ${value} `;
  return `#[allow(dead_code, unused_variables)]\n${rustSignature(command)} {${body}}\n`;
}

// The player's program as a whole Rust file, so that rustc can judge it.
// A rustc line minus lineOffset is a line of the player's program. cloneable names the
// command types that have .clone().
export function wrapForRustc(
  source: string,
  commands: CommandSignature[],
  cloneable: string[] = [],
): { program: string; lineOffset: number } {
  const types = commandTypes(commands)
    .map((name) => {
      const derive = cloneable.includes(name) ? "#[derive(Clone)]\n" : "";
      return `#[allow(dead_code)]\n${derive}struct ${name};\n`;
    })
    .join("");
  const before = `${types}${commands.map(standIn).join("")}fn main() {\n`;
  return { program: `${before}${source}\n}\n`, lineOffset: before.split("\n").length - 1 };
}

// Splits text at the commas that are not inside brackets.
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  [...text].forEach((char, index) => {
    if ("([<".includes(char)) depth += 1;
    else if (")]>".includes(char)) depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  });
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

const SIMPLE = ["u8", "u32", "usize", "i32", "bool", "String"] as const;

function typeFrom(text: string): RustType {
  const written = text.trim();
  const unknown = () => new Error(`A command type that the game does not know: ${written}`);
  if (written.startsWith("&mut ")) {
    return { kind: "ref", mutable: true, to: typeFrom(written.slice(5)) };
  }
  if (written === "&str") return { kind: "ref", mutable: false, to: { kind: "str" } };
  if (written.startsWith("&"))
    return { kind: "ref", mutable: false, to: typeFrom(written.slice(1)) };
  const simple = SIMPLE.find((name) => name === written);
  if (simple) return { kind: simple };
  if (written === "()") return { kind: "unit" };
  if (written.startsWith("(") && written.endsWith(")")) {
    const items = splitTop(written.slice(1, -1)).map(typeFrom);
    if (items.length < 2 || items.length > 3) throw unknown();
    return { kind: "tuple", items };
  }
  const array = /^\[(.+);\s*(\d+)\s*\]$/.exec(written);
  if (array) {
    const [, of = "", length = ""] = array;
    return { kind: "array", of: typeFrom(of), length: Number(length) };
  }
  const slice = /^\[([^;]+)\]$/.exec(written);
  if (slice) return { kind: "slice", of: typeFrom(slice[1] ?? "") };
  const holder = /^(Vec|Option)<(.+)>$/.exec(written);
  if (holder) {
    return { kind: holder[1] === "Vec" ? "vec" : "option", of: typeFrom(holder[2] ?? "") };
  }
  if (/^[A-Z]\w*$/.test(written)) return { kind: "named", name: written };
  throw unknown();
}

// A command from its Rust signature, such as "fn tune(frequency: u32)". givenTo finishes
// "you gave crate_a to ...", and goes on each parameter that takes an item by value.
export function command(rust: string, givenTo?: string): CommandSignature {
  const found = /^fn\s+(\w+)\s*\((.*?)\)\s*(?:->\s*(.+))?$/.exec(rust.trim());
  if (!found) throw new Error(`Not a command signature: ${rust}`);
  const [, name = "", list = "", result] = found;
  const params = splitTop(list).map((param) => {
    const colon = param.indexOf(":");
    const paramName = colon < 0 ? param : param.slice(0, colon);
    const parsed = typeFrom(colon < 0 ? "" : param.slice(colon + 1));
    return {
      name: paramName.trim(),
      type: parsed,
      ...(givenTo && parsed.kind === "named" ? { givenTo } : {}),
    };
  });
  return { name, params, result: result ? typeFrom(result) : { kind: "unit" } };
}
