// The player's program as a tree. The parser builds it. check.ts then links every name to
// its variable or function, and typecheck.ts writes the types in.
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";

// One variable, parameter or loop variable. Every use of it points to this one object.
export type Variable = {
  name: string;
  span: Span; // where it is made
  mutable: boolean;
  type: RustType | null; // null until typecheck.ts, and when the type could not be told
};

export type TypeNode = { type: RustType; span: Span };

export type BinaryOperator =
  | "+" | "-" | "*" | "/" | "%"
  | "==" | "!=" | "<" | "<=" | ">" | ">="
  | "&&" | "||"; // prettier-ignore

export type AssignOperator = "=" | "+=" | "-=" | "*=" | "/=" | "%=";

type Node = {
  span: Span;
  type: RustType | null; // what the expression gives. null until typecheck.ts
};

// token is the span of the word itself. span also takes in any brackets around it.
export type NumberExpr = Node & { kind: "number"; text: string; token: Span }; // such as 1_000u32
export type BoolExpr = Node & { kind: "bool"; value: boolean };
export type StringExpr = Node & { kind: "string"; value: string }; // "text", a &str
// String::from(...) or String::new().
export type PathExpr = Node & { kind: "path"; name: "from" | "new"; args: Expr[] };
// receiver.name(args), one of the methods in methods.ts.
export type MethodExpr = Node & {
  kind: "method";
  receiver: Expr;
  name: string;
  nameSpan: Span;
  turbofish: TypeNode | null; // the u32 of parse::<u32>()
  args: Expr[];
  parsed?: RustType; // what parse gives, set by typecheck.ts
};
export type UnitExpr = Node & { kind: "unit" };
export type NameExpr = Node & {
  kind: "name";
  name: string;
  token: Span;
  variable: Variable | null;
  // Set by typecheck.ts where rustc lends on what the reference in this variable points
  // to, rather than hand over the reference itself.
  reborrow?: "shared" | "mutable";
};
export type CallExpr = Node & {
  kind: "call";
  name: string;
  nameSpan: Span;
  args: Expr[];
  target: Target | null; // null until check.ts
};
export type UnaryExpr = Node & { kind: "unary"; operator: "-" | "!"; operand: Expr };
// (a, b) or (a, b, c), [a, b, c], [value; count], value.0 and value[index].
export type TupleExpr = Node & { kind: "tuple"; items: Expr[] };
export type ArrayExpr = Node & { kind: "array"; items: Expr[] };
export type RepeatExpr = Node & { kind: "repeat"; value: Expr; count: NumberExpr };
export type FieldExpr = Node & { kind: "field"; value: Expr; index: number; token: Span };
export type IndexExpr = Node & { kind: "index"; value: NameExpr; index: Expr };
// target[index] = value
export type SetIndexExpr = Node & { kind: "setIndex"; target: IndexExpr; value: Expr };
// value as u8. to is a number type.
export type CastExpr = Node & { kind: "cast"; value: Expr; to: TypeNode };
export type BinaryExpr = Node & {
  kind: "binary";
  operator: BinaryOperator;
  sign: Span; // the operator itself
  left: Expr;
  right: Expr;
};
export type AssignExpr = Node & {
  kind: "assign";
  operator: AssignOperator;
  target: NameExpr;
  value: Expr;
};
export type BorrowExpr = Node & { kind: "borrow"; mutable: boolean; target: NameExpr };
export type BlockExpr = Node & {
  kind: "block";
  statements: Statement[];
  tail: Expr | null; // the last expression, when it has no ";"
  cutShort: boolean; // a syntax error swallowed the rest of the block
  braces: Span; // from "{" to "}". span also takes in any brackets around it.
  // Set by typecheck.ts where rustc lends on the &mut that the whole of this gives.
  relent?: true;
};
export type IfExpr = Node & {
  kind: "if";
  condition: Expr;
  then: BlockExpr;
  otherwise: BlockExpr | IfExpr | null;
  relent?: true; // as in BlockExpr
};
export type WhileExpr = Node & { kind: "while"; condition: Expr; body: BlockExpr };
export type LoopExpr = Node & { kind: "loop"; keyword: Span; body: BlockExpr };
export type ForExpr = Node & {
  kind: "for";
  header: Span; // from "for" to the end of the range
  variable: Variable;
  start: Expr;
  end: Expr | null; // null when there is no range, which cannot run
  inclusive: boolean;
  body: BlockExpr;
};
// A pattern in a match. See match.ts.
export type NumberPattern = { kind: "number"; text: string; negative: boolean; span: Span };
export type Pattern =
  | NumberPattern
  | { kind: "bool"; value: boolean; span: Span }
  | { kind: "range"; start: NumberPattern; end: NumberPattern; span: Span } // a..=b
  | { kind: "wild"; span: Span }
  | { kind: "bind"; variable: Variable; span: Span };
// patterns holds the choices written with |.
export type MatchArm = { patterns: Pattern[]; body: Expr; span: Span };
export type MatchExpr = Node & { kind: "match"; scrutinee: Expr; arms: MatchArm[] };
export type JumpExpr = Node & { kind: "break" | "continue" };
export type ReturnExpr = Node & { kind: "return"; value: Expr | null };

export type Expr =
  | NumberExpr
  | BoolExpr
  | StringExpr
  | PathExpr
  | MethodExpr
  | UnitExpr
  | NameExpr
  | CallExpr
  | UnaryExpr
  | TupleExpr
  | ArrayExpr
  | RepeatExpr
  | FieldExpr
  | IndexExpr
  | SetIndexExpr
  | CastExpr
  | BinaryExpr
  | AssignExpr
  | BorrowExpr
  | BlockExpr
  | IfExpr
  | WhileExpr
  | LoopExpr
  | ForExpr
  | MatchExpr
  | JumpExpr
  | ReturnExpr;

export type LetStatement = {
  kind: "let";
  // For let (x, y) = ..., variable holds the whole tuple, and pattern the names.
  variable: Variable;
  pattern?: { variables: Variable[]; span: Span };
  annotation: TypeNode | null;
  value: Expr | null;
  span: Span; // up to the value, without the ";"
};

// semicolon is false for an if, a loop or a block that needs none.
export type ExprStatement = { kind: "expr"; expr: Expr; semicolon: boolean };

export type Statement = LetStatement | ExprStatement;

export type FunctionItem = {
  name: string;
  nameSpan: Span;
  params: { variable: Variable; annotation: TypeNode }[];
  result: TypeNode | null; // null when it gives back nothing
  body: BlockExpr;
};

// What a call runs: a robot command, or one of the player's own functions. rustc
// reports a function that does not exist while it checks types, so check.ts leaves
// that error here for typecheck.ts.
export type Target =
  | { kind: "command"; command: CommandSignature }
  | { kind: "function"; item: FunctionItem }
  | { kind: "unknown"; error: Diagnostic };

// The body is that of the implied main. The functions are the ones written beside it.
export type Program = {
  body: BlockExpr;
  functions: FunctionItem[];
  // Instructions that rustc threw away after a syntax error. It does not look for moves
  // in a body that has one.
  dropped: Span[];
};

// if, match, the loops and blocks need no ";" and are not ticks of their own.
export function isBlockLike(expr: Expr): boolean {
  const { kind } = expr;
  return ["block", "if", "match", "while", "loop", "for"].includes(kind);
}

export function forEachChild(expr: Expr, visit: (child: Expr) => void): void {
  switch (expr.kind) {
    case "call":
    case "path":
      return expr.args.forEach(visit);
    case "method":
      visit(expr.receiver);
      return expr.args.forEach(visit);
    case "unary":
      return visit(expr.operand);
    case "cast":
    case "field":
      return visit(expr.value);
    case "tuple":
    case "array":
      return expr.items.forEach(visit);
    case "repeat":
      visit(expr.value);
      return visit(expr.count);
    case "index":
      visit(expr.value);
      return visit(expr.index);
    case "setIndex":
      visit(expr.target);
      return visit(expr.value);
    case "binary":
      visit(expr.left);
      return visit(expr.right);
    case "assign":
      visit(expr.target);
      return visit(expr.value);
    case "borrow":
      return visit(expr.target);
    case "block":
      for (const statement of expr.statements) {
        if (statement.kind === "expr") visit(statement.expr);
        else if (statement.value) visit(statement.value);
      }
      if (expr.tail) visit(expr.tail);
      return;
    case "if":
      visit(expr.condition);
      visit(expr.then);
      if (expr.otherwise) visit(expr.otherwise);
      return;
    case "while":
      visit(expr.condition);
      return visit(expr.body);
    case "loop":
      return visit(expr.body);
    case "for":
      visit(expr.start);
      if (expr.end) visit(expr.end);
      return visit(expr.body);
    case "match":
      visit(expr.scrutinee);
      return expr.arms.forEach((arm) => visit(arm.body));
    case "return":
      if (expr.value) visit(expr.value);
      return;
  }
}
