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
  const body = result.kind === "named" ? ` ${result.name} ` : "";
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
