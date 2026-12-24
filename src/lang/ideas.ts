// Which of the game's Rust ideas a program uses, so that a step can ask for its own idea.
// It reads the tokens, so it works on any program that runs.
import { lex, type Token } from "./lexer";
import { isKeyword } from "./syntax";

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
  | "innerBlock"
  | "clone"
  | "refParam"
  | "mutRef"
  | "refResult"
  | "slice"
  | "struct"
  | "impl"
  | "Vec"
  | "lifetime"
  | "moveToVariable";

// Keywords and names that are an idea by themselves.
const WORDS: Partial<Record<string, Idea>> = {
  let: "let",
  mut: "mut",
  if: "if",
  for: "for",
  while: "while",
  loop: "loop",
  break: "break",
  fn: "fn",
  match: "match",
  struct: "struct",
  impl: "impl",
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

// Before a { that is a block by itself: the start of the program, the end of a statement or
// a block, or the = of a let.
const BEFORE_BLOCK = new Set([undefined, ";", "{", "}", "="]);

// The ideas that only some shapes of code show.
function shapes(tokens: Token[], found: Set<Idea>): void {
  tokens.forEach((token, i) => {
    const next = tokens[i + 1];
    const after = tokens[i + 2];
    if (token.text === "." && next?.text === "clone") found.add("clone");
    // A Vec from a command need not be named, but it is used as one.
    if (token.text === "." && next?.text === "push") found.add("Vec");
    if (token.text.startsWith("'")) found.add("lifetime");
    if (token.text === "{" && BEFORE_BLOCK.has(tokens[i - 1]?.text)) found.add("innerBlock");
    if (token.text === "fn" && lendsParameter(tokens, i + 2)) found.add("refParam");
    if (token.text === "[" && endsValue(tokens[i - 1]) && holdsRange(tokens, i)) {
      found.add("slice");
    }
    // One variable put in another, as in let bay_b = bay_a; and bay_a = spare;.
    if (token.text === "=" && next?.kind === "word" && after?.text === ";") {
      if (!isKeyword(next.text)) found.add("moveToVariable");
    }
    // A tuple: (a, b) as a value, a pattern or a type, or a part such as .0.
    if (token.text === "(" && !endsValue(tokens[i - 1]) && holdsComma(tokens, i)) {
      found.add("tuple");
    }
    if (token.text === "." && next?.kind === "number") found.add("tuple");
    // An index: [ straight after a name or a value, as in frequencies[i].
    if (token.text === "[" && endsValue(tokens[i - 1])) found.add("index");
    if (token.text === "&" && next?.text === "mut") found.add("mutRef");
    if (token.text === "->") {
      found.add("fnResult");
      if (next?.text === "&") found.add("refResult");
    }
    if (token.text === "let") {
      const name = next?.text === "mut" ? after : next;
      if (name?.kind === "word" && tokens[tokens.indexOf(name) + 1]?.text === ":") {
        found.add("type");
      }
    }
  });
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
    const idea = token.kind === "word" ? WORDS[token.text] : undefined;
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
  fn: "a function of your own, made with fn",
  fnResult: "a function that gives back a value",
  shadow: "a name made again with let",
  String: "a String",
  tuple: "a tuple",
  index: "reading by index",
  match: "a match",
  innerBlock: "an inner block",
  clone: "a clone",
  refParam: "a function that borrows with &",
  mutRef: "a borrow that can change, with &mut",
  refResult: "a function that gives back a reference",
  slice: "a slice",
  struct: "a struct",
  impl: "an impl",
  Vec: "a Vec that grows, with push",
  lifetime: "a lifetime",
  moveToVariable: "a move into another variable",
};
