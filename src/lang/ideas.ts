// Which of the game's Rust ideas a program uses, so that a step can ask for its own idea.
// It reads the tokens, so it works on any program that runs.
import { lex, type Token } from "./lexer";
import { isKeyword } from "./syntax";
import { entry } from "./values";

export type Idea =
  | "let"
  | "mut"
  | "type"
  | "if"
  | "for"
  | "while"
  | "loop"
  | "break"
  | "fn"
  | "fnResult"
  | "shadow"
  | "String"
  | "tuple"
  | "index"
  | "match"
  | "clone"
  | "refParam"
  | "mutRef"
  | "refResult"
  | "slice"
  | "struct"
  | "impl"
  | "Vec"
  | "lifetime";

// Keywords and names that are an idea by themselves.
const WORDS: Partial<Record<string, Idea>> = {
  let: "let",
  mut: "mut",
  if: "if",
  for: "for",
  while: "while",
  loop: "loop",
  break: "break",
  match: "match",
  String: "String",
  Vec: "Vec",
};

// A name made again with let while the first one can still be seen. Names made in a
// function cannot be seen in another, nor in a block beside it. A let's own name comes
// into sight only after its ;, so `let n = n + 1;` sees the n before it.
function shadows(tokens: Token[]): boolean {
  // One scope for each open {. A function's body sees nothing outside it.
  type Scope = { names: Set<string>; pending: string[]; ownFunction: boolean };
  const scopes: Scope[] = [{ names: new Set(), pending: [], ownFunction: true }];
  let functionNext = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const scope = scopes.at(-1);
    if (!token || !scope) break;
    if (token.text === "fn") functionNext = true;
    else if (token.text === "{") {
      scopes.push({ names: new Set(), pending: [], ownFunction: functionNext });
      functionNext = false;
    } else if (token.text === "}") {
      if (scopes.length > 1) scopes.pop();
    } else if (token.text === ";") {
      scope.pending.forEach((name) => scope.names.add(name));
      scope.pending = [];
    } else if (token.text === "let") {
      const next = tokens[i + 1];
      const name = next?.text === "mut" ? tokens[i + 2] : next;
      if (name?.kind !== "word" || name.text === "_") continue;
      for (let at = scopes.length - 1; at >= 0; at -= 1) {
        const seen = scopes[at];
        if (seen?.names.has(name.text)) return true;
        if (seen?.ownFunction) break;
      }
      scope.pending.push(name.text);
    }
  }
  return false;
}

// A token after which ( is a call and [ is an index: a name, or the end of a value.
const endsValue = (token: Token | undefined) =>
  token !== undefined &&
  ((token.kind === "word" && !isKeyword(token.text)) || token.text === ")" || token.text === "]");

// Whether the ( at open holds a comma outside any inner bracket before its ).
function holdsComma(tokens: Token[], open: number): boolean {
  let depth = 0;
  for (let i = open; i < tokens.length; i += 1) {
    const text = tokens[i]?.text;
    if (text === "(" || text === "[" || text === "{") depth += 1;
    else if (text === ")" || text === "]" || text === "}") {
      depth -= 1;
      if (depth === 0) return false;
    } else if (text === "," && depth === 1) return true;
  }
  return false;
}

// Whether a function with a parameter lent with &, such as (tool: &Tool), starts at open,
// the ( after its name.
function lendsParameter(tokens: Token[], open: number): boolean {
  for (let i = open; i < tokens.length && tokens[i]?.text !== "{"; i += 1) {
    if (tokens[i]?.text === "->") return false;
    if (tokens[i]?.text !== ":" || tokens[i + 1]?.text !== "&") continue;
    const after = tokens[i + 2]?.text.startsWith("'") ? i + 3 : i + 2;
    if (tokens[after]?.text !== "mut") return true;
  }
  return false;
}

// Whether the [ at open holds a range, as in rope[..2].
function holdsRange(tokens: Token[], open: number): boolean {
  let depth = 0;
  for (let i = open; i < tokens.length; i += 1) {
    const text = tokens[i]?.text;
    if (text === "[") depth += 1;
    else if (text === "]") {
      depth -= 1;
      if (depth === 0) return false;
    } else if (depth === 1 && (text === ".." || text === "..=")) return true;
  }
  return false;
}

// The place of the } that closes the first { from start on.
function endOfBody(tokens: Token[], start: number): number {
  let depth = 0;
  for (let i = start; i < tokens.length; i += 1) {
    if (tokens[i]?.text === "{") depth += 1;
    else if (tokens[i]?.text === "}" && --depth === 0) return i;
  }
  return tokens.length;
}

// The ideas of the player's own functions and structs. Writing one is not enough: it must
// be used, by a call from outside it or by making the struct.
function madeAndUsed(tokens: Token[], found: Set<Idea>): void {
  const impls = tokens.flatMap(({ text }, start) =>
    text === "impl" ? [{ start, end: endOfBody(tokens, start) }] : [],
  );
  tokens.forEach(({ text }, start) => {
    const name = tokens[start + 1]?.text;
    const inside = (at: number, { from, to }: { from: number; to: number }) =>
      at >= from && at <= to;
    if (text === "struct") {
      const used = tokens.some(
        (token, at) =>
          token.text === name && !["struct", "impl"].includes(tokens[at - 1]?.text ?? ""),
      );
      if (used) found.add("struct");
    }
    if (text !== "fn") return;
    const body = { from: start, to: endOfBody(tokens, start) };
    const called = tokens.some(
      (token, at) => token.text === name && tokens[at + 1]?.text === "(" && !inside(at, body),
    );
    if (!called) return;
    found.add("fn");
    if (impls.some((impl) => start > impl.start && start < impl.end)) found.add("impl");
    if (lendsParameter(tokens, start + 2)) found.add("refParam");
    const line = tokens.slice(
      start,
      tokens.findIndex((t, at) => at > start && t.text === "{"),
    );
    if (line.some((token) => token.text.startsWith("'"))) found.add("lifetime");
    const arrow = line.findIndex((token) => token.text === "->");
    if (arrow < 0) return;
    found.add("fnResult");
    if (line[arrow + 1]?.text === "&") found.add("refResult");
  });
}

// The ideas that only some shapes of code show.
function shapes(tokens: Token[], found: Set<Idea>): void {
  tokens.forEach((token, i) => {
    const next = tokens[i + 1];
    const after = tokens[i + 2];
    if (token.text === "." && next?.text === "clone") found.add("clone");
    // A Vec from a command need not be named, but it is used as one.
    if (token.text === "." && next?.text === "push") found.add("Vec");
    if (token.text === "[" && endsValue(tokens[i - 1]) && holdsRange(tokens, i)) {
      found.add("slice");
    }
    // A tuple: (a, b) as a value, a pattern or a type, or a part such as .0.
    if (token.text === "(" && !endsValue(tokens[i - 1]) && holdsComma(tokens, i)) {
      found.add("tuple");
    }
    if (token.text === "." && next?.kind === "number") found.add("tuple");
    // An index: [ straight after a name or a value, as in frequencies[i].
    if (token.text === "[" && endsValue(tokens[i - 1])) found.add("index");
    if (token.text === "&" && next?.text === "mut") found.add("mutRef");
    if (token.text === "let") {
      const name = next?.text === "mut" ? after : next;
      if (name?.kind === "word" && tokens[tokens.indexOf(name) + 1]?.text === ":") {
        found.add("type");
      }
    }
  });
  madeAndUsed(tokens, found);
  if (shadows(tokens)) found.add("shadow");
}

export function ideasIn(source: string): Set<Idea> {
  const found = new Set<Idea>();
  let tokens: Token[];
  try {
    tokens = lex(source);
  } catch {
    return found; // text that cannot be read cannot have run either
  }
  for (const token of tokens) {
    const idea = token.kind === "word" ? entry(WORDS, token.text) : undefined;
    if (idea) found.add(idea);
  }
  shapes(tokens, found);
  return found;
}

// How a step names an idea it asks for, after "This step also asks for".
export const IDEA_WORDS: Record<Idea, string> = {
  let: "a variable made with let",
  mut: "a variable that can change, with mut",
  type: "a variable with its type written",
  if: "an if",
  for: "a for loop",
  while: "a while loop",
  loop: "a loop",
  break: "a break",
  fn: "a function of your own, made with fn and then used",
  fnResult: "a function that gives back a value, and a call to it",
  shadow: "a name made again with let",
  String: "a String",
  tuple: "a tuple",
  index: "reading by index",
  match: "a match",
  clone: "a clone",
  refParam: "a function that borrows with &, and a call to it",
  mutRef: "a borrow that can change, with &mut",
  refResult: "a function that gives back a reference, and a call to it",
  slice: "a slice",
  struct: "a struct, made and used",
  impl: "an impl with a method that is used",
  Vec: "a Vec that grows, with push",
  lifetime: "a function with a lifetime, and a call to it",
};
