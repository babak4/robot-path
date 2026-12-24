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
  type LetStatement,
  type NameExpr,
  type Program,
  type Statement,
  type TypeNode,
  type Variable,
} from "./ast";
import { commandTypes } from "./commands";
import { Unsupported, type Token } from "./lexer";
import { parseArms } from "./match";
import { describe, isKeyword, isName, missingSemicolon } from "./syntax";
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";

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

// What a & can go before: a variable or a part of one, and values that last until the
// instruction ends.
const LENDABLE = new Set<Expr["kind"]>(["name", "deref", "field", "index", "slice", "call", "method", "array", "repeat", "path", "number", "bool", "tuple", "unary", "binary", "cast"]); // prettier-ignore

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

class Parser {
  private at = 0;
  private depth = 0;
  private readonly heights = new WeakMap<Expr, number>();
  private readonly types: string[];
  readonly functions: FunctionItem[] = [];
  readonly syntax: Diagnostic[] = [];
  private readonly dropped: Span[] = [];

  constructor(
    private readonly source: string,
    private readonly tokens: Token[],
    private readonly commands: CommandSignature[],
  ) {
    this.types = commandTypes(commands);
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
    return { body, functions: this.functions, dropped: this.dropped };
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
    const unfinished = { previous, next, sameLine, isLet, openIf, call };
    this.syntax.push(missingSemicolon(unfinished, this.commands));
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
    // let _ = ... works the value out and keeps nothing.
    const underscore = this.take("_");
    const mutable = !underscore && this.take("mut") !== undefined;
    const variable = this.variable(underscore ?? this.name(), mutable);
    const annotation = this.take(":") ? this.typeNode() : null;
    let value: Expr | null = null;
    if (this.take("=")) extend((value = this.expression(false)));
    else if (!this.is(";")) this.refuse(this.next());
    // let _ = name; does not even move the value, which our checks do not copy.
    if (underscore && (!value || value.kind === "name")) this.refuse(underscore, "let _ like this");
    return { kind: "let", variable, annotation, value, span: this.spanFrom(first) };
  }

  private typeNode(): TypeNode {
    const first = this.next();
    const type = this.typeFrom(first);
    return { type, span: this.spanFrom(first.span) };
  }

  private typeFrom(token: Token): RustType {
    const { text } = token;
    if (text === "u8" || text === "u32" || text === "usize" || text === "i32" || text === "bool") {
      return { kind: text };
    }
    if (text === "String") return { kind: "String" };
    if (this.types.includes(text)) return { kind: "named", name: text };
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
      const mutable = this.take("mut") !== undefined;
      if (!mutable && this.is("str")) {
        this.next();
        return { kind: "ref", mutable: false, to: { kind: "str" } };
      }
      if (this.take("[")) return { kind: "ref", mutable, to: this.listType(token, true) };
      const to = this.nested(token.span, () => this.typeNode().type);
      if (to.kind === "ref") this.refuse(token, "a reference to a reference");
      return { kind: "ref", mutable, to };
    }
    if (text === "&&") this.refuse(token, "a reference to a reference");
    return this.refuse(token, isName(token) ? `the type ${text}` : describe(token));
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
    const name = this.name();
    this.expect("(");
    const params: FunctionItem["params"] = [];
    while (!this.take(")")) {
      const mutable = this.take("mut") !== undefined;
      const variable = this.variable(this.name(), mutable);
      this.expect(":");
      params.push({ variable, annotation: this.typeNode() });
      if (!this.take(",") && !this.is(")")) this.refuse(this.next());
    }
    const result = this.take("->") ? this.typeNode() : null;
    const body = this.block();
    this.functions.push({ name: name.text, nameSpan: name.span, params, result, body });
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
      const arms = parseArms({
        peek: (ahead) => this.peek(ahead),
        next: () => this.next(),
        take: (text) => this.take(text),
        expect: (text) => this.expect(text),
        refuse: (token, what, advice) => this.refuse(token, what, advice),
        variable: (token) => this.variable(token, false),
        body: (blockLike) =>
          this.nested(first, () => (blockLike ? this.blockLike() : this.expression(false))),
      });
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
    const condition = this.condition(first);
    const body = this.block();
    return this.node({ kind: "while", condition, body, span: this.spanFrom(first), type: null });
  }

  // The test of an if or a while, or what a for goes over. These nest like brackets do,
  // and here "name {" opens a body.
  private condition(keyword: Span): Expr {
    return this.nested(keyword, () => this.expression(true));
  }

  private ifFrom(first: Span): IfExpr {
    const condition = this.condition(first);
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
    if (left.kind === "index" || left.kind === "deref" || left.kind === "field") {
      this.next();
      const value = this.nested(operator.span, () => this.expression(noStruct));
      return this.node({
        kind: "set",
        operator: operator.text as AssignOperator,
        target: left,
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
      target: left,
      value,
      span: this.spanFrom(left.span),
      type: null,
    });
  }

  private binary(lowest: number, noStruct: boolean): Expr {
    let left = this.cast(noStruct);
    for (let token = this.peek(); token; token = this.peek()) {
      const precedence = PRECEDENCE[token.text];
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
      if (precedence === COMPARISON && after && PRECEDENCE[after.text] === COMPARISON) {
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
    let expr = this.primary();
    for (;;) {
      const after = this.peek(1);
      if (this.is(".") && after?.kind === "number" && /^[0-9]$/.test(after.text)) {
        // value.0, after a name, a call or another .0
        if (!["name", "call", "field"].includes(expr.kind)) break;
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
      const isMethod =
        this.is(".") && after?.kind === "word" && ["(", "::"].includes(this.peek(2)?.text ?? "");
      // A dot after a name, with a method we do not know, has its own advice below.
      // A command after a dot has its own advice below.
      const command = this.commands.some(({ name }) => name === after?.text);
      if (!isMethod || (expr.kind === "name" && command)) break;
      expr = this.method(expr);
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
    if (text === "!") refuseName("a macro");
    if (text === "::") refuseName("two colons after a name");
    if (text === "as" && this.commands.some((command) => command.name === name)) {
      refuseName("a name with no brackets after it");
    }
    if (text === "{" && !noStruct) refuseName("a name followed by curly brackets");
  }

  private primary(): Expr {
    const token = this.peek();
    if (token && BLOCK_LIKE.has(token.text)) return this.blockLike();
    const first = this.next();
    const { span, text, kind } = first;
    const leaf = { span, type: null };
    if (kind === "number") return this.node({ ...leaf, kind: "number", text, token: span });
    if (kind === "string") return this.node({ ...leaf, kind: "string", value: first.value ?? "" });
    if (text === "String" && this.is("::")) return this.path(first);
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

  // String::from(...) or String::new(), from the word String on.
  private path(first: Token): Expr {
    this.expect("::");
    const name = this.next();
    if (name.text !== "from" && name.text !== "new") this.refuse(name, `String::${name.text}`);
    if (!this.is("(")) this.refuse(this.peek() ?? name);
    this.next();
    const args = this.args(name);
    const span = this.spanFrom(first.span);
    return this.node({ kind: "path", name: name.text, args, span, type: null });
  }

  // value.name(args), for the methods in methods.ts.
  private method(receiver: Expr): Expr {
    this.expect(".");
    const name = this.next();
    if (ITERATOR_METHODS.includes(name.text)) {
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
  const parser = new Parser(source, tokens, commands);
  const program = parser.program();
  return { program, syntax: parser.syntax };
}
