// Links every name in the tree to its variable or function, and reports the names that
// cannot be found. Code that rustc would judge in ways we do not copy is unsupported.
import {
  forEachChild,
  type CallExpr,
  type Expr,
  type FunctionItem,
  type TypeNode,
  type NameExpr,
  type Pattern,
  type Program,
  type Target,
  type Variable,
} from "./ast";
import { commandTypes, list } from "./commands";
import { Unsupported } from "./lexer";
import { rustHasMethod } from "./method-names";
import { boundIn } from "./match";
import type { CommandSignature, Diagnostic, RustType, Span } from "./types";
import { aOrAn, entry } from "./values";

// The compiler that RUST_NAMES was made with. verify:rust fails when the pinned
// compiler moves on, because a newly built-in name would get an invented E0425.
export const RUST_NAMES_VERSION = "1.100.1";

// Names that real Rust already has, so calling one is not "cannot find function".
// To remake the list, call every name in compiler/rustc_span/src/symbol.rs at that
// version and keep those rustc does not answer with "cannot find function". Names
// that start with rustc_ are all built-in attributes, so they are left out.
const RUST_NAMES = new Set(
  (
    "align_of align_of_val alloc_error_handler allow allow_internal_unsafe " +
    "allow_internal_unstable assert assert_eq assert_ne automatically_derived bench bool " +
    "cfg cfg_accessible cfg_attr cfg_eval cfg_select cfi_encoding char clippy cold " +
    "collapse_debuginfo column compile_error compiler_builtins concat concat_bytes " +
    "const_continue const_format_args core coroutine coverage crate_name crate_type " +
    "custom_mir dbg debug_assert debug_assert_eq debug_assert_ne debugger_visualizer " +
    "default_lib_allocator define_opaque deny deprecated deref derive derive_const " +
    "diagnostic doc drop eii eii_declaration env eprint eprintln expect export_name " +
    "export_stable f128 f16 f32 f64 feature ffi_const ffi_pure file forbid " +
    "force_target_feature format format_args fundamental global_allocator i128 i16 i32 " +
    "i64 i8 ignore include include_bytes include_str inline instruction_set " +
    "instrument_fn is_x86_feature_detected isize lang line link link_name link_ordinal " +
    "link_section linkage log_syntax loop_match macro_escape macro_export macro_use main " +
    "marker matches may_dangle miri module_path move_size_limit must_not_suspend " +
    "must_use naked needs_allocator needs_panic_runtime no_builtins no_core " +
    "no_implicit_prelude no_link no_main no_mangle no_std non_exhaustive optimize " +
    "option_env panic panic_handler panic_runtime patchable_function_entry path " +
    "pattern_complexity_limit pattern_type pin_v2 prelude_import print println " +
    "proc_macro proc_macro_attribute proc_macro_derive profiler_runtime recursion_limit " +
    "reexport_test_harness_main register_attribute_tool register_lint_tool register_tool " +
    "repr rust_analyzer rustfmt sanitize should_panic size_of size_of_val stable std str " +
    "stringify target_feature test test_case test_runner thread_local todo trace_macros " +
    "track_caller type_ascribe type_length_limit u128 u16 u32 u64 u8 unimplemented " +
    "unreachable unsafe_eii unstable unstable_feature_bound unstable_removed used usize " +
    "vec warn windows_subsystem write writeln"
  ).split(" "),
);

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      next[j] = Math.min(swap, (row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1);
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

const sameIgnoringCase = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Looking further would be slow in a very long program, and help nobody.
const MOST_NAMES_COMPARED = 100;
const LONGEST_NAME_COMPARED = 40;

// The name that was probably meant. furthest is how many letters may be wrong.
function similar(name: string, names: string[], furthest: number): string | undefined {
  const near = names.slice(0, MOST_NAMES_COMPARED);
  const sameLetters = near.find((candidate) => sameIgnoringCase(candidate, name));
  if (sameLetters || name.length > LONGEST_NAME_COMPARED) return sameLetters;
  const [closest] = near
    .filter((candidate) => Math.abs(candidate.length - name.length) <= furthest)
    .map((candidate) => ({ candidate, distance: editDistance(name, candidate) }))
    .filter(({ distance }) => distance <= furthest)
    .sort((a, b) => a.distance - b.distance);
  return closest?.candidate;
}

// Whether one name may be a slip for the other.
export const alikeNames = (one: string, other: string) =>
  similar(other, [one], Math.min(2, other.length - 1)) !== undefined;

const isCapital = (name: string) => /^[A-Z]/.test(name);
const isRustName = (name: string) => RUST_NAMES.has(name) || name.startsWith("rustc_");

const refsOf = (type: TypeNode | null) => type?.refs ?? [];
const lendsSelf = ({ takes }: FunctionItem) => takes === "ref" || takes === "mutRef";

// Whether the result is a reference with nothing to say what it borrows from. rustc
// lets the lifetime be left out only when exactly one reference goes in, or when self is
// one.
export const lacksLifetime = (item: FunctionItem) =>
  !lendsSelf(item) &&
  refsOf(item.result).some(({ lifetime }) => lifetime === null) &&
  item.params.flatMap(({ annotation }) => refsOf(annotation)).length !== 1;

// The references in a type of a function that name a lifetime it does not have.
export const undeclaredIn = ({ lifetimes }: FunctionItem, type: TypeNode | null) =>
  refsOf(type).filter(({ lifetime }) => {
    return lifetime !== null && lifetime !== "'static" && !lifetimes?.includes(lifetime);
  });

// Whether a function names a lifetime that it does not have.
const undeclared = (item: FunctionItem) =>
  [...item.params.map(({ annotation }) => annotation), item.result].flatMap((type) =>
    undeclaredIn(item, type),
  );

// rustc gives a function with either mistake no type that a call could use.
export const wrongLifetimes = (item: FunctionItem) =>
  lacksLifetime(item) || undeclared(item).length > 0;

// The parameters that a reference in the result may borrow from.
export function lends(item: FunctionItem): number[] {
  const [first] = refsOf(item.result);
  if (!first) return [];
  if (first.lifetime === null && lendsSelf(item)) return [0];
  return item.params.flatMap(({ annotation }, index) => {
    const refs = refsOf(annotation);
    const linked = refs.some(({ lifetime }) => lifetime === first.lifetime);
    return (first.lifetime === null ? refs.length > 0 : linked) ? [index] : [];
  });
}

function undeclaredLifetime(lifetime: string, span: Span, name: string): Diagnostic {
  return {
    code: "E0261",
    message: `use of undeclared lifetime name \`${lifetime}\``,
    plain: `the lifetime ${lifetime} must be named after the function's name first. Write fn ${name}<${lifetime}>(...).`,
    span,
    related: [],
  };
}

function missingLifetime({ name, params, result }: FunctionItem): Diagnostic {
  const missing = refsOf(result).find(({ lifetime }) => lifetime === null);
  const span = missing?.span ?? { start: 0, end: 0, line: 1 };
  const refs = params.filter(({ annotation }) => refsOf(annotation).length > 0);
  const why =
    refs.length === 0
      ? "but no reference goes into its brackets. So Rust cannot tell what the result borrows from. Give back the value itself, without &."
      : `but ${refs.length} references go into its brackets. So Rust cannot tell which one the result borrows from. Name a lifetime, such as 'a, and write it on each & that the result may borrow from: fn ${name}<'a>(...).`;
  return {
    code: "E0106",
    message: "missing lifetime specifier",
    plain: `${name} gives back a reference, ${why}`,
    // rustc marks the & alone.
    span,
    related: refs.map(({ annotation }) => ({
      span: annotation.span,
      label: "a reference goes in",
    })),
  };
}

// The variables that can be seen at one place.
class Scope {
  private readonly variables = new Map<string, Variable[]>();
  private readonly made: string[] = [];

  find(name: string): Variable | undefined {
    return this.variables.get(name)?.at(-1);
  }

  add(variable: Variable): void {
    const same = this.variables.get(variable.name);
    if (same) same.push(variable);
    else this.variables.set(variable.name, [variable]);
    this.made.push(variable.name);
  }

  // Forgets the variables that inside makes.
  within(inside: () => void): void {
    const before = this.made.length;
    inside();
    for (const name of this.made.splice(before)) {
      const same = this.variables.get(name);
      same?.pop();
      if (same?.length === 0) this.variables.delete(name);
    }
  }

  names(): string[] {
    return [...this.variables.keys()];
  }
}

function callsUnknown(expr: Expr): boolean {
  let found = expr.kind === "call" && expr.target?.kind === "unknown";
  forEachChild(expr, (child) => (found ||= callsUnknown(child)));
  return found;
}

function checkBinding({ name, span }: { name: string; span: Span }): void {
  if (!isCapital(name)) return;
  const advice = "Start names with a small letter.";
  throw new Unsupported(span, `the name ${name}, with its capital letter`, advice);
}

class Resolver {
  private scope = new Scope();
  private readonly functions = new Map<string, FunctionItem>();
  // The variables of the main program that are made before the function being read.
  private outside = new Set<string>();
  private within: FunctionItem | null = null; // the function being read
  readonly unknownValues: Diagnostic[] = [];
  // rustc says these as it reads, so before the names that it cannot find.
  readonly shadowing: Diagnostic[] = [];

  constructor(
    private readonly program: Program,
    private readonly commands: CommandSignature[],
  ) {}

  run(): void {
    for (const { name, nameSpan: span, fields } of this.program.structs) {
      for (const { type } of fields) this.refuseInside(name, type.type, span);
    }
    for (const item of this.program.functions) if (!item.owner) this.declare(item);
    this.expr(this.program.body);
    for (const item of this.program.functions) this.functionBody(item);
  }

  // A struct that has one of its own kind in it would never end.
  private refuseInside(name: string, type: RustType, span: Span, seen: string[] = []): void {
    if (type.kind === "option" || type.kind === "array") {
      return this.refuseInside(name, type.of, span, seen);
    }
    if (type.kind === "tuple") {
      return type.items.forEach((item) => this.refuseInside(name, item, span, seen));
    }
    if (type.kind !== "named" || seen.includes(type.name)) return;
    if (type.name === name)
      throw new Unsupported(span, `${aOrAn(name)} with another ${name} in it`);
    const inner = this.program.structs.find((item) => item.name === type.name);
    for (const field of inner?.fields ?? []) {
      this.refuseInside(name, field.type.type, span, [...seen, type.name]);
    }
  }

  private declare(item: FunctionItem): void {
    const { name, nameSpan: span } = item;
    checkBinding({ name, span });
    if (this.functions.has(name)) {
      throw new Unsupported(span, `two functions called ${name}`);
    }
    if (this.commands.some((command) => command.name === name)) {
      throw new Unsupported(span, `a function of your own called ${name}, like one of Ferro's`);
    }
    this.functions.set(name, item);
  }

  private functionBody(item: FunctionItem): void {
    const { params, body, nameSpan } = item;
    this.within = item;
    this.scope = new Scope();
    this.outside = new Set(
      this.program.body.statements.flatMap((statement) =>
        statement.kind === "let" && statement.variable.span.start < nameSpan.start
          ? [
              statement.variable.name,
              ...(statement.pattern?.variables ?? []).map(({ name }) => name),
            ]
          : [],
      ),
    );
    for (const { variable } of params) {
      if (this.scope.find(variable.name)) {
        throw new Unsupported(variable.span, `two values called ${variable.name}`);
      }
      this.bind(variable);
    }
    this.expr(body);
  }

  private bind(variable: Variable): void {
    checkBinding(variable);
    this.scope.add(variable);
  }

  private expr(expr: Expr): void {
    switch (expr.kind) {
      case "name":
        return this.value(expr);
      case "call":
        return this.call(expr);
      case "method": {
        // Python has a command after the robot's name and a dot.
        const { receiver, name } = expr;
        const known = this.unknownValues.length;
        this.expr(receiver);
        const unknown = this.unknownValues[known];
        if (unknown && receiver.kind === "name" && this.find(name)?.kind === "command") {
          unknown.plain = `there is no variable called ${receiver.name} here. A command is called by its name alone, with no dot: ${name}(...).`;
        }
        return expr.args.forEach((arg) => this.expr(arg));
      }
      case "assign":
        this.value(expr.target);
        return this.expr(expr.value);
      case "block":
        return this.scope.within(() => {
          for (const statement of expr.statements) {
            if (statement.kind === "expr") {
              this.expr(statement.expr);
              continue;
            }
            if (statement.value) this.expr(statement.value);
            this.bind(statement.variable);
            statement.pattern?.variables.forEach((variable) => this.bind(variable));
          }
          if (expr.tail) this.expr(expr.tail);
        });
      case "for":
        this.expr(expr.start);
        if (expr.end) this.rangeEnd(expr.start, expr.end);
        return this.scope.within(() => {
          this.bind(expr.variable);
          this.expr(expr.body);
        });
      case "match":
        this.expr(expr.scrutinee);
        for (const { patterns, body } of expr.arms) {
          this.scope.within(() => {
            for (const found of patterns) this.pattern(found);
            this.expr(body);
          });
        }
        return;
      case "if":
      case "while": {
        // The names of an if let are there only in its own curly brackets.
        const { condition } = expr;
        this.scope.within(() => {
          this.expr(condition);
          if (condition.kind === "let") this.pattern(condition.pattern);
          this.expr(expr.kind === "if" ? expr.then : expr.body);
        });
        if (expr.kind === "if" && expr.otherwise) this.expr(expr.otherwise);
        return;
      }
      default:
        return forEachChild(expr, (child) => this.expr(child));
    }
  }

  private pattern(found: Pattern): void {
    // After one with no brackets, the name Some may be a variable to rustc, which we do
    // not follow.
    const named = found.kind === "some" || found.kind === "wrong";
    if (named && this.shadowing.length > 0) {
      throw new Unsupported(found.span, "another pattern named Some after one with no brackets");
    }
    if (found.kind === "wrong" && found.early) {
      const said = found.error.code === "E0530" ? this.shadowing : this.unknownValues;
      said.push(found.error);
    }
    for (const variable of boundIn(found)) this.bindPattern(variable);
  }

  // A name in a pattern. A function's name there means something else to rustc.
  private bindPattern(variable: Variable): void {
    if (this.find(variable.name)) {
      throw new Unsupported(
        variable.span,
        `the name of the function ${variable.name} in a pattern`,
      );
    }
    this.bind(variable);
  }

  // rustc may take "a..f()" for a slip in writing "a.f()", and then it reports the
  // unknown function earlier. We have only checked that it waits after a number.
  private rangeEnd(start: Expr, end: Expr): void {
    this.expr(end);
    if (start.kind !== "number" && callsUnknown(end)) {
      throw new Unsupported(end.span, "a range that ends with an unknown function");
    }
  }

  private find(name: string): Target | null {
    const item = this.functions.get(name);
    if (item) return { kind: "function", item };
    if (name === "drop") return { kind: "drop" };
    const command = this.commands.find((candidate) => candidate.name === name);
    return command ? { kind: "command", command } : null;
  }

  // A function cannot see the variables of the main program, and rustc may say so.
  private refuseOutside(name: string, span: Span): void {
    if (!this.outside.has(name)) return;
    const advice = "Give the value to the function in its brackets.";
    throw new Unsupported(span, `using ${name} from outside the function`, advice);
  }

  private value(expr: NameExpr): void {
    const { name, token: span } = expr;
    expr.variable = this.scope.find(name) ?? null;
    if (expr.variable) return;
    if (name === "self") {
      this.unknownValues.push({
        code: "E0424",
        message: "cannot find value `self` in this scope",
        plain:
          "there is no self here. Only a method that takes self, &self or &mut self in its brackets has one.",
        span,
        related: [],
      });
      return;
    }
    this.refuseCommandType(name, span);
    if (this.program.types.includes(name)) {
      this.unknownValues.push({
        code: "E0423",
        message: `cannot find value \`${name}\` in this scope`,
        plain: `${name} is a type, not a value. Make one with ${name} { ... }, with a value for each field.`,
        span,
        related: [],
      });
      return;
    }
    if (this.find(name)) throw new Unsupported(span, "a name with no brackets after it");
    if (isRustName(name)) throw new Unsupported(span, `the Rust name ${name}`);
    if (isCapital(name)) throw new Unsupported(span, `the name ${name}`);
    this.refuseOutside(name, span);
    // With one letter wrong out of one, every short name would look alike.
    const meant = similar(
      name,
      this.scope.names(),
      Math.min(name.length > 4 ? 2 : 1, name.length - 1),
    );
    let help = meant ? `Did you mean ${meant}?` : "Make it with let before you use it.";
    const { owner, takes } = this.within ?? {};
    const fields = this.program.structs.find((item) => item.name === owner)?.fields;
    if (takes && fields?.some((field) => field.name === name)) {
      help = `To use the field, write self.${name}.`;
    }
    if (name === "null" || name === "nil") help = "In Rust, a value that is not there is None.";
    this.unknownValues.push({
      code: "E0425",
      message: `cannot find value \`${name}\` in this scope`,
      plain: `there is no variable called ${name} here. ${help}`,
      span,
      related: [],
    });
  }

  private call(expr: CallExpr): void {
    const { name, nameSpan } = expr;
    if (expr.owner) return this.ownedCall(expr, expr.owner);
    if (this.scope.find(name)) {
      throw new Unsupported(nameSpan, `calling the variable ${name}`);
    }
    this.refuseOutside(name, nameSpan);
    expr.target = this.find(name) ?? {
      kind: "unknown",
      error: this.unknownFunction(name, nameSpan),
    };
    for (const arg of expr.args) this.expr(arg);
  }

  // Ship::new(...), a function of one of the player's types.
  private ownedCall(expr: CallExpr, owner: string): void {
    const { name, nameSpan: span } = expr;
    const { functions, types } = this.program;
    const [item, other] = functions.filter((one) => one.owner === owner && one.name === name);
    if (other) throw new Unsupported(span, `two functions called ${name}`);
    // rustc says that a type is not there when it gets to the call, even if an impl names it.
    const unknown = this.program.unknownTypes.find(
      ({ code, span }) => code === "E0433" && span.start === expr.span.start,
    );
    if (unknown) expr.target = { kind: "unknown", error: unknownType(unknown, types) };
    else if (item) expr.target = { kind: "function", item };
    else if (types.includes(owner)) {
      if (rustHasMethod("struct", name, "&mut") || ["default", "from", "try_from"].includes(name)) {
        throw new Unsupported(span, `${owner}::${name}`);
      }
      const known = functions.flatMap((one) => (one.owner === owner ? [one.name] : []));
      const meant = similar(name, known, 2);
      const help = meant ? `Did you mean ${meant}?` : `Write one in impl ${owner} { ... }.`;
      const error: Diagnostic = {
        code: "E0599",
        message: `no associated function or constant named \`${name}\` found for struct \`${owner}\` in the current scope`,
        plain: `${owner} has no function called ${name}. ${help}`,
        span,
        related: [],
      };
      expr.target = { kind: "unknown", error };
    }
    for (const arg of expr.args) this.expr(arg);
  }

  // To rustc the stand-in for a command's type, such as Map, is also a value of that
  // name. In the game only a command can give you one.
  private refuseCommandType(name: string, span: Span): void {
    if (!commandTypes(this.commands).includes(name)) return;
    const advice = `Only a command can give you ${aOrAn(name)}.`;
    throw new Unsupported(span, `the type ${name} used as a value`, advice);
  }

  private unknownFunction(name: string, span: Span): Diagnostic {
    const capital = isCapital(name);
    this.refuseCommandType(name, span);
    if (this.program.types.includes(name)) {
      return {
        code: "E0423",
        message: `cannot find function, tuple struct or tuple variant \`${name}\` in this scope`,
        plain: `${name} is not a function. A struct is made with curly brackets and the name of each field, like this: ${name} { ... }.`,
        span,
        related: [],
      };
    }
    if (isRustName(name)) throw new Unsupported(span, `the Rust name ${name}`);
    // A capital usually names a type in Rust, and Rust has many of those.
    if (capital && !this.commands.some((command) => sameIgnoringCase(command.name, name))) {
      throw new Unsupported(span, `the name ${name}`);
    }
    const commands = this.commands.map((command) => command.name);
    const meant = similar(name, [...commands, ...this.functions.keys()], 2);
    let help = meant ? `Did you mean ${meant}?` : `In this step you can use ${list(commands)}.`;
    const { owner, takes } = this.within ?? {};
    const own = this.program.functions.some((item) => item.owner === owner && item.name === name);
    if (takes && own) help = `To call the method, write self.${name}(...).`;
    if (name === "len") help = "In Rust, len is a method. Write list.len(), with your list's name.";
    const kind = capital ? "function, tuple struct or tuple variant" : "function";
    return {
      code: "E0425",
      message: `cannot find ${kind} \`${name}\` in this scope`,
      plain: `there is no function called ${name}. ${help}`,
      span,
      related: [],
    };
  }
}

const TYPE_NAMES: Record<string, string> = {
  int: "u32 or i32",
  string: "String",
  str: "String",
  boolean: "bool",
  list: "Vec<...>",
  List: "Vec<...>",
};

// A name used as a type that is not one.
function unknownType(
  { name, span, code }: Program["unknownTypes"][number],
  types: string[],
): Diagnostic {
  const what = code === "E0422" ? "struct, variant or union type" : "type";
  const meant = entry(TYPE_NAMES, name) ?? similar(name, types, 2);
  const help = meant ? `Did you mean ${meant}?` : `Make it first, with struct ${name} { ... }.`;
  return {
    code,
    message: `cannot find ${what} \`${name}\` in this scope`,
    plain: `there is no type called ${name}. ${help}`,
    span,
    related: [],
  };
}

const inOrder = (errors: Diagnostic[]) => errors.sort((a, b) => a.span.start - b.span.start);

// Gives the lifetimes that are missing and then the unknown values, in the order that
// rustc lists them, before everything that is about types.
export function checkNames(program: Program, commands: CommandSignature[]): Diagnostic[] {
  const resolver = new Resolver(program, commands);
  resolver.run();
  const lifetimes = program.functions.flatMap((item) => [
    ...undeclared(item).map(({ lifetime, span }) => {
      return undeclaredLifetime(lifetime ?? "", span, item.name);
    }),
    ...(lacksLifetime(item) && undeclared(item).length === 0 ? [missingLifetime(item)] : []),
  ]);
  // A type before :: is left to typecheck.ts.
  // rustc looks no further into a line that it drops.
  const read = ({ start }: Span) => !program.dropped.some((s) => s.start <= start && start < s.end);
  const types = program.unknownTypes
    .filter(({ code, span }) => code !== "E0433" && read(span))
    .map((unknown) => unknownType(unknown, program.types));
  const first = inOrder([...lifetimes, ...resolver.shadowing]);
  return [...first, ...inOrder([...resolver.unknownValues, ...types])];
}
