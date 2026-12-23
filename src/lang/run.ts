import type { BlockExpr, Program, Variable } from "./ast";
import { lower } from "./cfg";
import { checkNames } from "./check";
import { checkConstants, checkReach } from "./constants";
import { interpret } from "./interpret";
import { checkBrackets, lex, Unsupported } from "./lexer";
import { checkMoves } from "./moves";
import { parse } from "./parser";
import type { CommandSignature, Diagnostic, RunResult, Span } from "./types";
import { typecheck } from "./typecheck";

// rustc looks at moves only in a body that has no other error, and takes the main program
// first and then each function. notJudged holds the places of the errors found before the
// type checker ran, and failed the bodies that the type checker found errors in.
// clean gets the bodies that were looked at and had nothing wrong.
function checkOwnership(program: Program, failed: Set<BlockExpr>, notJudged: Span[]) {
  const functions = program.functions.map(({ nameSpan, body, params }) => ({
    body,
    parameters: params.map(({ variable }): Variable => variable),
    holds: (span: Span) => span.start >= nameSpan.start && span.start < body.span.end,
  }));
  const main = {
    body: program.body,
    parameters: [],
    holds: (span: Span) => !functions.some(({ holds }) => holds(span)),
  };
  const errors: Diagnostic[] = [];
  const clean: BlockExpr[] = [];
  for (const { body, parameters, holds } of [main, ...functions]) {
    if (failed.has(body) || notJudged.some(holds)) continue;
    const found = checkMoves(lower(body, parameters));
    if (found.length === 0) clean.push(body);
    errors.push(...found);
  }
  return { errors, clean };
}

function judge(source: string, commands: CommandSignature[]): RunResult {
  const tokens = lex(source);
  checkBrackets(tokens);
  const { program, syntax } = parse(source, tokens, commands);

  // Syntax first, then names, then types, then moves, then lints: rustc's order.
  const names = checkNames(program, commands);
  const { errors, tooBig, failed } = typecheck(program);
  checkConstants(program);
  const skipped = [...names.map(({ span }) => span), ...program.dropped];
  const ownership = checkOwnership(program, failed, skipped);
  let diagnostics = [...syntax, ...names, ...errors, ...ownership.errors];
  // rustc goes on to its lints, which see only what can be reached. It can do this even
  // after a mistake in the syntax, or one in the moves of another body.
  if (names.length === 0 && errors.length === 0) checkReach(ownership.clean);
  if (diagnostics.length === 0) diagnostics = tooBig;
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
