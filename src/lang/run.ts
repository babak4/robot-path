import type { BlockExpr, FunctionItem, Program, Variable } from "./ast";
import { checkBorrows } from "./borrows";
import { lower } from "./cfg";
import { checkNames, lends as lendsFrom } from "./check";
import { checkConstants, checkReach } from "./constants";
import { Flow } from "./flow";
import { checkGivenBack } from "./given-back";
import { interpret } from "./interpret";
import { checkBrackets, lex, Unsupported } from "./lexer";
import { checkMatches } from "./match";
import { checkMoves, lendErrors, type Concerns } from "./moves";
import { parse } from "./parser";
import type { CommandSignature, Diagnostic, RunOptions, RunResult, RustType, Span } from "./types";
import { typecheck } from "./typecheck";

// rustc holds back the errors of values that moved, and then those of a lack of mut,
// until it has given all the others.
const held = ({ code }: Diagnostic) => (code === "E0382" ? 1 : code === "E0596" ? 2 : 0);

// Of errors that it comes to at once: a second value, then a clash with a loan, then a
// value that has none yet.
const rank = ({ code }: Diagnostic) => (code === "E0384" ? 0 : code === "E0381" ? 2 : 1);

// The ownership errors of one body, sorted by where they are, as rustc sorts them. Two
// that mark the same text stay in the order that rustc comes to them.
function ownershipErrors(
  body: BlockExpr,
  parameters: Variable[],
  result: RustType,
  item: FunctionItem | null,
) {
  const flow = new Flow(lower(body, parameters, result));
  const found = new Map<Diagnostic, number>();
  const concerns: Concerns = new Map();
  const { errors: moved, lends } = checkMoves(flow, found, concerns);
  // The parameters that the result may not borrow from, by the lifetimes of the function.
  const linked = item && lendsFrom(item);
  const apart = flow.graph.parameters.filter((_, index) => linked && !linked.includes(index));
  const borrowed = checkBorrows(flow, lends, found, concerns, apart);
  const { errors: borrows, silenced, lending } = borrowed;
  const moves = [...moved, ...lendErrors(lends, silenced, concerns, flow.hasLoop())];
  // A += reads before it writes. When the read may not happen, rustc says no more of it.
  const unread = new Set(
    borrows.filter(({ code }) => code === "E0503").map(({ span }) => `${span.start}:${span.end}`),
  );
  const kept = moves.filter(
    ({ code, span }) => code !== "E0384" || !unread.has(`${span.start}:${span.end}`),
  );
  const errors = [...kept, ...borrows];
  checkGivenBack(flow.graph, lending, errors, concerns);
  const at = (error: Diagnostic) => found.get(error) ?? Number.MAX_SAFE_INTEGER;
  return errors.sort(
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
// A body with an E0004 gets that in place of the ownership errors, as rustc stops there.
function checkOwnership(
  program: Program,
  failed: Set<BlockExpr>,
  notJudged: Span[],
  missing: Map<BlockExpr, Diagnostic[]>,
) {
  const unit: RustType = { kind: "unit" };
  const functions = program.functions.map((item) => ({
    body: item.body,
    item,
    result: item.result?.type ?? unit,
    parameters: item.params.map(({ variable }): Variable => variable),
    holds: (span: Span) => span.start >= item.nameSpan.start && span.start < item.body.span.end,
  }));
  const main = {
    body: program.body,
    item: null,
    result: unit,
    parameters: [],
    holds: (span: Span) => !functions.some(({ holds }) => holds(span)),
  };
  const errors: Diagnostic[] = [];
  const clean: BlockExpr[] = [];
  for (const { body, item, parameters, result, holds } of [main, ...functions]) {
    if (failed.has(body) || notJudged.some(holds)) continue;
    const uncovered = missing.get(body) ?? [];
    errors.push(...uncovered);
    if (uncovered.length > 0) continue;
    const found = ownershipErrors(body, parameters, result, item);
    if (found.length === 0) clean.push(body);
    errors.push(...found);
  }
  return { errors, clean };
}

function judge(source: string, commands: CommandSignature[], options: RunOptions): RunResult {
  const tokens = lex(source);
  checkBrackets(tokens);
  const { program, syntax } = parse(source, tokens, commands);

  // Syntax first, then names, then types, then ownership, then lints: rustc's order.
  const names = checkNames(program, commands);
  const unknown = names.filter(({ code }) => ["E0425", "E0422", "E0423"].includes(code ?? ""));
  const spans = unknown.map(({ span }) => span);
  const { errors, tooBig, failed } = typecheck(program, options.cloneable, spans);
  const overflows = checkConstants(program, failed);
  // These leave the ownership in the body where they are to be looked at: a pattern named
  // Some, and a type that is not there in a struct or after impl.
  const aside = program.unknownTypes.filter((one) => one.aside).map(({ span }) => span.start);
  const stops = names.filter(({ code, span }) => code !== "E0530" && !aside.includes(span.start));
  const skipped = [...stops.map(({ span }) => span), ...program.dropped];
  const ownership = checkOwnership(program, failed, skipped, checkMatches(program, failed));
  let diagnostics = [...syntax, ...names, ...errors, ...ownership.errors];
  // rustc goes on to its lints, which see only what can be reached. It can do this for a
  // body with nothing wrong even after a mistake in the syntax or in another body.
  checkReach(ownership.clean);
  // rustc's lints on sums come before those on numbers written too big. We have not
  // copied when rustc gives them alongside other errors.
  const [overflow] = overflows;
  if (overflow && diagnostics.length > 0) {
    throw new Unsupported(overflow.span, "a sum that gives a number too big for its type");
  }
  if (diagnostics.length === 0) diagnostics = [...overflows, ...tooBig];
  if (diagnostics.length > 0) return { kind: "error", diagnostics };

  return { kind: "trace", ...interpret(program, options.host) };
}

// options.host answers each command as it runs, such as a sensor that looks ahead.
export function run(
  source: string,
  commands: CommandSignature[],
  options: RunOptions = {},
): RunResult {
  try {
    return judge(source, commands, options);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    const { span, what, advice } = error;
    return { kind: "unsupported", span, what, ...(advice ? { advice } : {}) };
  }
}
