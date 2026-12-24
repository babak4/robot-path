// Which of the game's Rust ideas a program uses, so that a step can ask for its own idea.
// It reads the tokens, so it works on any program that runs.
import { lex, type Token } from "./lexer";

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

// The ideas that only some shapes of code show. The others in Idea are found here as
// their language features arrive (M5 and M6); until then they are never found.
function shapes(tokens: Token[], found: Set<Idea>): void {
  const lets = new Set<string>();
  tokens.forEach((token, i) => {
    const next = tokens[i + 1];
    const after = tokens[i + 2];
    if (token.text === "." && next?.text === "clone") found.add("clone");
    if (token.text === "&" && next?.text === "mut") found.add("mutRef");
    if (token.text === "->") {
      found.add("fnResult");
      if (next?.text === "&") found.add("refResult");
    }
    if (token.text === "let") {
      const name = next?.text === "mut" ? after : next;
      if (name?.kind === "word") {
        if (lets.has(name.text)) found.add("shadow");
        lets.add(name.text);
        const colon = tokens[tokens.indexOf(name) + 1];
        if (colon?.text === ":") found.add("type");
      }
    }
  });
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
  Vec: "a Vec",
  lifetime: "a lifetime",
  moveToVariable: "a move into another variable",
};
