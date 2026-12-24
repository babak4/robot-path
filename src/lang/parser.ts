// Builds the syntax tree. It reads what M2 accepts and nothing more: anything else is
// unsupported, apart from a missing ";", which is judged as rustc judges it.
import {
  extend,
  forEachChild,
  type AssignOperator,
  type BinaryOperator,
  type BlockExpr,
  type Expr,
  type ForExpr,
  type FunctionItem,
  type IfExpr,
  type LetExpr,
  type LetStatement,
  type NameExpr,
  type PlaceExpr,
  type Program,
  type Statement,
  type StructExpr,
  type StructItem,
  type TypeNode,
  type Variable,
} from "./ast";
import { commandTypes } from "./commands";
import { Unsupported, type Token } from "./lexer";
import { parseArms, parseLetPattern, type ArmReader } from "./match";
import { describe, isKeyword, isName, missingSemicolon } from "./syntax";
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";
import { aOrAn, entry, holdsRef } from "./values";

export type Parsed = { program: Program; syntax: Diagnostic[] };

// How deep the tree may go. Every later pass walks it by recursion, so this keeps them
// all from running out of stack.
const MAX_DEPTH = 200;

// A higher number binds more tightly. Comparisons cannot be chained.
const PRECEDENCE: Record<string, number> = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "<": 3,
  "<=": 3,
  ">": 3,
  ">=": 3,
  "+": 4,
  "-": 4,
  "*": 5,
  "/": 5,
  "%": 5,
};
const COMPARISON = 3;
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%="]);
const BLOCK_LIKE = new Set(["{", "if", "match", "while", "loop", "for"]);
const STARTS_EXPRESSION = new Set(["(", "{", "[", "-", "!", "*", "&", "&&", "|", "||", "<", ".."]);

const ONE_AND = "One & is enough. Leave out the other.";

// Whether "return" or "break" is given a value by this token.
function startsExpression(token: Token | undefined): boolean {
  if (!token) return false;
  if (token.kind === "word") return !["else", "in", "as"].includes(token.text);
  return token.kind === "number" || STARTS_EXPRESSION.has(token.text);
}

// Whether the last thing written is an if with no else.
function endsInOpenIf(expr: Expr): boolean {
  if (expr.kind === "if") return !expr.otherwise || endsInOpenIf(expr.otherwise);
  if (expr.kind === "assign") return endsInOpenIf(expr.value);
  if (expr.kind === "binary") return endsInOpenIf(expr.right);
  if (expr.kind === "unary") return endsInOpenIf(expr.operand);
  return expr.kind === "return" && expr.value !== null && endsInOpenIf(expr.value);
}

// Whether the last thing written is the type after an "as", which ends at end. returned:
// it is part of what a return gives.
function endingCast(expr: Expr | null, end: number): { returned: boolean } | null {
  let returned = false;
  for (let last = expr; last;) {
    if (last.kind === "cast") return last.to.span.end === end ? { returned } : null;
    if (last.kind === "return") returned = true;
    if (last.kind === "assign" || last.kind === "set" || last.kind === "return") last = last.value;
    else if (last.kind === "binary") last = last.right;
    else if (last.kind === "unary") last = last.operand;
    else if (last.kind === "deref") last = last.value;
    else if (last.kind === "borrow") last = last.target;
    else return null;
  }
  return null;
}

// What a & can go before: a variable or a part of one, and values that last until the
// instruction ends.
const LENDABLE = new Set<Expr["kind"]>(["name", "deref", "field", "index", "slice", "call", "method", "array", "repeat", "path", "number", "bool", "tuple", "unary", "binary", "cast", "member", "struct", "some", "none"]); // prettier-ignore

const DECIMAL_ADVICE = "The game uses whole numbers only. It has no f64.";
const ITERATOR_METHODS = [
  "iter",
  "into_iter",
  "map",
  "filter",
  "chars",
  "collect",
  "sum",
  "count",
  "enumerate",
  "rev",
];

// Types, traits and other names that Rust itself has where a type is written. So one of
// these is never "cannot find type".
const RUST_TYPES = new Set(
  (
    "i8 i16 i64 i128 isize u16 u64 u128 f16 f32 f64 f128 char str Self Option Result String Vec " +
    "Box Some None Ok Err Send Sync Sized Unpin Copy Clone Drop Fn FnMut FnOnce AsyncFn " +
    "AsyncFnMut AsyncFnOnce Iterator IntoIterator Extend DoubleEndedIterator ExactSizeIterator " +
    "FromIterator Default PartialEq Eq PartialOrd Ord AsRef AsMut Into From ToOwned ToString " +
    "TryFrom TryInto Debug Hash Future IntoFuture CoercePointee ConstParamTy UnsizedConstParamTy " +
    "std core alloc"
  ).split(" "),
);

// The type of a self that is written outside an impl, which no name can be.
const NO_SELF = "self";

class Parser {
  private at = 0;
  private depth = 0;
  private readonly heights = new WeakMap<Expr, number>();
  private readonly types: string[];
  readonly functions: FunctionItem[] = [];
  readonly syntax: Diagnostic[] = [];
  private readonly dropped: Span[] = [];
  private readonly spoiled: Span[] = [];
  private readonly structs: StructItem[] = [];
  private readonly structNames = new Set<string>();
  private readonly unknownTypes: Program["unknownTypes"] = [];
  private readonly functionNames = new Set<string>(); // of every fn in the program
  private owner: string | null = null; // the type of the impl that is being read
  private inResult = false; // the type being read is what a function gives back
  private betweenBodies = false; // a struct, or the name after impl, is being read
  private refs: NonNullable<TypeNode["refs"]> = []; // of the type that is being read
  private readonly tokens: Token[];

  constructor(
    private readonly source: string,
    tokens: Token[],
    private readonly commands: CommandSignature[],
    // Structs that the program names but that rustc never gets to.
    lost: ReadonlySet<string> = new Set(),
  ) {
    this.tokens = [...tokens];
    // A struct can be used before the place where it is written.
    tokens.forEach(({ text }, index) => {
      const next = tokens[index + 1];
      if (text === "struct" && isName(next) && !lost.has(next.text))
        this.structNames.add(next.text);
      if (text === "fn" && next) this.functionNames.add(next.text);
    });
    this.types = [...commandTypes(commands), ...this.structNames];
  }

  private peek(ahead = 0): Token | undefined {
    return this.tokens[this.at + ahead];
  }

  private is(text: string): boolean {
    return this.peek()?.text === text;
  }

  private take(text: string): Token | undefined {
    return this.is(text) ? this.next() : undefined;
  }

  private next(): Token {
    const token = this.peek();
    if (!token) {
      const end = this.source.length;
      const line = this.source.split("\n").length;
      throw new Unsupported({ start: end, end, line }, "a program that stops half way");
    }
    this.at += 1;
    return token;
  }

  private refuse(token: Token, what = describe(token), advice?: string): never {
    throw new Unsupported(token.span, what, advice);
  }

  private expect(text: string): Token {
    const token = this.next();
    return token.text === text ? token : this.refuse(token);
  }

  private name(): Token {
    const token = this.next();
    return isName(token) ? token : this.refuse(token);
  }

  // From the given place to the end of the last token read.
  private spanFrom(first: Span): Span {
    const end = this.tokens[this.at - 1]?.span.end ?? first.end;
    return { start: first.start, end, line: first.line };
  }

  private tooDeep(span: Span): never {
    throw new Unsupported(span, "brackets or sums inside one another this deeply");
  }

  private nested<T>(span: Span, parse: () => T): T {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) this.tooDeep(span);
    const result = parse();
    this.depth -= 1;
    return result;
  }

  // Every expression goes through here, so that no tree grows too tall.
  private node<T extends Expr>(expr: T): T {
    let below = 0;
    forEachChild(expr, (child) => {
      below = Math.max(below, this.heights.get(child) ?? 0);
    });
    if (below >= MAX_DEPTH) this.tooDeep(expr.span);
    this.heights.set(expr, below + 1);
    return expr;
  }

  program(): Program {
    const { statements, tail, cutShort } = this.statements(true);
    const span = { start: 0, end: this.source.length, line: 1 };
    const body: BlockExpr = {
      kind: "block",
      statements,
      tail,
      cutShort,
      span,
      braces: span,
      close: this.tokens.at(-1)?.span ?? span,
      type: null,
    };
    const { functions, structs, types, unknownTypes, dropped, spoiled } = this;
    return { body, functions, structs, types, unknownTypes, dropped, spoiled };
  }

  private statements(topLevel: boolean) {
    const statements: Statement[] = [];
    let tail: Expr | null = null;
    let cutShort = false;
    for (let token = this.peek(); token && token.text !== "}"; token = this.peek()) {
      if (this.take(";")) continue;
      if (token.text === "fn") {
        this.functionItem(topLevel);
        continue;
      }
      if (token.text === "struct" || token.text === "impl") {
        if (!topLevel) {
          this.refuse(token, `${token.text} inside curly brackets`, "Write it on its own.");
        }
        if (token.text === "struct") {
          this.betweenBodies = true;
          this.structItem();
          this.betweenBodies = false;
        } else this.implItem();
        continue;
      }
      if (token.text === "let") {
        const statement = this.letStatement();
        if (this.take(";") || this.recover(statement.value, true)) statements.push(statement);
        else {
          cutShort = true;
          this.dropped.push(statement.span);
        }
        continue;
      }
      const blockLike = BLOCK_LIKE.has(token.text);
      const expr = blockLike ? this.blockLike() : this.expression(false);
      if (blockLike && [".", "?", "as"].includes(this.peek()?.text ?? "")) this.refuse(this.next());
      if (this.take(";")) statements.push({ kind: "expr", expr, semicolon: true });
      else if (!this.peek() || this.is("}")) tail = expr;
      else if (blockLike) statements.push({ kind: "expr", expr, semicolon: false });
      // rustc drops an instruction that has no ";", and checks it no further.
      else {
        cutShort = !this.recover(expr, false);
        this.dropped.push(expr.span);
      }
    }
    return { statements, tail, cutShort };
  }

  // Reports the missing ";". When the next instruction is on a new line, rustc carries
  // on from there. If not, it throws away the rest of the block, and so do we.
  private recover(expr: Expr | null, isLet: boolean): boolean {
    const previous = this.tokens[this.at - 1];
    if (!previous) return this.refuse(this.next());
    const next = this.peek();
    const sameLine =
      next !== undefined && !this.source.slice(previous.span.end, next.span.start).includes("\n");
    if (next?.kind === "number" && this.peek(1)?.text === ".") {
      this.refuse(next, "a decimal number", DECIMAL_ADVICE);
    }
    // Here rustc may guess that the ";" belongs before the "*", and say something else.
    if (isLet && expr && this.splitAtStar(expr))
      this.refuse(previous, 'a "*" split over two lines');
    const call = !isLet && expr?.kind === "call" ? expr.name : null;
    const openIf = previous.text === "}" && expr !== null && endsInOpenIf(expr);
    const cast = endingCast(expr, previous.span.end);
    const field = isName(previous) && this.tokens[this.at - 2]?.text === ".";
    const unfinished = { previous, next, sameLine, isLet, openIf, call, cast, field };
    // For a new value that starts like this, rustc's list also has else.
    const assigns = expr !== null && (expr.kind === "assign" || expr.kind === "set");
    if (assigns && expr.operator === "=" && "(*[".includes(this.source[expr.span.start] ?? " ")) {
      this.refuse(previous, "a new value written this way with no ; after it");
    }
    this.syntax.push(missingSemicolon(unfinished, this.commands));
    // Nor after a let, when what follows is on the same line, as rustc drops that.
    if (!isLet || sameLine) this.spoiled.push(previous.span);
    if (!sameLine) return true;
    this.skipRestOfBlock();
    return false;
  }

  private splitAtStar(expr: Expr): boolean {
    let split =
      expr.kind === "binary" &&
      expr.operator === "*" &&
      this.source.slice(expr.left.span.end, expr.right.span.start).includes("\n");
    forEachChild(expr, (child) => (split ||= this.splitAtStar(child)));
    return split;
  }

  private skipRestOfBlock(): void {
    let open = 0;
    for (let token = this.peek(); token && (open > 0 || token.text !== "}"); token = this.peek()) {
      if (token.text === "{") open += 1;
      if (token.text === "}") open -= 1;
      this.at += 1;
    }
  }

  private variable(token: Token, mutable: boolean): Variable {
    return { name: token.text, span: token.span, mutable, type: null };
  }

  // let (x, y) = ..., with 2 or 3 plain names.
  private letPattern(first: Span): LetStatement {
    const open = this.next();
    const variables: Variable[] = [];
    while (!this.take(")")) {
      const name = this.next();
      if (!isName(name) || name.text === "_") this.refuse(name, "this in a let with brackets");
      variables.push(this.variable(name, false));
      if (!this.take(",") && !this.is(")")) this.refuse(this.peek() ?? name);
    }
    const span = this.spanFrom(open.span);
    if (variables.length < 2 || variables.length > 3)
      this.refuse(open, "a let with brackets like this");
    const whole = variables.map(({ name }) => name).join(", ");
    const variable: Variable = { name: `(${whole})`, span, mutable: false, type: null };
    const annotation = this.take(":") ? this.typeNode() : null;
    if (!this.take("=")) this.refuse(this.peek() ?? open);
    const value = this.expression(false);
    const pattern = { variables, span };
    return { kind: "let", variable, pattern, annotation, value, span: this.spanFrom(first) };
  }

  private letStatement(): LetStatement {
    const first = this.next().span;
    if (this.is("(")) return this.letPattern(first);
    if (this.is("Some")) return this.letSome(first);
    // let _ = ... works the value out and keeps nothing.
    const underscore = this.take("_");
    const mutable = !underscore && this.take("mut") !== undefined;
    const at = this.peek();
    // rustc marks some errors from the mut on, which would then be on another line.
    if (mutable && at && at.span.line !== this.tokens[this.at - 1]?.span.line) {
      this.refuse(at, "a name on the line after its mut", "Write the name beside mut.");
    }
    const variable = this.variable(underscore ?? this.name(), mutable);
    const annotation = this.take(":") ? this.typeNode() : null;
    let value: Expr | null = null;
    if (this.take("=")) extend((value = this.expression(false)));
    else if (!this.is(";")) this.refuse(this.next());
    // let _ = name; does not even move the value, which our checks do not copy.
    const place = ["name", "member", "field", "index", "deref"];
    if (underscore && (!value || place.includes(value.kind))) {
      this.refuse(underscore, "let _ like this");
    }
    return { kind: "let", variable, annotation, value, span: this.spanFrom(first) };
  }

  // let Some(x) = ..., which rustc refuses, as the value may be None.
  private letSome(first: Span): LetStatement {
    const some = this.next();
    this.expect("(");
    const mutable = this.take("mut") !== undefined;
    const variable = this.variable(this.name(), mutable);
    this.expect(")");
    if (!this.take("=")) this.refuse(this.peek() ?? some);
    const value = this.expression(false);
    if (this.is("else")) {
      this.refuse(this.next(), "a let with an else", "Use if let, or a match, for the value.");
    }
    const span = this.spanFrom(first);
    return { kind: "let", variable, some: some.span, annotation: null, value, span };
  }

  private typeNode(): TypeNode {
    const first = this.next();
    const around = this.refs;
    this.refs = [];
    const type = this.typeFrom(first);
    const { refs } = this;
    this.refs = [...around, ...refs];
    return { type, span: this.spanFrom(first.span), refs };
  }

  // The > after the type in Vec<T>. Two of them in a row are read as one sign.
  private closeAngle(): void {
    const token = this.peek();
    if (token?.text !== ">>") return void this.expect(">");
    const { start, end, line } = token.span;
    this.tokens[this.at] = { ...token, text: ">", span: { start: start + 1, end, line } };
  }

  // Vec<T> or Option<T>, after its name.
  private holderType(token: Token): RustType {
    const isVec = token.text === "Vec";
    if (!this.is("<")) {
      const advice = `Write what it holds, like this: ${isVec ? "Vec<String>" : "Option<u32>"}.`;
      this.refuse(token, `${token.text} with nothing to say what it holds`, advice);
    }
    this.next();
    const of = this.nested(token.span, () => this.typeNode().type);
    this.closeAngle();
    if (isVec && holdsRef(of)) {
      this.refuse(token, "a reference kept in a Vec", "Keep the value itself in it.");
    }
    if (of.kind === "ref" && of.mutable) this.refuse(token, "a &mut kept in an Option");
    return isVec ? { kind: "vec", of } : { kind: "option", of };
  }

  // The name of a type that is not there. rustc says so before it looks at any types.
  private unknownType(token: Token, code: "E0425" | "E0422" | "E0433"): RustType {
    const { text: name, span } = token;
    if (RUST_TYPES.has(name)) this.refuse(token, `the type ${name}`);
    // For a name that a value has, rustc words this another way.
    if (code === "E0425" && this.namesValue(name)) this.refuse(token, `${name} used as a type`);
    this.unknownTypes.push({ name, span, code, aside: this.betweenBodies });
    return { kind: "named", name };
  }

  // Whether something that is not a type may have the name: a command, a function, or a
  // variable or parameter somewhere in the program.
  private namesValue(name: string): boolean {
    if (name === "drop" || this.commands.some((command) => command.name === name)) return true;
    const before = ["let", "mut", "for", "fn", "(", ",", "|"];
    return this.tokens.some(({ text }, at) => {
      if (text !== name) return false;
      const previous = this.tokens[at - 1]?.text ?? "";
      if (previous === "mut" && this.tokens[at - 2]?.text === "&") return false;
      return before.includes(previous) || this.tokens[at + 1]?.text === ":";
    });
  }

  private typeFrom(token: Token): RustType {
    const { text } = token;
    if (text === "u8" || text === "u32" || text === "usize" || text === "i32" || text === "bool") {
      return { kind: text };
    }
    if (text === "String") return { kind: "String" };
    if (text === "Vec" || text === "Option") return this.holderType(token);
    if (this.types.includes(text)) return { kind: "named", name: text };
    if (text === "Self" && this.owner) return { kind: "named", name: this.owner };
    if (text === "(") {
      if (this.take(")")) return { kind: "unit" };
      const items: RustType[] = [];
      while (!this.take(")")) {
        items.push(this.nested(token.span, () => this.typeNode().type));
        if (!this.take(",") && !this.is(")")) this.refuse(this.peek() ?? token);
      }
      if (items.length < 2 || items.length > 3) this.refuse(token, "a tuple of this size");
      return { kind: "tuple", items };
    }
    if (text === "[") {
      return this.listType(token, false);
    }
    if (text === "&") {
      const lifetime = this.peek()?.kind === "lifetime" ? this.next() : null;
      if (lifetime?.text === "'_") this.refuse(lifetime, "the lifetime '_");
      if (lifetime) this.refuseKeyword(lifetime);
      if (lifetime?.text === "'static" && !this.inResult) {
        this.refuse(lifetime, "the lifetime 'static here", "Leave 'static out.");
      }
      this.refs.push({ lifetime: lifetime?.text ?? null, span: (lifetime ?? token).span });
      const mutable = this.take("mut") !== undefined;
      if (!mutable && this.is("str")) {
        this.next();
        return { kind: "ref", mutable: false, to: { kind: "str" } };
      }
      if (this.take("[")) return { kind: "ref", mutable, to: this.listType(token, true) };
      const to = this.nested(token.span, () => this.typeNode().type);
      if (holdsRef(to)) this.refuse(token, "a reference to a reference", ONE_AND);
      return { kind: "ref", mutable, to };
    }
    if (text === "&&") this.refuse(token, "a reference to a reference", ONE_AND);
    if (!isName(token)) this.refuse(token);
    if (["<", "::"].includes(this.peek()?.text ?? "")) this.refuse(token, `the type ${text}`);
    return this.unknownType(token, "E0425");
  }

  // [T; N], or the [T] of a &[T], after the "[".
  private listType(first: Token, lent: boolean): RustType {
    const of = this.nested(first.span, () => this.typeNode().type);
    if (this.take("]")) {
      if (lent) return { kind: "slice", of };
      this.refuse(first, "a slice with no & before it", "Write & before the [.");
    }
    this.expect(";");
    const length = this.next();
    if (length.kind !== "number" || !/^\d+$/.test(length.text)) this.refuse(length);
    this.expect("]");
    return { kind: "array", of, length: Number(length.text) };
  }

  private functionItem(topLevel: boolean): void {
    const keyword = this.next();
    if (!topLevel) {
      this.refuse(keyword, "a function inside curly brackets", "Write a function on its own.");
    }
    // People who know some Rust may write a main. A step needs none.
    if (this.is("main")) {
      this.refuse(
        keyword,
        describe(keyword),
        "You do not need main here. Write the instructions on their own.",
      );
    }
    this.functions.push(this.functionFrom());
  }

  // A function or a method, from its name on.
  private functionFrom(): FunctionItem {
    const name = this.name();
    const lifetimes = this.is("<") ? this.lifetimes() : [];
    this.expect("(");
    const params: FunctionItem["params"] = [];
    const self = this.selfParameter();
    if (self) params.push(self.param);
    while (!this.take(")")) {
      const mutable = this.take("mut") !== undefined;
      const variable = this.variable(this.name(), mutable);
      this.expect(":");
      params.push({ variable, annotation: this.typeNode() });
      if (!this.take(",") && !this.is(")")) this.refuse(this.next());
    }
    this.inResult = true;
    const result = this.take("->") ? this.typeNode() : null;
    this.inResult = false;
    const body = this.block();
    const item: FunctionItem = {
      name: name.text,
      nameSpan: name.span,
      lifetimes,
      params,
      result,
      body,
    };
    if (this.owner) item.owner = this.owner;
    if (this.owner && self) item.takes = self.takes;
    return item;
  }

  // rustc takes no keyword, such as 'as, for the name of a lifetime.
  private refuseKeyword(lifetime: Token): void {
    if (lifetime.text === "'static" || !isKeyword(lifetime.text.slice(1))) return;
    this.refuse(lifetime, "a lifetime named with a keyword", "Call it 'a.");
  }

  // The <'a> or <'a, 'b> after the name of a function.
  private lifetimes(): string[] {
    const names: string[] = [];
    const open = this.next();
    while (!this.take(">")) {
      const name = this.next();
      if (name.kind !== "lifetime") {
        this.refuse(
          name,
          "a function for more than one type",
          "Write the type itself, such as u32.",
        );
      }
      if (["'static", "'_"].includes(name.text) || names.includes(name.text)) this.refuse(name);
      this.refuseKeyword(name);
      names.push(name.text);
      if (!this.take(",") && !this.is(">")) this.refuse(this.peek() ?? open);
    }
    return names;
  }

  // self, &self or &mut self, with the comma after it.
  private selfParameter() {
    const first = this.peek();
    const isSelf = (ahead: number) => this.peek(ahead)?.text === "self";
    let ahead = -1;
    if (first?.text === "self") ahead = 0;
    else if ((first?.text === "&" || first?.text === "mut") && isSelf(1)) ahead = 1;
    else if (first?.text === "&" && this.peek(1)?.text === "mut" && isSelf(2)) ahead = 2;
    if (!first || ahead < 0) return null;
    this.at += ahead;
    const word = this.next();
    const after = this.peek();
    if (after?.text === ":") {
      this.refuse(after, "a type after self", "Write self, &self or &mut self on its own.");
    }
    if (!this.take(",") && !this.is(")")) this.refuse(after ?? word);
    const span = { start: first.span.start, end: word.span.end, line: first.span.line };
    const lent = first.text === "&";
    const takes = !lent ? "value" : ahead === 2 ? "mutRef" : "ref";
    if (!this.owner) {
      this.syntax.push({
        code: null,
        message: "`self` parameter is only allowed in associated functions",
        plain:
          "only a method can take self, and a method is written inside impl. " +
          "Move this function into impl Name { ... }, with the name of your struct.",
        span: word.span,
        related: [],
      });
    }
    const named: RustType = { kind: "named", name: this.owner ?? NO_SELF };
    const type: RustType = lent ? { kind: "ref", mutable: ahead === 2, to: named } : named;
    const variable = this.variable(word, first.text === "mut");
    // Rust borrows from self where a method gives back a reference, whatever else it takes.
    const refs = lent ? [{ lifetime: null, span }] : [];
    return { param: { variable, annotation: { type, span, refs } }, takes } as const;
  }

  // struct Name { field: type, ... }
  private structItem(): void {
    this.next();
    const name = this.name();
    const known = this.structs.some((item) => item.name === name.text);
    if (known || commandTypes(this.commands).includes(name.text) || RUST_TYPES.has(name.text)) {
      this.refuse(name, `a struct called ${name.text}, which is there already`);
    }
    if (!/^[A-Z]/.test(name.text)) {
      this.refuse(name, `a struct called ${name.text}`, "Start its name with a capital letter.");
    }
    const open = this.next();
    if (open.text === "<") this.refuse(open, "a struct for more than one type or lifetime");
    if (open.text !== "{") {
      const advice = `Give each field a name, like this: struct ${name.text} { fuel: u32 }`;
      this.refuse(open, "a struct with no named fields", advice);
    }
    const fields: StructItem["fields"] = [];
    this.structs.push({ name: name.text, nameSpan: name.span, fields });
    while (!this.take("}")) {
      if (this.is("fn")) {
        this.functionInStruct(name.text);
        continue;
      }
      const field = this.name();
      if (fields.some((other) => other.name === field.text)) {
        this.refuse(field, `two fields called ${field.text}`);
      }
      this.expect(":");
      const type = this.typeNode();
      if (holdsRef(type.type)) {
        const advice = "Keep the value itself in it, such as a String.";
        throw new Unsupported(type.span, "a reference kept in a struct", advice);
      }
      fields.push({ name: field.text, span: field.span, type });
      this.afterField(field.text);
    }
  }

  // The comma after a field of a struct, or what rustc says of something else.
  private afterField(field: string): void {
    const next = this.peek();
    if (this.take(",") || next?.text === "}" || !next) return;
    if (next.text === ";") {
      this.next();
      const message = "struct fields are separated by `,`";
      const plain = `the fields of a struct have a comma between them. Write a , after ${field}, not a ;.`;
      this.syntax.push({ code: null, message, plain, span: next.span, related: [] });
      return;
    }
    if (!isName(next) || this.peek(1)?.text !== ":") this.refuse(next);
    const { end, line } = (this.tokens[this.at - 1] ?? next).span;
    this.syntax.push({
      code: null,
      message: `expected \`,\`, or \`}\`, found \`${next.text}\``,
      plain: `there is a comma missing after the field ${field}. Each field ends with one.`,
      span: { start: end, end, line },
      related: [{ span: next.span, label: "unexpected token" }],
    });
  }

  // Whether a function follows that could be read in an impl with nothing wrong in it. It
  // is read on its own, so that nothing from it is kept.
  private wholeFunction(owner: string): boolean {
    let end = this.at;
    for (let open = 0; this.tokens[end]; end++) {
      const text = this.tokens[end]?.text;
      if (text === "}" && open === 1) break;
      if (open === 0 && (text === "}" || text === ";")) return false;
      open += text === "{" ? 1 : text === "}" ? -1 : 0;
    }
    const tokens = this.tokens.slice(this.at, end + 1);
    const alone = new Parser(this.source, tokens, this.commands);
    alone.owner = owner;
    alone.functionFrom();
    return alone.syntax.length === 0 && alone.at === tokens.length;
  }

  // rustc says this of the first fn in a struct, and takes nothing more from the struct.
  private functionInStruct(name: string): void {
    const item = this.structs.at(-1);
    if (item) item.broken = true;
    const keyword = this.next();
    // For part of a function rustc first says what is missing from it.
    if (!this.wholeFunction(name)) this.refuse(keyword, "a fn like this inside a struct");
    this.syntax.push({
      code: null,
      message: "functions are not allowed in struct definitions",
      plain: `a struct holds only fields. Put its functions in impl ${name} { ... }, after the struct.`,
      span: keyword.span,
      related: [],
    });
    this.skipRestOfBlock();
  }

  // impl Name { fn ... }
  private implItem(): void {
    const keyword = this.next();
    const name = this.next();
    if (!isName(name)) this.refuse(name, "impl like this", "Write impl and the name of a struct.");
    if (this.is("for")) this.refuse(name, "a trait");
    if (!this.is("{")) this.refuse(this.next(), "impl like this");
    this.betweenBodies = true;
    if (!this.types.includes(name.text)) this.unknownType(name, "E0425");
    this.betweenBodies = false;
    this.next();
    this.owner = name.text;
    while (!this.take("}")) {
      const token = this.next();
      if (token.text !== "fn") this.refuse(token);
      const item = this.functionFrom();
      this.functions.push({ ...item, block: keyword.span.start });
    }
    this.owner = null;
  }

  private block(): BlockExpr {
    const open = this.expect("{").span;
    return this.nested(open, () => {
      const { statements, tail, cutShort } = this.statements(false);
      const close = this.expect("}").span;
      const span = this.spanFrom(open);
      return this.node({
        kind: "block",
        statements,
        tail,
        cutShort,
        span,
        braces: span,
        close,
        type: null,
      });
    });
  }

  // An if, a loop or a block, which needs no ";" after it.
  private blockLike(): Expr {
    if (this.is("{")) return this.block();
    const keyword = this.next();
    const first = keyword.span;
    if (keyword.text === "if") return this.ifFrom(first);
    if (keyword.text === "for") return this.forFrom(first);
    if (keyword.text === "match") {
      const scrutinee = this.condition(first);
      const arms = parseArms(this.armReader(first));
      const span = this.spanFrom(first);
      return this.node({ kind: "match", scrutinee, arms, span, type: null });
    }
    if (keyword.text === "loop") {
      const body = this.block();
      return this.node({
        kind: "loop",
        keyword: first,
        body,
        span: this.spanFrom(first),
        type: null,
      });
    }
    const condition = this.test(first);
    const body = this.block();
    return this.node({ kind: "while", condition, body, span: this.spanFrom(first), type: null });
  }

  // The test of an if or a while, or what a for goes over. These nest like brackets do,
  // and here "name {" opens a body.
  private condition(keyword: Span): Expr {
    return this.nested(keyword, () => this.expression(true));
  }

  // The same for an if or a while, which can also be let pattern = value.
  private test(keyword: Span): Expr {
    const first = this.take("let");
    if (!first) return this.condition(keyword);
    const pattern = parseLetPattern(this.armReader(keyword));
    this.expect("=");
    // A && or || after it is not part of the value.
    const value = this.nested(keyword, () => this.binary(COMPARISON, true));
    const after = this.peek();
    if (after && ["&&", "||"].includes(after.text)) {
      this.refuse(after, `${after.text} after a let`, "Put a second if inside the first.");
    }
    const span = this.spanFrom(first.span);
    return this.node<LetExpr>({ kind: "let", pattern, value, span, type: null });
  }

  private armReader(first: Span): ArmReader {
    return {
      peek: (ahead) => this.peek(ahead),
      next: () => this.next(),
      take: (text) => this.take(text),
      expect: (text) => this.expect(text),
      refuse: (token, what, advice) => this.refuse(token, what, advice),
      variable: (token) => this.variable(token, false),
      body: (blockLike) =>
        this.nested(first, () => (blockLike ? this.blockLike() : this.expression(false))),
    };
  }

  private ifFrom(first: Span): IfExpr {
    const condition = this.test(first);
    const then = this.block();
    let otherwise: IfExpr["otherwise"] = null;
    if (this.take("else")) {
      const keyword = this.peek();
      otherwise =
        keyword?.text === "if"
          ? this.nested(keyword.span, () => this.ifFrom(this.next().span))
          : this.block();
    }
    const span = this.spanFrom(first);
    return this.node({ kind: "if", condition, then, otherwise, span, type: null });
  }

  private forFrom(first: Span): ForExpr {
    // for _ in ... gives each value no name.
    const underscore = this.take("_");
    const variable = this.variable(underscore ?? this.name(), false);
    this.expect("in");
    const start = this.condition(first);
    const range = this.take("..") ?? this.take("..=");
    // Here rustc reads no end, and takes the "{" for the body.
    if (range && this.is("{")) this.refuse(range, "a range with no end");
    // rustc reads the end only down to "||": an "=" after it is not part of the range.
    const end = range ? this.nested(first, () => this.binary(1, true)) : null;
    const header = this.spanFrom(first);
    const body = this.block();
    return this.node({
      kind: "for",
      header,
      variable,
      start,
      end,
      inclusive: range?.text === "..=",
      body,
      span: this.spanFrom(first),
      type: null,
    });
  }

  // noStruct is set in a condition, where "name {" cannot start a struct.
  private expression(noStruct: boolean): Expr {
    const left = this.binary(1, noStruct);
    const operator = this.peek();
    if (!operator || !ASSIGN.has(operator.text)) return left;
    if (["index", "deref", "field", "member"].includes(left.kind)) {
      this.next();
      const value = this.nested(operator.span, () => this.expression(noStruct));
      return this.node({
        kind: "set",
        operator: operator.text as AssignOperator,
        sign: operator.span,
        target: left as PlaceExpr,
        value,
        span: this.spanFrom(left.span),
        type: null,
      });
    }
    if (left.kind !== "name") this.refuse(operator, "changing something that is not a variable");
    this.next();
    const value = this.nested(operator.span, () => this.expression(noStruct));
    return this.node({
      kind: "assign",
      operator: operator.text as AssignOperator,
      sign: operator.span,
      target: left,
      value,
      span: this.spanFrom(left.span),
      type: null,
    });
  }

  private binary(lowest: number, noStruct: boolean): Expr {
    let left = this.cast(noStruct);
    for (let token = this.peek(); token; token = this.peek()) {
      const precedence = entry(PRECEDENCE, token.text);
      if (precedence === undefined || precedence < lowest) break;
      this.next();
      const right = this.binary(precedence + 1, noStruct);
      const span = this.spanFrom(left.span);
      const operator = token.text as BinaryOperator;
      left = this.node({
        kind: "binary",
        operator,
        sign: token.span,
        left,
        right,
        span,
        type: null,
      });
      const after = this.peek();
      if (precedence === COMPARISON && after && entry(PRECEDENCE, after.text) === COMPARISON) {
        this.refuse(after, "two comparisons in a row");
      }
    }
    return left;
  }

  // as binds more tightly than any sum, and less tightly than - and !.
  private cast(noStruct: boolean): Expr {
    let value = this.unary(noStruct);
    for (let keyword = this.take("as"); keyword; keyword = this.take("as")) {
      const at = this.peek();
      const to = this.nested(keyword.span, () => this.typeNode());
      if (!["u8", "u32", "usize", "i32"].includes(to.type.kind)) {
        this.refuse(at ?? keyword, "as with a type that is not a whole number");
      }
      const after = this.peek();
      // rustc reads a < after a type as the start of <T>.
      if (after && (after.text === "<" || after.text === "<<")) this.refuse(after);
      const span = this.spanFrom(value.span);
      value = this.node({ kind: "cast", value, to, span, type: null });
    }
    return value;
  }

  private unary(noStruct: boolean): Expr {
    const token = this.peek();
    const operator = token?.text;
    if (token && (operator === "-" || operator === "!")) {
      this.next();
      const operand = this.nested(token.span, () => this.unary(noStruct));
      const span = this.spanFrom(token.span);
      return this.node({ kind: "unary", operator, operand, span, type: null });
    }
    if (token && operator === "*") {
      this.next();
      const value = this.nested(token.span, () => this.unary(noStruct));
      return this.node({ kind: "deref", value, span: this.spanFrom(token.span), type: null });
    }
    if (token && operator === "&") {
      this.next();
      const mutable = this.take("mut") !== undefined;
      const target = this.nested(token.span, () => this.unary(noStruct));
      if (!LENDABLE.has(target.kind)) {
        this.refuse(token, "& before this", "Put the value in a variable first, and lend that.");
      }
      const span = this.spanFrom(token.span);
      return this.node({ kind: "borrow", mutable, target, span, type: null });
    }
    return this.postfix(noStruct);
  }

  // What follows a value can change what it means, and M2 has none of those.
  private postfix(noStruct: boolean): Expr {
    let expr = this.primary(noStruct);
    for (;;) {
      const after = this.peek(1);
      if (this.is(".") && after?.kind === "number" && /^[0-9]$/.test(after.text)) {
        // value.0, after a name, a call or another .0
        if (!["name", "call", "field", "member", "index", "method"].includes(expr.kind)) break;
        this.next();
        this.next();
        const span = this.spanFrom(expr.span);
        expr = this.node({
          kind: "field",
          value: expr,
          index: Number(after.text),
          token: after.span,
          span,
          type: null,
        });
        continue;
      }
      if (this.is("[") && LENDABLE.has(expr.kind)) {
        expr = this.indexed(expr);
        continue;
      }
      if (!this.is(".") || after?.kind !== "word") break;
      if (["(", "::"].includes(this.peek(2)?.text ?? "")) {
        expr = this.method(expr);
        continue;
      }
      if (!isName(after)) break;
      this.next();
      this.next();
      const { text: name, span: nameSpan } = after;
      const span = this.spanFrom(expr.span);
      expr = this.node({ kind: "member", value: expr, name, nameSpan, index: 0, span, type: null });
    }
    const next = this.peek();
    if (!next) return expr;
    if (expr.kind === "name") this.afterName(expr, next, noStruct);
    else if (next.text === ".") this.refuse(next, "a decimal number", DECIMAL_ADVICE);
    if (["(", "[", "?"].includes(next.text)) this.refuse(next);
    return expr;
  }

  // value[index] or value[start..end]
  private indexed(value: Expr): Expr {
    const open = this.next();
    const inside = this.peek()?.span ?? open.span;
    const part = () => this.nested(open.span, () => this.expression(false));
    const start = this.is("..") || this.is("..=") ? null : part();
    const range = this.take("..") ?? this.take("..=");
    const end = range && !this.is("]") ? part() : null;
    if (range?.text === "..=" && !end) this.refuse(range, "a range with no end");
    const written = this.spanFrom(inside);
    this.expect("]");
    const span = this.spanFrom(value.span);
    if (start && !range) return this.node({ kind: "index", value, index: start, span, type: null });
    const inclusive = range?.text === "..=";
    return this.node({
      kind: "slice",
      value,
      range: written,
      start,
      end,
      inclusive,
      span,
      type: null,
    });
  }

  private afterName({ name, span }: NameExpr, next: Token, noStruct: boolean): void {
    const refuseName = (what: string, advice?: string): never => {
      throw new Unsupported(span, what, advice);
    };
    const { text } = next;
    if (text === ".") {
      refuseName(
        "a dot after a name",
        "Here, you call a function by its name alone, without a dot.",
      );
    }
    if (text === "!" && name === "vec") {
      const advice = "Make an empty list with Vec::new(), and put each item in it with push.";
      refuseName("the macro vec!", advice);
    }
    if (text === "!") refuseName("a macro");
    if (text === "::") refuseName("two colons after a name");
    if (text === "as" && this.commands.some((command) => command.name === name)) {
      refuseName("a name with no brackets after it");
    }
    if (text === "{" && !noStruct) refuseName("a name followed by curly brackets");
  }

  private primary(noStruct: boolean): Expr {
    const token = this.peek();
    if (token && BLOCK_LIKE.has(token.text)) return this.blockLike();
    const first = this.next();
    const { span, text, kind } = first;
    const leaf = { span, type: null };
    if (kind === "number") return this.node({ ...leaf, kind: "number", text, token: span });
    if (kind === "string") return this.node({ ...leaf, kind: "string", value: first.value ?? "" });
    if (this.is("::") && /^[A-Z]/.test(text)) return this.path(first);
    if (text === "None") {
      // rustc reads None {} as a struct with no fields.
      if (!noStruct && this.is("{")) this.refuse(first, "None followed by curly brackets");
      return this.node({ ...leaf, kind: "none" });
    }
    if (text === "Some") {
      if (!this.is("(")) this.refuse(first, "Some with no brackets after it");
      this.next();
      const args = this.args(first);
      const whole = this.spanFrom(span);
      return this.node({ kind: "some", nameSpan: span, args, span: whole, type: null });
    }
    if (this.is("{") && /^[A-Z]/.test(text)) return this.structLiteral(first, noStruct);
    if (text === "self" && !this.is("(")) {
      return this.node({ ...leaf, kind: "name", name: text, token: span, variable: null });
    }
    if (text === "true" || text === "false") {
      return this.node({ ...leaf, kind: "bool", value: text === "true" });
    }
    if (text === "(") return this.bracketed(span);
    if (text === "[") return this.arrayLiteral(span);
    if (text === "return") {
      // rustc reads this value afresh, even in a condition: "name {" makes a struct.
      const value = startsExpression(this.peek())
        ? this.nested(span, () => this.expression(false))
        : null;
      return this.node({ kind: "return", value, span: this.spanFrom(span), type: null });
    }
    if (text === "break" || text === "continue") {
      const next = this.peek();
      if (next && startsExpression(next)) {
        this.refuse(next, text === "break" ? "break with a value" : "a label");
      }
      return this.node({ ...leaf, kind: text });
    }
    if (!isName(first)) this.refuse(first);
    if (this.is("(")) return this.call(first);
    return this.node({ ...leaf, kind: "name", name: text, token: span, variable: null });
  }

  // (value) is the value, with the brackets counted in where it is.
  private bracketed(open: Span): Expr {
    if (this.take(")")) {
      return this.node({ kind: "unit", span: this.spanFrom(open), type: null });
    }
    // Brackets are read afresh, so "name {" means what it usually does.
    const inner = this.nested(open, () => this.expression(false));
    if (this.take(",")) {
      const items = [inner];
      while (!this.take(")")) {
        items.push(this.nested(open, () => this.expression(false)));
        if (!this.take(",") && !this.is(")")) this.refuse(this.peek() ?? this.next());
      }
      if (items.length > 3)
        this.refuse(this.tokens[this.at - 1] ?? this.next(), "a tuple of more than 3");
      return this.node({ kind: "tuple", items, span: this.spanFrom(open), type: null });
    }
    this.expect(")");
    inner.span = this.spanFrom(open);
    return inner;
  }

  private call(name: Token): Expr {
    this.next();
    const args = this.args(name);
    return this.node({
      kind: "call",
      name: name.text,
      nameSpan: name.span,
      args,
      target: null,
      span: this.spanFrom(name.span),
      type: null,
    });
  }

  // [a, b, c] or [value; count], after the "[".
  private arrayLiteral(open: Span): Expr {
    if (this.is("]")) this.refuse(this.next(), "an empty array");
    const first = this.nested(open, () => this.expression(false));
    if (this.take(";")) {
      const count = this.next();
      if (count.kind !== "number" || !/^\d+$/.test(count.text)) this.refuse(count);
      this.expect("]");
      const countExpr = this.node({
        kind: "number",
        text: count.text,
        token: count.span,
        span: count.span,
        type: null,
      });
      return this.node({
        kind: "repeat",
        value: first,
        count: countExpr,
        span: this.spanFrom(open),
        type: null,
      });
    }
    const items = [first];
    while (this.take(",")) {
      if (this.is("]")) break;
      items.push(this.nested(open, () => this.expression(false)));
    }
    this.expect("]");
    return this.node({ kind: "array", items, span: this.spanFrom(open), type: null });
  }

  // String::from(...), String::new(), Vec::new() or a function of one of the player's own
  // types, from the name of the type on.
  private path(first: Token): Expr {
    this.expect("::");
    const name = this.next();
    const { text } = first;
    const isString = text === "String";
    if (isString || text === "Vec") {
      if (name.text !== "new" && !(isString && name.text === "from")) {
        this.refuse(name, `${text}::${name.text}`);
      }
      if (!this.is("(")) this.refuse(this.peek() ?? name);
      this.next();
      const args = this.args(name);
      const span = this.spanFrom(first.span);
      const made = name.text === "new" ? "new" : "from";
      const owner = isString ? "String" : "Vec";
      const { span: nameSpan } = name;
      return this.node({ kind: "path", owner, name: made, nameSpan, args, span, type: null });
    }
    if (!isName(name) || !this.is("(")) this.refuse(first, "two colons after a name");
    const owner = text === "Self" ? this.owner : text;
    if (owner === null) this.refuse(first);
    if (!this.types.includes(owner) && text !== "Self") this.unknownType(first, "E0433");
    this.next();
    const args = this.args(name);
    return this.node({
      kind: "call",
      owner,
      name: name.text,
      nameSpan: name.span,
      args,
      target: null,
      span: this.spanFrom(first.span),
      type: null,
    });
  }

  // Name { field: value, short }, after the name.
  private structLiteral(name: Token, noStruct: boolean): Expr {
    const owner = name.text === "Self" ? this.owner : name.text;
    if (owner === null) this.refuse(name);
    if (noStruct) {
      const advice = "Make the struct on a line of its own first, and use its name here.";
      this.refuse(name, "a struct made in the test of an if, a while or a match", advice);
    }
    if (!this.types.includes(owner)) this.unknownType(name, "E0422");
    else if (!this.structNames.has(owner)) {
      this.refuse(
        name,
        `${aOrAn(owner)} made here`,
        `Only a command can give you ${aOrAn(owner)}.`,
      );
    }
    this.next();
    const fields: StructExpr["fields"] = [];
    const lost: StructExpr["lost"] = [];
    let cutShort = false;
    while (!this.take("}")) {
      const field = this.next();
      if (!isName(field)) this.refuse(field);
      const equals = this.peek();
      if (equals?.text === "=") {
        this.syntax.push({
          code: null,
          message: "expected `:`, found `=`",
          plain: `a field gets its value with a colon, not with =. Write ${field.text}: and the value.`,
          span: equals.span,
          related: [],
        });
      }
      const long = this.take("=") ?? this.take(":");
      const { text, span } = field;
      const value = long
        ? this.nested(name.span, () => this.expression(false))
        : this.node<NameExpr>({
            kind: "name",
            name: text,
            token: span,
            variable: null,
            span,
            type: null,
          });
      const more = !this.take(",") && !this.is("}");
      if (!more) {
        fields.push({ name: text, span, value, index: 0 });
        continue;
      }
      // rustc drops the value of this field, and still looks at its name.
      lost.push({ name: text, span });
      this.missingComma(text, long ? value : null);
      this.refuseMoreFields();
      this.dropped.push(value.span);
      cutShort = true;
      this.skipRestOfBlock();
    }
    const { span: nameSpan } = name;
    const span = this.spanFrom(nameSpan);
    const made = { name: owner, nameSpan, fields, lost, cutShort, span, type: null };
    return this.node({ kind: "struct", ...made });
  }

  // rustc goes on to read more fields after the next comma, in ways we have not copied.
  private refuseMoreFields(): void {
    let open = 0;
    for (let ahead = 0; this.peek(ahead); ahead++) {
      const text = this.peek(ahead)?.text ?? "";
      if (open === 0 && text === "}") return;
      const more = open === 0 && text === "," && this.peek(ahead + 1)?.text !== "}";
      if (more) this.refuse(this.peek(ahead + 1) ?? this.next(), "fields after a missing comma");
      open += ["{", "(", "["].includes(text) ? 1 : ["}", ")", "]"].includes(text) ? -1 : 0;
    }
  }

  // rustc reads no more of the fields after two that have no comma between them.
  private missingComma(field: string, value: Expr | null): void {
    const next = this.next();
    this.at -= 1;
    const plain =
      value !== null && ["number", "bool", "name", "call", "string"].includes(value.kind);
    const bracketed = this.tokens[this.at - 1]?.text === ")" && value?.kind !== "call";
    if (!plain || bracketed || !isName(next)) this.refuse(next);
    const signs =
      value?.kind === "name" ? ["!", ",", ".", "::", "?", "{", "}"] : [",", ".", "?", "}"];
    const list = signs.map((sign) => `\`${sign}\``).join(", ");
    this.syntax.push({
      code: null,
      message: `expected one of ${list}, or an operator, found \`${next.text}\``,
      plain: `there is a comma missing between ${field} and ${next.text}. Write a , after each value.`,
      span: next.span,
      related: [],
    });
  }

  // value.name(args), for the methods in methods.ts.
  private method(receiver: Expr): Expr {
    this.expect(".");
    const name = this.next();
    if (ITERATOR_METHODS.includes(name.text) && !this.functionNames.has(name.text)) {
      const advice =
        "Methods such as iter, map and chars are not in the game. Use a for loop over a range, such as for i in 0..list.len().";
      this.refuse(name, `the method ${name.text}`, advice);
    }
    if (name.kind !== "word" || isKeyword(name.text)) this.refuse(name);
    let turbofish: TypeNode | null = null;
    if (this.take("::")) {
      if (name.text !== "parse") this.refuse(name, `::<> after ${name.text}`);
      this.expect("<");
      turbofish = this.typeNode();
      this.expect(">");
    }
    this.expect("(");
    const args = this.args(name);
    const span = this.spanFrom(receiver.span);
    return this.node({
      kind: "method",
      receiver,
      name: name.text,
      nameSpan: name.span,
      turbofish,
      args,
      span,
      type: null,
    });
  }

  // The values given in brackets, after the "(".
  private args(name: Token): Expr[] {
    const args: Expr[] = [];
    while (!this.take(")")) {
      args.push(this.nested(name.span, () => this.expression(false)));
      const after = this.peek();
      if (after && !this.take(",") && after.text !== ")") {
        const what =
          after.kind === "punct" ? describe(after) : "two values with no comma between them";
        this.refuse(after, what);
      }
    }
    return args;
  }
}

export function parse(source: string, tokens: Token[], commands: CommandSignature[]): Parsed {
  const read = (lost?: Set<string>) => {
    const parser = new Parser(source, tokens, commands, lost);
    const program = parser.program();
    // rustc checks where self is written only after it has read everything.
    const late = ({ message }: Diagnostic) => Number(message.startsWith("`self` parameter"));
    return { program, syntax: parser.syntax.sort((a, b) => late(a) - late(b)) };
  };
  const first = read();
  // After some mistakes in the syntax rustc takes nothing more, so it never learns of a
  // struct that is written there. Read again as though it were not there.
  const lost = first.syntax.length > 0 ? unread(tokens, first.program.structs) : [];
  return lost.length === 0 ? first : read(new Set(lost));
}

// The structs that are named in the program but were not read.
function unread(tokens: Token[], structs: StructItem[]): string[] {
  return tokens.flatMap(({ text }, index) => {
    const name = tokens[index + 1]?.text;
    if (text !== "struct" || !name || structs.some((item) => item.name === name)) return [];
    return [name];
  });
}
