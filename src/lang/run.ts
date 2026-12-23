import { checkNames } from "./check";
import { checkConstants, checkReach } from "./constants";
import { interpret } from "./interpret";
import { checkBrackets, lex, Unsupported } from "./lexer";
import { parse } from "./parser";
import type { CommandSignature, RunResult } from "./types";
import { typecheck } from "./typecheck";

function judge(source: string, commands: CommandSignature[]): RunResult {
  const tokens = lex(source);
  checkBrackets(tokens);
  const { program, syntax } = parse(source, tokens, commands);

  // Syntax first, then names, then types, then lints: rustc's order.
  const names = checkNames(program, commands);
  const { errors, tooBig } = typecheck(program);
  checkConstants(program);
  let diagnostics = [...syntax, ...names, ...errors];
  if (diagnostics.length === 0) {
    // rustc goes on to its lints, which see only what can be reached.
    checkReach(program);
    diagnostics = tooBig;
  }
  if (diagnostics.length > 0) return { kind: "error", diagnostics };

  return { kind: "trace", ...interpret(program) };
}

export function run(source: string, commands: CommandSignature[]): RunResult {
  try {
    return judge(source, commands);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    const { span, what, advice } = error;
    return { kind: "unsupported", span, what, ...(advice ? { advice } : {}) };
  }
}
