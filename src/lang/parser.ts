import { wants } from "./commands";
import { digits, U32_MAX, Unsupported, type Token } from "./lexer";
import type { CommandSignature, Diagnostic, Span } from "./types";

// A call of the form name(1, 2). span covers all of it.
export type Call = { name: Token; args: Token[]; span: Span };

export type Parsed = {
  calls: Call[]; // the calls whose names and values rustc would go on to check
  syntax: Diagnostic[];
};

const KEYWORDS = new Set(
  (
    "_ Self abstract as async await become box break const continue crate do dyn else enum " +
    "extern false final fn for gen if impl in let loop macro match mod move mut override " +
    "priv pub ref return self static struct super trait true try type typeof unsafe unsized " +
    "use virtual where while yield"
  ).split(" "),
);

// Keywords for which rustc asks for a ";" when they start the next line.
const STARTS_STATEMENT = new Set(
  "break const continue enum false fn for if impl let loop match mod pub return static struct trait true type unsafe use while".split(
    " ",
  ),
);

// Words Rust keeps back for later. rustc says so when it finds one.
const RESERVED = new Set(
  "abstract become box do final gen macro override priv try typeof unsized virtual yield".split(
    " ",
  ),
);

function isKeyword(text: string): boolean {
  return KEYWORDS.has(text);
}

function found(token: Token): string {
  const word = `\`${token.text}\``;
  if (RESERVED.has(token.text)) return `reserved keyword ${word}`;
  return isKeyword(token.text) ? `keyword ${word}` : word;
}

// rustc's two messages differ: it can tell a forgotten ";" from a new line.
function missingSemicolon(call: Call, close: Span, next: Token, sameLine: boolean): Diagnostic {
  const rest = "so Rust knows where one instruction stops and the next one starts.";
  if (sameLine) {
    return {
      code: null,
      message: `expected one of \`.\`, \`;\`, \`?\`, \`}\`, or an operator, found ${found(next)}`,
      plain: `Line ${close.line} needs a semicolon after the call to ${call.name.text}, ${rest}`,
      span: next.span,
      related: [],
    };
  }
  return {
    code: null,
    message: `expected \`;\`, found ${found(next)}`,
    plain: `Line ${close.line} needs a semicolon at the end, ${rest}`,
    span: { start: close.end, end: close.end, line: close.line },
    related: [{ span: next.span, label: "unexpected token" }],
  };
}

// The call we suggest must itself compile.
function bracketHelp(command: CommandSignature, value: Token): string {
  const { name, params } = command;
  if (params.length === 0) return `${name} ${wants(command)}. Write it like this: ${name}().`;
  if (params.length > 1) return `${name} ${wants(command)}.`;
  const example = BigInt(digits(value.text)) > U32_MAX ? "3" : value.text;
  return `${name} needs brackets around what you give it, like this: ${name}(${example}).`;
}

function missingBrackets(command: CommandSignature, value: Token): Diagnostic {
  return {
    code: null,
    message: `expected one of \`!\`, \`.\`, \`::\`, \`;\`, \`?\`, \`{\`, \`}\`, or an operator, found \`${value.text}\``,
    plain: bracketHelp(command, value),
    span: value.span,
    related: [],
  };
}

// What a token is, when it turns up somewhere we do not expect it.
function describe(token: Token): string {
  if (token.text === "_") return "an underscore on its own";
  if (isKeyword(token.text)) return `the keyword ${token.text}`;
  if (token.kind === "word") return `the name ${token.text}`;
  if (token.kind === "number") return "a number on its own";
  if (token.text === "{" || token.text === "}") return "curly brackets";
  return `the ${token.text} sign`;
}

function describeValue(token: Token, next: Token | undefined): string {
  if (token.text === "-") return "a negative number";
  if (token.text === "true" || token.text === "false") return "a true or false value";
  if (token.kind === "word" && next?.text === "(") return "a call inside another call";
  if (token.kind === "word" && !isKeyword(token.text)) return "a name inside the brackets";
  return describe(token);
}

// Why a name that should start a call does not have its "(" next.
function notACall(name: Token, next: Token | undefined): Unsupported {
  if (next?.text === ".") {
    const advice = "Here, you call a function by its name alone, without a dot.";
    return new Unsupported(name.span, "a dot after a name", advice);
  }
  let what = "a name with no brackets after it";
  if (next?.text === "!") what = "a macro";
  else if (next?.kind === "word" && !isKeyword(next.text) && next.span.line === name.span.line) {
    what = "two names side by side";
  }
  return new Unsupported(name.span, what);
}

// Reads name(values) from tokens[at]. close is the index of its ")".
function parseCall(tokens: Token[], at: number, name: Token): { call: Call; close: number } {
  const open = tokens[at + 1];
  if (open?.text !== "(") throw notACall(name, open);
  const args: Token[] = [];
  let index = at + 2;
  // The brackets pair up, so the ")" is there to be found.
  for (let token = tokens[index]; token && token.text !== ")"; token = tokens[index]) {
    if (token.kind !== "number") {
      throw new Unsupported(token.span, describeValue(token, tokens[index + 1]));
    }
    args.push(token);
    index += 1;
    const after = tokens[index];
    if (after?.text === ",") index += 1;
    else if (after && after.text !== ")") {
      let what = "a calculation";
      if (after.text === ".") what = "a decimal number";
      else if (after.kind !== "punct") what = "two values with no comma between them";
      throw new Unsupported(after.span, what);
    }
  }
  const end = tokens[index]?.span.end ?? name.span.end;
  const span = { start: name.span.start, end, line: name.span.line };
  return { call: { name, args, span }, close: index };
}

export function parse(source: string, tokens: Token[], commands: CommandSignature[]): Parsed {
  const calls: Call[] = [];
  const syntax: Diagnostic[] = [];
  let at = 0;

  for (let name = tokens[at]; name; name = tokens[at]) {
    if (name.text === ";") {
      at += 1;
      continue;
    }
    if (name.kind !== "word" || isKeyword(name.text)) {
      // People who know some Rust may write a main. A step needs none.
      const isMain = name.text === "fn" && tokens[at + 1]?.text === "main";
      const advice = "You do not need main here. Write the instructions on their own.";
      throw new Unsupported(name.span, describe(name), isMain ? advice : undefined);
    }

    // walk 3; stops rustc here. Calls before it are still checked.
    const value = tokens[at + 1];
    const command = commands.find((candidate) => candidate.name === name.text);
    const missingOpening =
      command &&
      value?.kind === "number" &&
      value.span.line === name.span.line &&
      tokens[at + 2]?.text !== ".";
    if (missingOpening) {
      syntax.push(missingBrackets(command, value));
      return { calls, syntax };
    }

    const { call, close } = parseCall(tokens, at, name);
    const closeSpan = tokens[close]?.span ?? call.span;
    const next = tokens[close + 1];
    at = close + 1;
    if (!next || next.text === ";") {
      calls.push(call);
      continue;
    }

    // There is no ";". rustc drops this call and does not check it further.
    const sameLine = !source.slice(closeSpan.end, next.span.start).includes("\n");
    const isName = next.kind === "word" && !isKeyword(next.text);
    if (sameLine) {
      // "as" carries the expression on, and "_" has its own wording.
      const stops = next.kind === "word" && next.text !== "as" && next.text !== "_";
      if (!stops) throw new Unsupported(next.span, describe(next));
      syntax.push(missingSemicolon(call, closeSpan, next, true));
      return { calls, syntax };
    }
    if (!isName && !STARTS_STATEMENT.has(next.text)) {
      throw new Unsupported(next.span, describe(next));
    }
    syntax.push(missingSemicolon(call, closeSpan, next, false));
    // We do not read on past a keyword. What follows could define a name used
    // earlier, so no names are checked either.
    if (!isName) return { calls: [], syntax };
  }
  return { calls, syntax };
}
