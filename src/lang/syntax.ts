// Words and tokens as rustc and the player know them, and the one syntax error that is
// judged: an instruction with no ";" after it.
import { wants } from "./commands";
import { digits, U32_MAX, Unsupported, type Token } from "./lexer";
import type { CommandSignature, Diagnostic, Span } from "./types";

const KEYWORDS = new Set(
  (
    "_ Self abstract as async await become box break const continue crate do dyn else enum " +
    "extern false final fn for gen if impl in let loop macro match mod move mut override " +
    "priv pub ref return self static struct super trait true try type typeof unsafe unsized " +
    "use virtual where while yield"
  ).split(" "),
);

// Words Rust keeps back for later. rustc says so when it finds one.
const RESERVED = new Set(
  "abstract become box do final gen macro override priv try typeof unsized virtual yield".split(
    " ",
  ),
);

// Keywords for which rustc asks for a ";" when one comes next.
const STARTS_STATEMENT = new Set(
  "break const continue enum false fn for if impl let loop match mod pub return static struct trait true type unsafe use while".split(
    " ",
  ),
);

// rustc has advice of its own for these, with other words than ours.
const RUSTC_HAS_OTHER_WORDS = new Set(["and", "or", "not", "var"]);

// What a Python or JavaScript programmer may write where Rust has fn.
const OTHER_WORDS_FOR_FN = new Set(["def", "func", "function"]);

export const isKeyword = (text: string) => KEYWORDS.has(text);

export const isName = (token: Token | undefined): token is Token =>
  token?.kind === "word" && !isKeyword(token.text);

// What a token is, when it turns up somewhere we do not expect it.
export function describe(token: Token): string {
  if (token.text === "_") return "an underscore on its own";
  if (isKeyword(token.text)) return `the keyword ${token.text}`;
  if (token.kind === "word") return `the name ${token.text}`;
  if (token.kind === "number") return "a number on its own";
  if (token.kind === "string") return "text in quotes";
  if (token.text === "{" || token.text === "}") return "curly brackets";
  return `the ${token.text} sign`;
}

// How rustc names the token it found. There is none at the end of the program, where
// the stand-in main closes.
function found(token: Token | undefined): string {
  const word = `\`${token?.text ?? "}"}\``;
  if (token && RESERVED.has(token.text)) return `reserved keyword ${word}`;
  return token && isKeyword(token.text) ? `keyword ${word}` : word;
}

// The call we suggest must itself compile.
function bracketHelp(command: CommandSignature, value: Token): string {
  const { name, params } = command;
  if (params.length === 0) return `${name} ${wants(command)}. Write it like this: ${name}().`;
  if (params.length > 1) return `${name} ${wants(command)}.`;
  const example = BigInt(digits(value.text)) > U32_MAX ? "3" : value.text;
  return `${name} needs brackets around what you give it, like this: ${name}(${example}).`;
}

export type Unfinished = {
  previous: Token; // the last token of the instruction
  next: Token | undefined; // undefined at the end of the program
  sameLine: boolean;
  isLet: boolean;
  openIf: boolean; // it ends with an if that could still be given an else
  field: boolean; // it ends with the name of a field, after a "."
  // It ends with the type after an "as". returned: that is part of what a return gives.
  cast: { returned: boolean } | null;
  call: string | null; // the function, when the instruction is a call
};

// Whether rustc stops at this token and asks for the ";", in the words used here.
// Anything else would carry the instruction on, or has a message of its own.
function stops({ next, sameLine, isLet }: Unfinished): boolean {
  // The program ends here.
  if (!next) return true;
  if (next.kind !== "word") return next.kind === "number" || ["{", "}", "!"].includes(next.text);
  // "as" carries the expression on, "_" has its own wording and let has an else.
  if (next.text === "as" || next.text === "_" || (isLet && next.text === "else")) return false;
  return sameLine || !isKeyword(next.text) || STARTS_STATEMENT.has(next.text);
}

// Throws where we do not know what rustc would say instead.
function checkJudged(unfinished: Unfinished): void {
  const { previous, next, sameLine } = unfinished;
  for (const token of [previous, next]) {
    if (token && (RUSTC_HAS_OTHER_WORDS.has(token.text) || token.kind === "string")) {
      throw new Unsupported(token.span, describe(token));
    }
  }
  if (next && !stops(unfinished)) throw new Unsupported(next.span, describe(next));
  // A type and then ! is a macro to rustc, even on the next line.
  if (unfinished.cast && next?.text === "!") throw new Unsupported(next.span, describe(next));
  const afterKeyword = isKeyword(previous.text) && !["true", "false"].includes(previous.text);
  if (sameLine && afterKeyword) throw new Unsupported(previous.span, describe(previous));
}

const quoted = (signs: (string | false)[]) =>
  signs.flatMap((sign) => (sign ? [`\`${sign}\``] : []));

// After a type rustc could read on into it: a macro, what the type takes in brackets, a
// path or <. It only speaks of operators when the "as" is inside what a return gives.
function afterType(isLet: boolean, returned: boolean): string {
  const list = quoted(["!", "(", ".", "::", ";", "<", "?", isLet ? "else" : "}"]);
  if (returned) return `${list.join(", ")}, or an operator`;
  return `${list.slice(0, -1).join(", ")}, or ${list.at(-1)}`;
}

// The things rustc says it could have read instead, on the same line.
function expected({ previous, isLet, openIf, cast, field }: Unfinished): string {
  if (cast) return afterType(isLet, cast.returned);
  // After a field rustc could read the "(" of a call.
  if (field) {
    const list = quoted(["(", ".", "::", ";", "?", isLet || openIf ? "else" : "}"]);
    return `${list.join(", ")}, or an operator`;
  }
  // After a bare name rustc could also read a macro, a path or a struct.
  const bare = isName(previous);
  const list = quoted([
    bare && "!",
    ".",
    bare && "::",
    ";",
    "?",
    (isLet || openIf) && "else",
    bare && "{",
    !isLet && "}",
  ]);
  return `${list.join(", ")}, or an operator`;
}

function advice(unfinished: Unfinished, commands: CommandSignature[]): string {
  const { previous, next, sameLine, call } = unfinished;
  const rest = "so Rust knows where one instruction stops and the next one starts.";
  const line = previous.span.line;
  if (!sameLine || !next) return `line ${line} needs a semicolon at the end, ${rest}`;
  const command = commands.find(({ name }) => name === previous.text);
  if (command && next.kind === "number") return bracketHelp(command, next);
  if (OTHER_WORDS_FOR_FN.has(previous.text)) {
    return `in Rust, you make a function with fn. Line ${line} uses another word.`;
  }
  const where = call ? `after the call to ${call}` : `before ${next.text}`;
  return `line ${line} needs a semicolon ${where}, ${rest}`;
}

// rustc's two messages differ: it can tell a forgotten ";" from a new line.
export function missingSemicolon(unfinished: Unfinished, commands: CommandSignature[]): Diagnostic {
  checkJudged(unfinished);
  const { previous, next, sameLine } = unfinished;
  const plain = advice(unfinished, commands);
  if (sameLine && next) {
    const message = `expected one of ${expected(unfinished)}, found ${found(next)}`;
    return { code: null, message, plain, span: next.span, related: [] };
  }
  const { end, line } = previous.span;
  const after: Span = { start: end, end, line };
  const related = next ? [{ span: next.span, label: "unexpected token" }] : [];
  return {
    code: null,
    message: `expected \`;\`, found ${found(next)}`,
    plain,
    span: after,
    related,
  };
}
