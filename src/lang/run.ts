import type { BlockExpr, Program, Variable } from "./ast";
import { checkBorrows } from "./borrows";
import { lower } from "./cfg";
import { checkNames } from "./check";
import { checkConstants, checkReach } from "./constants";
import { Flow } from "./flow";
import { interpret } from "./interpret";
import { checkBrackets, lex, Unsupported } from "./lexer";
import { checkMoves, lendErrors } from "./moves";
import { parse } from "./parser";
import type { CommandSignature, Diagnostic, RunResult, RustType, Span } from "./types";
import { typecheck } from "./typecheck";

// rustc holds back the errors of values that moved, and then those of a lack of mut,
// until it has given all the others.
const held = ({ code }: Diagnostic) => (code === "E0382" ? 1 : code === "E0596" ? 2 : 0);

// Of errors that it comes to at once: a second value, then a clash with a loan, then a
// value that has none yet.
const rank = ({ code }: Diagnostic) => (code === "E0384" ? 0 : code === "E0381" ? 2 : 1);

// A variable given back that may have no value, and whose reference may point to something
// of the function's own, gets two errors at one place. Their order hangs on how rustc
// shares the code that leaves a function, which we do not follow.
function unordered(moves: Diagnostic[], borrows: Diagnostic[]): void {
  const returned = new Set(
    borrows
      // Borrowed somewhere else, and so held in a variable.
      .filter(
        ({ code, span, related }) => code === "E0515" && related[0]?.span.start !== span.start,
      )
      .map(({ span }) => `${span.start}:${span.end}`),
  );
  const both = moves.find(
    ({ code, span }) => code === "E0381" && returned.has(`${span.start}:${span.end}`),
  );
  if (both) throw new Unsupported(both.span, "a reference given back that may have no value");
}

// The ownership errors of one body, sorted by where they are, as rustc sorts them. Two
// that mark the same text stay in the order that rustc comes to them.
function ownershipErrors(body: BlockExpr, parameters: Variable[], result: RustType) {
  const flow = new Flow(lower(body, parameters, result));
  const found = new Map<Diagnostic, number>();
  const { errors: moved, lends } = checkMoves(flow, found);
  const { errors: borrows, silenced } = checkBorrows(flow, lends, found);
  const moves = [...moved, ...lendErrors(lends, silenced)];
  // A += reads before it writes. When the read may not happen, rustc says no more of it.
  const unread = new Set(
    borrows.filter(({ code }) => code === "E0503").map(({ span }) => `${span.start}:${span.end}`),
  );
  const kept = moves.filter(
    ({ code, span }) => code !== "E0384" || !unread.has(`${span.start}:${span.end}`),
  );
  unordered(moves, borrows);
  const at = (error: Diagnostic) => found.get(error) ?? Number.MAX_SAFE_INTEGER;
  return [...kept, ...borrows].sort(
    (a, b) =>
      a.span.start - b.span.start ||
      a.span.end - b.span.end ||
      held(a) - held(b) ||
      at(a) - at(b) ||
      rank(a) - rank(b),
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
