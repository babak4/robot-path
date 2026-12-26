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

// refs: the & signs in the type, each with the name of its lifetime, such as 'a, if it has one.
export type TypeNode = {
  type: RustType;
  span: Span;
  refs?: { lifetime: string | null; span: Span }[];
};

export type BinaryOperator =
  | "+" | "-" | "*" | "/" | "%"
  | "==" | "!=" | "<" | "<=" | ">" | ">="
  | "&&" | "||"; // prettier-ignore

export type AssignOperator = "=" | "+=" | "-=" | "*=" | "/=" | "%=";

type Node = {
  span: Span;
  // A value written straight after let x = &, which lives as long as x.
  extended?: true;
  type: RustType | null; // what the expression gives. null until typecheck.ts
};

// token is the span of the word itself. span also takes in any brackets around it.
export type NumberExpr = Node & { kind: "number"; text: string; token: Span }; // such as 1_000u32
export type BoolExpr = Node & { kind: "bool"; value: boolean };
export type StringExpr = Node & { kind: "string"; value: string }; // "text", a &str
// String::from(...), String::new() or Vec::new().
export type PathExpr = Node & {
  kind: "path";
  owner: "String" | "Vec";
  name: "from" | "new";
  nameSpan: Span;
  args: Expr[];
};
// Some(value), with whatever is in its brackets, and None.
export type SomeExpr = Node & { kind: "some"; nameSpan: Span; args: Expr[] };
export type NoneExpr = Node & { kind: "none" };
// How a method takes the value before the dot: &self, &mut self or self.
export type Takes = "ref" | "mutRef" | "value";
// receiver.name(args), one of the methods in methods.ts or one of the player's.
export type MethodExpr = Node & {
  kind: "method";
  receiver: Expr;
  name: string;
  nameSpan: Span;
  turbofish: TypeNode | null; // the u32 of parse::<u32>()
  args: Expr[];
  parsed?: RustType; // what parse gives, set by typecheck.ts
  takes?: Takes; // set by typecheck.ts
  item?: FunctionItem; // the player's method, set by typecheck.ts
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
  unsized?: true; // a reference to an array, which is made into one to a slice
};
export type CallExpr = Node & {
  kind: "call";
  owner?: string; // the Ship of Ship::new(...)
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
// value.name, a field of a struct. index is its place among the fields, set by typecheck.ts.
export type MemberExpr = Node & {
  kind: "member";
  value: Expr;
  name: string;
  nameSpan: Span;
  index: number;
};
// Ship { fuel: 90 }. The short form has a name for its value.
export type StructExpr = Node & {
  kind: "struct";
  name: string;
  nameSpan: Span;
  fields: { name: string; span: Span; value: Expr; index: number }[];
  cutShort: boolean; // a syntax error swallowed the rest of the fields
  lost: { name: string; span: Span }[]; // fields whose values it swallowed
};
// let pattern = value, as the test of an if or a while.
export type LetExpr = Node & { kind: "let"; pattern: Pattern; value: Expr };
export type IndexExpr = Node & { kind: "index"; value: Expr; index: Expr };
// value[start..end], which only makes sense after a &. Either end may be left out.
export type SliceExpr = Node & {
  kind: "slice";
  value: Expr;
  range: Span; // start..end
  start: Expr | null;
  end: Expr | null;
  inclusive: boolean;
};
// *value, which is what the reference refers to.
export type DerefExpr = Node & { kind: "deref"; value: Expr };
// A part of a variable, or what a reference refers to, given a new value.
export type PlaceExpr = DerefExpr | FieldExpr | MemberExpr | IndexExpr;
export type SetExpr = Node & {
  kind: "set";
  operator: AssignOperator;
  sign: Span; // the operator itself
  target: PlaceExpr;
  value: Expr;
};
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
  sign: Span;
  target: NameExpr;
  value: Expr;
};
export type BorrowExpr = Node & {
  kind: "borrow";
  mutable: boolean;
  target: Expr;
  // Set by typecheck.ts where rustc follows the reference in the target, as in &name when
  // name is a reference already and one & is wanted.
  through?: true;
};
export type BlockExpr = Node & {
  kind: "block";
  statements: Statement[];
  tail: Expr | null; // the last expression, when it has no ";"
  cutShort: boolean; // a syntax error swallowed the rest of the block
  braces: Span; // from "{" to "}". span also takes in any brackets around it.
  close: Span; // the "}", or the end of the program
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
  | { kind: "bind"; variable: Variable; span: Span }
  | { kind: "some"; inner: Pattern; span: Span }
  | { kind: "none"; span: Span }
  // One that rustc has an error for. variables: the names in it.
  | { kind: "wrong"; error: Diagnostic; early: boolean; variables: Variable[]; span: Span };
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
  | SomeExpr
  | NoneExpr
  | MemberExpr
  | StructExpr
  | LetExpr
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
  | SliceExpr
  | DerefExpr
  | SetExpr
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
  some?: Span; // let Some(variable) = ..., which rustc refuses
  annotation: TypeNode | null;
  value: Expr | null;
  span: Span; // up to the value, without the ";"
};

// semicolon is false for an if, a loop or a block that needs none.
export type ExprStatement = { kind: "expr"; expr: Expr; semicolon: boolean };

export type Statement = LetStatement | ExprStatement;

export type FunctionItem = {
  owner?: string; // the struct whose impl it is in
  takes?: Takes; // how it takes self, which is then its first parameter
  lifetimes?: string[]; // the 'a of fn name<'a>
  block?: number; // where the impl that it is in starts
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
  | { kind: "drop" } // Rust's own drop
  | { kind: "unknown"; error: Diagnostic };

export type StructItem = {
  name: string;
  nameSpan: Span;
  // Written with a fn inside it. rustc then says nothing of its fields.
  broken?: boolean;
  fields: { name: string; span: Span; type: TypeNode }[];
};

// The body is that of the implied main. The functions are the ones written beside it.
export type Program = {
  body: BlockExpr;
  functions: FunctionItem[]; // with the methods of each impl, in the order written
  structs: StructItem[];
  types: string[]; // the names of the command types and of the structs
  // Names that are used as types, and are not.
  // Where a line that is not a let has no ";". rustc takes nothing from such a line.
  spoiled: Span[];
  // aside: in a struct or after impl, so in no body. rustc still looks at the bodies.
  unknownTypes: { name: string; span: Span; code: "E0425" | "E0422" | "E0433"; aside?: boolean }[];
  // Instructions that rustc threw away after a syntax error. It does not look for moves
  // in a body that has one.
  dropped: Span[];
};

// if, match, the loops and blocks need no ";" and are not ticks of their own.
export function isBlockLike(expr: Expr): boolean {
  const { kind } = expr;
  return ["block", "if", "match", "while", "loop", "for"].includes(kind);
}

// Marks the values that a let keeps alive: in let x = &value and the like, the value lives
// for as long as x would.
export function extend(expr: Expr): void {
  if (expr.kind === "borrow") return keep(expr.target);
  if (expr.kind === "block" && expr.tail) extend(expr.tail);
  if (expr.kind === "if" && expr.otherwise) {
    extend(expr.then);
    extend(expr.otherwise);
  }
}

function keep(expr: Expr): void {
  if (["field", "index", "slice", "member"].includes(expr.kind)) {
    return keep((expr as FieldExpr).value);
  }
  if (expr.kind === "name" || expr.kind === "deref") return;
  expr.extended = true;
  extend(expr);
}

// Whether a value is so plain that Rust keeps it for the whole program when it is lent.
export function isConstant(expr: Expr): boolean {
  if (["number", "bool", "string", "unit"].includes(expr.kind)) return true;
  if (expr.kind === "tuple" || expr.kind === "array") return expr.items.every(isConstant);
  if (expr.kind === "none") return true;
  if (expr.kind === "some") return expr.args.every(isConstant);
  if (expr.kind === "struct") return expr.fields.every(({ value }) => isConstant(value));
  if (expr.kind === "repeat") return isConstant(expr.value);
  if (expr.kind === "unary") return isConstant(expr.operand);
  if (expr.kind !== "binary" || !["+", "-", "*"].includes(expr.operator)) return false;
  return isConstant(expr.left) && isConstant(expr.right);
}

// The variable that a place is in or is part of. null for one behind a reference.
export function rootVariable(expr: Expr): Variable | null {
  if (expr.kind === "name") return expr.variable;
  if (expr.kind === "field" || expr.kind === "index" || expr.kind === "member") {
    return rootVariable(expr.value);
  }
  return null;
}

export function forEachChild(expr: Expr, visit: (child: Expr) => void): void {
  switch (expr.kind) {
    case "call":
    case "path":
    case "some":
      return expr.args.forEach(visit);
    case "struct":
      return expr.fields.forEach(({ value }) => visit(value));
    case "let":
    case "member":
      return visit(expr.value);
    case "method":
      visit(expr.receiver);
      return expr.args.forEach(visit);
    case "unary":
      return visit(expr.operand);
    case "cast":
    case "field":
    case "deref":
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
    case "slice":
      visit(expr.value);
      if (expr.start) visit(expr.start);
      if (expr.end) visit(expr.end);
      return;
    case "set":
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
