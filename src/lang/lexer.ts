import type { Span } from "./types";

// A string token's text is as written, with its quotes. value is the text it stands for.
export type Token = {
  kind: "word" | "number" | "punct" | "string" | "lifetime";
  text: string;
  span: Span;
  value?: string;
};

// Thrown wherever the interpreter cannot say what rustc would do. run() turns it
// into an "unsupported" result, so no error is ever guessed.
export class Unsupported extends Error {
  constructor(
    readonly span: Span,
    readonly what: string,
    readonly advice?: string, // what to do instead. Never a claim that rustc would object.
  ) {
    super(what);
  }
}

export const U32_MAX = 4294967295n;
const LARGEST_LITERAL = 2n ** 128n - 1n;
const SPACE = /[\t\n\v\f\r ]/;
const PUNCTUATION = "(){}[],;=+-*/%&|^!<>.:?";
// The signs that are written with more than one character, longest first.
const LONG_PUNCTUATION =
  /\.\.=|\.\.\.|<<=|>>=|==|!=|<=|>=|&&|\|\||\+=|-=|\*=|\/=|%=|\^=|&=|\|=|->|=>|::|\.\.|<<|>>/y;
// rustc rejects a comment that holds a character which changes the reading direction.
const DIRECTION_MARK = /[\u{202A}-\u{202E}\u{2066}-\u{2069}]/u;

// The text of a whole number, without its separators and suffix.
export function digits(text: string): string {
  return text.replace(/(u8|u32|usize|i32)$/, "").replaceAll("_", "");
}

function matchAt(pattern: RegExp, source: string, start: number): string | undefined {
  pattern.lastIndex = start;
  return pattern.exec(source)?.[0];
}

// Where the block comment that opens at start ends. Block comments nest.
function endOfBlockComment(source: string, start: number): number | undefined {
  const marks = /\/\*|\*\//g;
  marks.lastIndex = start;
  let depth = 0;
  for (let mark = marks.exec(source); mark; mark = marks.exec(source)) {
    depth += mark[0] === "/*" ? 1 : -1;
    if (depth === 0) return marks.lastIndex;
  }
  return undefined;
}

// Reads text in quotes, which starts at start. Only the escapes \", \\ and \n are known.
function readString(
  source: string,
  start: number,
  refuse: (end: number, what: string, advice?: string) => never,
): { end: number; value: string } {
  let value = "";
  for (let at = start + 1; at < source.length; at += 1) {
    const char = source.charAt(at);
    if (char === '"') return { end: at + 1, value };
    if (char === "\\") {
      const next = source.charAt(at + 1);
      const escapes: Record<string, string> = { '"': '"', "\\": "\\", n: "\n" };
      const meant = escapes[next];
      if (meant === undefined) {
        refuse(at + 2, "this escape in text", 'Inside quotes, use \\", \\\\ or \\n.');
      }
      value += meant;
      at += 1;
    } else if (char === "\r" || DIRECTION_MARK.test(char)) {
      refuse(at + 1, "this character inside quotes");
    } else value += char;
  }
  return refuse(source.length, "text in quotes with no end", 'Close the text with a ".');
}

export function lex(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  let line = 1;

  const spanTo = (end: number): Span => ({ start: at, end, line });
  const refuse = (end: number, what: string, advice?: string): never => {
    throw new Unsupported(spanTo(end), what, advice);
  };
  const advance = (end: number) => {
    line += source.slice(at, end).split("\n").length - 1;
    at = end;
  };
  const skipComment = (end: number) => {
    if (DIRECTION_MARK.test(source.slice(at, end))) refuse(end, "a hidden text direction mark");
    advance(end);
  };

  while (at < source.length) {
    const char = source.charAt(at);
    const two = source.slice(at, at + 2);
    if (SPACE.test(char)) {
      advance(at + 1);
    } else if (two === "//") {
      const newline = source.indexOf("\n", at);
      const end = newline === -1 ? source.length : newline;
      if (/^\/\/(!|\/(?!\/))/.test(source.slice(at, end))) refuse(end, "a documentation comment");
      skipComment(end);
    } else if (two === "/*") {
      const end =
        endOfBlockComment(source, at) ??
        refuse(source.length, "a comment with no end", "Close the comment with */.");
      if (/^\/\*(!|\*(?![*/]))/.test(source.slice(at, end))) refuse(end, "a documentation comment");
      skipComment(end);
    } else if (char === '"') {
      const { end, value } = readString(source, at, refuse);
      tokens.push({ kind: "string", text: source.slice(at, end), span: spanTo(end), value });
      advance(end);
    } else {
      const word = matchAt(/[A-Za-z_]\w*/y, source, at);
      const number = word ? undefined : matchAt(/\d\w*/y, source, at);
      const sign = word || number ? undefined : matchAt(LONG_PUNCTUATION, source, at);
      const text = word ?? number ?? sign ?? char;
      const end = at + text.length;
      if (number !== undefined) {
        if (!/^\d[\d_]*(u8|u32|usize|i32)?$/.test(number))
          refuse(end, "a number that is not a plain whole number");
        if (BigInt(digits(number)) > LARGEST_LITERAL) refuse(end, "a number that is far too long");
      } else if (word === undefined && !PUNCTUATION.includes(char)) {
        const lifetime = matchAt(/'[A-Za-z_]\w*(?!\w*')/y, source, at);
        if (lifetime !== undefined) {
          const stop = at + lifetime.length;
          tokens.push({ kind: "lifetime", text: lifetime, span: spanTo(stop) });
          advance(stop);
          continue;
        }
        if (char === "'")
          refuse(
            end,
            "a single quote mark",
            'Text goes in double quotes, like "this". The game has no char.',
          );
        if (two === "#[") {
          refuse(end, "an attribute such as #[derive]", "Leave it out. It is not in the game.");
        }
        if (char === "#") refuse(end, "the character #", "In Rust, a comment starts with //.");
        refuse(end, "a character that is not used here");
      }
      const kind = word ? "word" : number ? "number" : "punct";
      tokens.push({ kind, text, span: spanTo(end) });
      advance(end);
    }
  }
  return tokens;
}

// rustc reports unpaired brackets first, often on a line we cannot predict.
export function checkBrackets(tokens: Token[]): void {
  // A Map, because a word such as constructor is found on every plain object.
  const closers = new Map([
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
  ]);
  const open: { closer: string; span: Span }[] = [];
  const refuse = (span: Span): never => {
    const advice = "Check that every opening bracket has a closing one.";
    throw new Unsupported(span, "brackets that do not pair up", advice);
  };
  for (const { text, span } of tokens) {
    const closer = closers.get(text);
    if (closer) open.push({ closer, span });
    else if (")]}".includes(text) && open.pop()?.closer !== text) refuse(span);
  }
  const left = open.at(-1);
  if (left) refuse(left.span);
}
