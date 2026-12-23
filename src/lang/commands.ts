import type { CommandSignature } from "./types";

export function rustSignature(command: CommandSignature): string {
  const params = command.params.map((param) => `${param.name}: ${param.type}`).join(", ");
  return `fn ${command.name}(${params})`;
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

// The player's program as a whole Rust file, so that rustc can judge it.
// A rustc line minus lineOffset is a line of the player's program.
export function wrapForRustc(
  source: string,
  commands: CommandSignature[],
): { program: string; lineOffset: number } {
  const standIns = commands
    .map((command) => `#[allow(dead_code, unused_variables)]\n${rustSignature(command)} {}\n`)
    .join("");
  const before = `${standIns}fn main() {\n`;
  return { program: `${before}${source}\n}\n`, lineOffset: before.split("\n").length - 1 };
}
