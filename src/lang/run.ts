import type { BlockExpr, Program, Variable } from "./ast";
import { checkBorrows } from "./borrows";
import { lower } from "./cfg";
import { checkNames } from "./check";
import { checkConstants, checkReach } from "./constants";
import { Flow } from "./flow";
import { interpret } from "./interpret";
import { checkBrackets, lex, Unsupported } from "./lexer";
import { checkMoves } from "./moves";
import { parse } from "./parser";
import type { CommandSignature, Diagnostic, RunResult, RustType, Span } from "./types";
import { typecheck } from "./typecheck";

// Where two errors mark the same text, rustc gives them in this order: a second value,
// then a clash with a loan, then a value that has none yet, then a reference that outlives
// its value, which it finds later. It keeps the values that moved, and then a lack of mut,
// until all of those are given.
function order({ code }: Diagnostic): number {
  if (code === "E0384") return 0;
  if (code === "E0381") return 2;
  if (code === "E0515" || code === "E0597") return 3;
  if (code === "E0382") return 4;
  return code === "E0596" ? 5 : 1;
}

// The ownership errors of one body, sorted by where they are, as rustc sorts them.
function ownershipErrors(body: BlockExpr, parameters: Variable[], result: RustType) {
  const flow = new Flow(lower(body, parameters, result));
  const moves = checkMoves(flow);
  const borrows = checkBorrows(flow, moves);
  // A += reads before it writes. When the read may not happen, rustc says no more of it.
  const unread = new Set(
    borrows.filter(({ code }) => code === "E0503").map(({ span }) => `${span.start}:${span.end}`),
  );
  const kept = moves.filter(
    ({ code, span }) => code !== "E0384" || !unread.has(`${span.start}:${span.end}`),
  );
  return [...kept, ...borrows].sort(
    (a, b) => a.span.start - b.span.start || a.span.end - b.span.end || order(a) - order(b),
  );
}

// rustc looks at moves and loans only in a body that has no other error, and takes the
// main program first and then each function. notJudged holds the places of the errors
// found before the type checker ran, and failed the bodies that the type checker found
// errors in. clean gets the bodies that were looked at and had nothing wrong.
function checkOwnership(program: Program, failed: Set<BlockExpr>, notJudged: Span[]) {
  const unit: RustType = { kind: "unit" };
  const functions = program.functions.map(({ nameSpan, body, params, result }) => ({
    body,
    result: result?.type ?? unit,
    parameters: params.map(({ variable }): Variable => variable),
    holds: (span: Span) => span.start >= nameSpan.start && span.start < body.span.end,
  }));
  const main = {
    body: program.body,
    result: unit,
    parameters: [],
    holds: (span: Span) => !functions.some(({ holds }) => holds(span)),
  };
  const errors: Diagnostic[] = [];
  const clean: BlockExpr[] = [];
  for (const { body, parameters, result, holds } of [main, ...functions]) {
    if (failed.has(body) || notJudged.some(holds)) continue;
    const found = ownershipErrors(body, parameters, result);
    if (found.length === 0) clean.push(body);
    errors.push(...found);
  }
  return { errors, clean };
}

function judge(source: string, commands: CommandSignature[]): RunResult {
  const tokens = lex(source);
  checkBrackets(tokens);
  const { program, syntax } = parse(source, tokens, commands);

  // Syntax first, then names, then types, then ownership, then lints: rustc's order.
  const names = checkNames(program, commands);
  const { errors, tooBig, failed } = typecheck(program);
  checkConstants(program);
  const skipped = [...names.map(({ span }) => span), ...program.dropped];
  const ownership = checkOwnership(program, failed, skipped);
  let diagnostics = [...syntax, ...names, ...errors, ...ownership.errors];
  // rustc goes on to its lints, which see only what can be reached. It can do this for a
  // body with nothing wrong even after a mistake in the syntax or in another body.
  checkReach(ownership.clean);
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
