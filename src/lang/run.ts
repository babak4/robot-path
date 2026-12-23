import { checkCalls, checkNumbers } from "./check";
import { checkBrackets, digits, lex, Unsupported } from "./lexer";
import { parse } from "./parser";
import { TICK_LIMIT, type CommandSignature, type RunResult } from "./types";

function judge(source: string, commands: CommandSignature[]): RunResult {
  const tokens = lex(source);
  checkBrackets(tokens);
  const { calls, syntax } = parse(source, tokens, commands);

  // Syntax first, then names and counts, then lints: rustc's order.
  let diagnostics = [...syntax, ...checkCalls(calls, commands)];
  if (diagnostics.length === 0) diagnostics = checkNumbers(calls);
  if (diagnostics.length > 0) return { kind: "error", diagnostics };

  const events = calls.slice(0, TICK_LIMIT).map(({ name, args, span }, index) => ({
    tick: index + 1,
    command: name.text,
    args: args.map((arg) => Number(digits(arg.text))),
    result: null,
    span,
  }));
  const stopped = calls.length > TICK_LIMIT ? "tickLimit" : "finished";
  return { kind: "trace", events, stopped };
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
