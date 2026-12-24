// Links every name in the tree to its variable or function, and reports the names that
// cannot be found. Code that rustc would judge in ways we do not copy is unsupported.
import {
  forEachChild,
  type CallExpr,
  type Expr,
  type FunctionItem,
  type NameExpr,
  type Program,
  type Target,
  type Variable,
} from "./ast";
import { list } from "./commands";
import { Unsupported } from "./lexer";
import type { CommandSignature, Diagnostic, Span } from "./types";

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

const isCapital = (name: string) => /^[A-Z]/.test(name);
const isRustName = (name: string) => RUST_NAMES.has(name) || name.startsWith("rustc_");

// Whether the result is a reference with nothing to say what it borrows from. rustc
// lets the lifetime be left out only when exactly one reference goes in.
export const lacksLifetime = ({ params, result }: FunctionItem) =>
  result?.type.kind === "ref" &&
  params.filter(({ annotation }) => annotation.type.kind === "ref").length !== 1;

function missingLifetime({ name, params, result }: FunctionItem): Diagnostic {
  const span = result?.span ?? { start: 0, end: 0, line: 1 };
  const refs = params.filter(({ annotation }) => annotation.type.kind === "ref");
  const why =
    refs.length === 0
      ? "but no reference goes into its brackets. So Rust cannot tell what the result borrows from. Give back the value itself, without &."
      : `but ${refs.length} references go into its brackets. So Rust cannot tell which one the result borrows from. Take only one reference.`;
  return {
    code: "E0106",
    message: "missing lifetime specifier",
    plain: `${name} gives back a reference, ${why}`,
    // rustc marks the & alone.
    span: { start: span.start, end: span.start + 1, line: span.line },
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
  readonly unknownValues: Diagnostic[] = [];

  constructor(
    private readonly program: Program,
    private readonly commands: CommandSignature[],
  ) {}

  run(): void {
    for (const item of this.program.functions) this.declare(item);
    this.expr(this.program.body);
    for (const item of this.program.functions) this.functionBody(item);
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

  private functionBody({ params, body, nameSpan }: FunctionItem): void {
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
            for (const found of patterns)
              if (found.kind === "bind") this.bindPattern(found.variable);
            this.expr(body);
          });
        }
        return;
      default:
        return forEachChild(expr, (child) => this.expr(child));
    }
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
    const help = meant ? `Did you mean ${meant}?` : "Make it with let before you use it.";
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

  private unknownFunction(name: string, span: Span): Diagnostic {
    const capital = isCapital(name);
    if (isRustName(name)) throw new Unsupported(span, `the Rust name ${name}`);
    // A capital usually names a type in Rust, and Rust has many of those.
    if (capital && !this.commands.some((command) => sameIgnoringCase(command.name, name))) {
      throw new Unsupported(span, `the name ${name}`);
    }
    const commands = this.commands.map((command) => command.name);
    const meant = similar(name, [...commands, ...this.functions.keys()], 2);
    const help = meant ? `Did you mean ${meant}?` : `In this step you can use ${list(commands)}.`;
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

// Gives the lifetimes that are missing and then the unknown values, in the order that
// rustc lists them, before everything that is about types.
export function checkNames(program: Program, commands: CommandSignature[]): Diagnostic[] {
  const resolver = new Resolver(program, commands);
  resolver.run();
  const lifetimes = program.functions.filter(lacksLifetime).map(missingLifetime);
  return [...lifetimes, ...resolver.unknownValues.sort((a, b) => a.span.start - b.span.start)];
}
