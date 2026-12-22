import type { CommandSignature } from "./types";

export function rustSignature(command: CommandSignature): string {
  const params = command.params.map((param) => `${param.name}: ${param.type}`).join(", ");
  return `fn ${command.name}(${params})`;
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
