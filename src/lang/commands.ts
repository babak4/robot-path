import type { CommandSignature, RustType } from "./types";

export function rustType(type: RustType): string {
  if (type.kind === "named") return type.name;
  if (type.kind === "ref") return `&${type.mutable ? "mut " : ""}${rustType(type.to)}`;
  return type.kind === "unit" ? "()" : type.kind;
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
  };
  for (const { params, result } of commands) {
    params.forEach((param) => add(param.type));
    add(result);
  }
  return [...names];
}

// A command as rustc needs it: it must compile, and give no warning.
function standIn(command: CommandSignature): string {
  const { result } = command;
  // The same defaults a command gives in our interpreter with no host.
  const defaults: Partial<Record<RustType["kind"], string>> = { u32: "0", i32: "0", bool: "false" };
  const value = result.kind === "named" ? result.name : defaults[result.kind];
  const body = value === undefined ? "" : ` ${value} `;
  return `#[allow(dead_code, unused_variables)]\n${rustSignature(command)} {${body}}\n`;
}

// The player's program as a whole Rust file, so that rustc can judge it.
// A rustc line minus lineOffset is a line of the player's program.
export function wrapForRustc(
  source: string,
  commands: CommandSignature[],
): { program: string; lineOffset: number } {
  const types = commandTypes(commands)
    .map((name) => `#[allow(dead_code)]\nstruct ${name};\n`)
    .join("");
  const before = `${types}${commands.map(standIn).join("")}fn main() {\n`;
  return { program: `${before}${source}\n}\n`, lineOffset: before.split("\n").length - 1 };
}

function typeFrom(text: string): RustType {
  const written = text.trim();
  if (written.startsWith("&mut ")) {
    return { kind: "ref", mutable: true, to: typeFrom(written.slice(5)) };
  }
  if (written.startsWith("&"))
    return { kind: "ref", mutable: false, to: typeFrom(written.slice(1)) };
  if (written === "u32" || written === "i32" || written === "bool") return { kind: written };
  if (written === "()") return { kind: "unit" };
  if (/^[A-Z]\w*$/.test(written)) return { kind: "named", name: written };
  throw new Error(`A command type that the game does not know: ${written}`);
}

// A command from its Rust signature, such as "fn tune(frequency: u32)". givenTo finishes
// "you gave crate_a to ...", and goes on each parameter that takes an item by value.
export function command(rust: string, givenTo?: string): CommandSignature {
  const found = /^fn\s+(\w+)\s*\((.*)\)\s*(?:->\s*(.+))?$/.exec(rust.trim());
  if (!found) throw new Error(`Not a command signature: ${rust}`);
  const [, name = "", list = "", result] = found;
  const params = list
    .split(",")
    .map((param) => param.trim())
    .filter((param) => param !== "")
    .map((param) => {
      const [paramName = "", type = ""] = param.split(":");
      const parsed = typeFrom(type);
      return {
        name: paramName.trim(),
        type: parsed,
        ...(givenTo && parsed.kind === "named" ? { givenTo } : {}),
      };
    });
  return { name, params, result: result ? typeFrom(result) : { kind: "unit" } };
}
