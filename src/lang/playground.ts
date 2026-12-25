// The player's program as a whole Rust program for the Rust Playground, with a stand-in for
// each robot command that prints the call and gives back what the world gave.
import { commandTypes, rustSignature } from "./commands";
import type { CommandSignature, RunResult, RustType, Value } from "./types";
import { defaultValue, sameValue } from "./values";

// Text as Rust writes it between quotes.
const quoted = (text: string) =>
  `"${text
    .replace(/[\\"]/g, (char) => `\\${char}`)
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;

function inRust(value: Value, type: RustType): string {
  if (typeof value === "string") {
    return type.kind === "String" ? `String::from(${quoted(value)})` : quoted(value);
  }
  if (typeof value !== "object") return String(value);
  if ("id" in value) return `${value.type}(${value.id})`;
  if ("option" in value) {
    if (value.option === null || type.kind !== "option") return "None";
    return `Some(${inRust(value.option, type.of)})`;
  }
  const items = value.list.map((item, index) => {
    if (type.kind === "tuple") return inRust(item, type.items[index] ?? type);
    return inRust(item, "of" in type ? type.of : type);
  });
  if (type.kind === "tuple") return `(${items.join(", ")})`;
  return `${type.kind === "vec" ? "vec!" : ""}[${items.join(", ")}]`;
}

// What the command gives: one value, or one for each call. The last one repeats, and equal
// ones that follow each other share a line.
function resultLines(values: Value[], type: RustType): string {
  const runs: { value: Value; last: number }[] = [];
  values.forEach((value, index) => {
    const latest = runs.at(-1);
    if (latest && sameValue(latest.value, value)) latest.last = index;
    else runs.push({ value, last: index });
  });
  if (runs.length === 1) return `    let result = ${inRust(runs[0]?.value ?? 0, type)};\n`;
  const arms = runs.map(({ value, last }, index) => {
    const first = (runs[index - 1]?.last ?? -1) + 1;
    const calls =
      index === runs.length - 1 ? "_" : first === last ? `${first}` : `${first}..=${last}`;
    return `        ${calls} => ${inRust(value, type)},\n`;
  });
  return [
    "    static CALLS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);\n",
    "    let result = match CALLS.fetch_add(1, std::sync::atomic::Ordering::Relaxed) {\n",
    ...arms,
    "    };\n",
  ].join("");
}

function standIn(command: CommandSignature, results: Value[]): string {
  const { name, params, result } = command;
  const given = params.map((param) => `{${param.name}:?}`).join(", ");
  const head = `#[allow(dead_code)]\n${rustSignature(command)} {\n`;
  if (result.kind === "unit") return `${head}    println!("${name}(${given})");\n}\n`;
  const values =
    results.length > 0 ? results : [defaultValue(result, (type) => ({ type, id: 1 })) ?? 0];
  return `${head}${resultLines(values, result)}    println!("${name}(${given}) gives {result:?}");\n    result\n}\n`;
}

// results: what each command gave back in the player's run, in order, by its name.
export function wrapForPlayground(
  source: string,
  commands: CommandSignature[],
  results: Record<string, Value[]>,
  cloneable: string[] = [],
): string {
  const types = commandTypes(commands).map((name) => {
    const derive = cloneable.includes(name) ? "Clone, Debug" : "Debug";
    return `#[allow(dead_code)]\n#[derive(${derive})]\nstruct ${name}(u32);\n`;
  });
  // The player's program comes last, so that a quote or a bracket with no end is an error in
  // their own lines, and not in a stand-in.
  return [
    "// Stand-ins for the robot’s commands. Each one prints what it was asked to do.\n",
    "// Your program is at the bottom, in main.\n\n",
    [...types, ...commands.map((command) => standIn(command, results[command.name] ?? []))].join(
      "\n",
    ),
    "\n// Your program from Robot Path.\n",
    `fn main() {\n${source}\n}\n`,
  ].join("");
}

// What each command gave back in a run, for wrapForPlayground.
export function resultsOf(result: RunResult): Record<string, Value[]> {
  const found: Record<string, Value[]> = {};
  if (result.kind !== "trace") return found;
  for (const { command, result: value } of result.events) {
    if (command !== null && value !== null) (found[command] ??= []).push(value);
  }
  return found;
}
