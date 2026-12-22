import { digits, Unsupported } from "./lexer";
import type { Call } from "./parser";
import type { CommandSignature, Diagnostic } from "./types";

const U32_MAX = 4294967295n;

// Names that real Rust already has, so calling one is not "cannot find function".
// Found by calling every name in rustc 1.100.1's symbol list; redo that when the
// pinned compiler changes. Names that start
// with rustc_ are all built-in attributes.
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

function similar(name: string, commands: CommandSignature[]): CommandSignature | undefined {
  const sameLetters = commands.find((command) => sameIgnoringCase(command.name, name));
  if (sameLetters) return sameLetters;
  const [closest] = commands
    .map((command) => ({ command, distance: editDistance(name, command.name) }))
    .filter(({ distance }) => distance <= 2)
    .sort((a, b) => a.distance - b.distance);
  return closest?.command;
}

function list(words: string[]): string {
  const last = words.at(-1) ?? "";
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${last}` : last;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function unknownName(call: Call, commands: CommandSignature[]): Diagnostic {
  const { text, span } = call.name;
  const capital = /^[A-Z]/.test(text);
  if (RUST_NAMES.has(text) || text.startsWith("rustc_")) {
    throw new Unsupported(span, `the Rust name ${text}`);
  }
  // A capital usually names a type in Rust, and Rust has many of those.
  if (capital && !commands.some((command) => sameIgnoringCase(command.name, text))) {
    throw new Unsupported(span, `the name ${text}`);
  }
  const suggestion = similar(text, commands);
  const help = suggestion
    ? `Did you mean ${suggestion.name}?`
    : `In this step you can use ${list(commands.map((command) => command.name))}.`;
  const kind = capital ? "function, tuple struct or tuple variant" : "function";
  return {
    code: "E0425",
    message: `cannot find ${kind} \`${text}\` in this scope`,
    plain: `There is no function called ${text}. ${help}`,
    span,
    related: [],
  };
}

function wrongCount(call: Call, command: CommandSignature): Diagnostic {
  const { name, args } = call;
  const wanted = command.params.length;
  const given = args.length;
  const takes =
    wanted === 0
      ? "takes nothing in its brackets"
      : `needs ${count(wanted, "value")} in its brackets: ${list(command.params.map((p) => p.name))}`;
  const gave = given === 0 ? "none" : count(given, "value");
  return {
    code: "E0061",
    message: `this function takes ${count(wanted, "argument")} but ${count(given, "argument")} ${given === 1 ? "was" : "were"} supplied`,
    plain: `${name.text} ${takes}. You gave it ${gave}.`,
    span: name.span,
    related: [],
  };
}

// Unknown names and wrong counts, in the order they appear, as rustc gives them.
export function checkCalls(calls: Call[], commands: CommandSignature[]): Diagnostic[] {
  return calls.flatMap((call) => {
    const command = commands.find(({ name }) => name === call.name.text);
    if (!command) return [unknownName(call, commands)];
    return call.args.length === command.params.length ? [] : [wrongCount(call, command)];
  });
}

// rustc only looks for numbers that are too big once everything else is right.
export function checkNumbers(calls: Call[]): Diagnostic[] {
  return calls.flatMap(({ name, args }) =>
    args
      .filter((arg) => BigInt(digits(arg.text)) > U32_MAX)
      .map((arg) => ({
        code: "overflowing_literals",
        message: "literal out of range for `u32`",
        plain: `${arg.text} is too big for ${name.text}. The largest number it can take is ${U32_MAX}.`,
        span: arg.span,
        related: [],
      })),
  );
}
