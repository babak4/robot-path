// Compares the interpreter with the pinned rustc on random programs from generate.mjs:
//
//   npm run fuzz:rust -- --seed 1 --count 1000
//
// --features a,b uses those features of generate.mjs in place of the usual ones.
// The same seed, count and features give the same programs. For each program that the interpreter
// can judge, rustc must give the same errors: the same codes, lines and messages, in the
// same order. A program that both accept is also run, and must give Ferro the same
// commands. When a program does not agree, it is made as small as it can be while it
// still disagrees in the same way, then printed.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { compile, errorsOf, findRustc, inParallel, load } from "../verify-rust/rustc.mjs";
import { FEATURES, generate, seeded, tokens } from "./generate.mjs";
import { startInterpreter } from "./interpreter.mjs";

const lang = await load("src/lang/index.ts");
const { commands, cloneable } = await load("lang-corpus/commands.ts");

// How many programs are compared, and put into one binary, at a time.
const BATCH = 500;
const SHRINK_BATCH = 64;
// Far longer than any program needs. One that takes this long does not come to an end.
const RUN_LIMIT_MS = 10_000;

function options() {
  const { values } = parseArgs({
    options: {
      seed: { type: "string", default: "1" },
      count: { type: "string", default: "1000" },
      features: { type: "string", default: FEATURES.join(",") },
    },
  });
  const whole = (name) => {
    const number = Number(values[name]);
    if (Number.isSafeInteger(number) && number > 0) return number;
    throw new Error(`--${name} needs a whole number above 0, not ${values[name]}.`);
  };
  return { seed: whole("seed"), count: whole("count"), features: values.features.split(",") };
}

const show = (errors) =>
  errors.map(({ code, line, message }) => `${code ?? "syntax"} on line ${line}: ${message}`);

// What the commands of a trace would print.
const printed = (events) =>
  events
    .filter(({ command }) => command !== null)
    .map(({ command, args }) => [command, ...args.map(shown)])
    .map((words) => words.join(" "));

// Text is not printed, so that each command stays on one line.
function shown(arg) {
  if (typeof arg === "string") return "text";
  if (typeof arg !== "object") return String(arg);
  if ("option" in arg) return arg.option === null ? "None" : `Some(${shown(arg.option)})`;
  if ("list" in arg) return `[${arg.list.map(shown).join(", ")}]`;
  return `${arg.type} ${arg.id}`;
}

const HANGS = "the interpreter does not return";

// Compares the errors of one program. Gives unsupported, or a disagreement (kind, ours,
// theirs), or what the program has to print when it is run (expected).
async function judge(rustc, dir, source) {
  const { result, crash, hung } = await interpreter.run(source);
  if (hung) return { source, kind: HANGS, ours: [], theirs: [] };
  if (crash) return { source, kind: "the interpreter crashes", ours: [crash], theirs: [] };
  if (result.kind === "unsupported") return { source, unsupported: result.what };

  const { program, lineOffset } = lang.wrapForRustc(source, commands, cloneable);
  let theirs;
  try {
    theirs = show(errorsOf(await compile(rustc, dir, program, "obj"), lineOffset));
  } catch (error) {
    const kind = "rustc gives no answer that we can read";
    return { source, kind, ours: [], theirs: [error.message] };
  }
  const found = result.kind === "error" ? result.diagnostics : [];
  const ours = show(found.map(({ code, span, message }) => ({ code, line: span.line, message })));
  if (ours.join("\n") !== theirs.join("\n")) {
    let kind = "our errors are not rustc's";
    if (ours.length === 0) kind = "we accept what rustc rejects";
    if (theirs.length === 0) kind = "we invent an error";
    return { source, kind, ours, theirs };
  }
  if (result.kind === "error") return { source, errors: true };
  const finished = result.stopped === "finished";
  return { source, expected: printed(result.events), finished };
}

// What prints a value as shown does.
const SHOW = `trait Show { fn show(&self) -> String; }
impl Show for u8 { fn show(&self) -> String { self.to_string() } }
impl Show for u32 { fn show(&self) -> String { self.to_string() } }
impl Show for usize { fn show(&self) -> String { self.to_string() } }
impl Show for i32 { fn show(&self) -> String { self.to_string() } }
impl Show for bool { fn show(&self) -> String { self.to_string() } }
impl Show for str { fn show(&self) -> String { "text".to_string() } }
impl Show for String { fn show(&self) -> String { "text".to_string() } }
impl Show for (i32, i32) { fn show(&self) -> String { format!("[{}, {}]", self.0, self.1) } }
impl<T: Show + ?Sized> Show for &T { fn show(&self) -> String { (**self).show() } }
impl<T: Show + ?Sized> Show for &mut T { fn show(&self) -> String { (**self).show() } }
impl<T: Show> Show for [T] {
    fn show(&self) -> String {
        format!("[{}]", self.iter().map(|item| item.show()).collect::<Vec<_>>().join(", "))
    }
}
impl<T: Show> Show for Vec<T> { fn show(&self) -> String { self[..].show() } }
impl<T: Show> Show for Option<T> {
    fn show(&self) -> String {
        match self { Some(item) => format!("Some({})", item.show()), None => "None".to_string() }
    }
}
static MADE: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
fn next_id() -> u32 { MADE.fetch_add(1, std::sync::atomic::Ordering::Relaxed) }
`;

// A command type whose values are numbered, and say when they are dropped.
const numbered = (type) => `struct ${type}(u32);
impl ${type} { fn made() -> ${type} { ${type}(next_id()) } }
impl Show for ${type} { fn show(&self) -> String { format!("${type} {}", self.0) } }
impl Drop for ${type} { fn drop(&mut self) { println!("drop {}", self.show()); } }
`;

// The program as a Rust file in which each command says what it was given.
function printing(source) {
  let { program } = lang.wrapForRustc(source, commands, cloneable);
  const types = [...program.matchAll(/^struct (\w+);$/gm)].map(([, type]) => type);
  for (const type of types.filter(
    (name) => program.indexOf(`struct ${name};`) < program.indexOf("fn main() {"),
  )) {
    program = program.replace(`struct ${type};`, () => numbered(type));
    program = program.replace(`#[derive(Clone)]\nstruct ${type}(`, () => {
      return `impl Clone for ${type} { fn clone(&self) -> ${type} { ${type}::made() } }\nstruct ${type}(`;
    });
    for (const { name, result } of commands) {
      if (result.kind !== "named" || result.name !== type) continue;
      program = program.replace(`fn ${name}() -> ${type} { ${type} }`, () => {
        return `fn ${name}() -> ${type} { ${type}::made() }`;
      });
    }
  }
  program = `${SHOW}${program}`;
  for (const command of commands) {
    const given = command.params.map(({ name }) => `, ${name}.show()`);
    const words = [command.name, ...given.map(() => "{}")].join(" ");
    const print = `println!("${words}"${given.join("")});`;
    // What a command is given is not dropped: the game has no event for that.
    const kept = command.params.filter(({ type }) => type.kind !== "ref");
    const keep = kept.map(({ name }) => ` std::mem::forget(${name});`).join("");
    program = program.replace(
      `${lang.rustSignature(command)} {`,
      (start) => `${start} ${print}${keep}`,
    );
  }
  return program;
}

// Runs one of the programs in the binary. It is stopped once it has printed `most`
// lines, or after too long.
function execute(binary, index, most) {
  return new Promise((done, fail) => {
    const child = spawn(binary, [String(index)], { stdio: ["ignore", "pipe", "ignore"] });
    let output = "";
    let slow = false;
    const timer = setTimeout(() => {
      slow = true;
      child.kill("SIGKILL");
    }, RUN_LIMIT_MS);
    child.stdout.on("data", (data) => {
      output += data;
      if (output.split("\n").length > most) child.kill("SIGKILL");
    });
    child.on("error", fail);
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      const end = slow ? "did not end" : `ended with ${status ?? signal}`;
      done({ lines: output.split("\n").slice(0, -1), end });
    });
  });
}

// Runs the accepted programs and compares what they print with our trace. They all go
// into one binary, because macOS is slow to start each new binary for the first time.
// Gives the disagreements in place of the verdicts that had them.
async function compareRuns(rustc, dir, verdicts) {
  // A program that reaches the tick limit with no command may never print anything.
  const ran = verdicts.filter(
    ({ expected, finished }) => expected && (finished || expected.length > 0),
  );
  if (ran.length === 0) return verdicts;

  const modules = ran.map(
    ({ source }, index) =>
      `mod p${index} {\n${printing(source)}pub fn start() {\n    main();\n}\n}\n`,
  );
  const arms = ran.map((_, index) => `        "${index}" => p${index}::start(),\n`);
  const main = `fn main() {\n    match std::env::args().nth(1).unwrap().as_str() {\n${arms.join("")}        _ => {}\n    }\n}\n`;
  const built = await compile(rustc, dir, `#![allow(warnings)]\n${modules.join("")}${main}`);
  if (built.status !== 0) {
    throw new Error(`rustc could not build the programs it had accepted:\n${built.stderr}`);
  }

  const differences = new Map();
  await inParallel(ran, async (verdict, index) => {
    const { source, expected, finished } = verdict;
    // A program that finished may print no more, but for what is dropped at its end, which
    // our trace leaves out. The other kind has more to say.
    const most = finished ? expected.length + 1000 : expected.length;
    const { lines, end } = await execute(built.binary, index, most);
    const compared = lines.slice(0, expected.length);
    const rest = finished ? lines.slice(expected.length) : [];
    const quiet = rest.every((line) => line.startsWith("drop "));
    const same = quiet && compared.join("\n") === expected.join("\n");
    if (same && (!finished || end === "ended with 0")) return;
    differences.set(verdict, {
      source,
      kind: "the run is not what rustc's program does",
      ours: [...expected, finished ? "(finished)" : "(tick limit)"],
      theirs: [...lines, `(${end})`],
    });
  });
  return verdicts.map((verdict) => differences.get(verdict) ?? verdict);
}

async function compare(rustc, dir, sources) {
  const verdicts = await inParallel(sources, (source) => judge(rustc, dir, source));
  return compareRuns(rustc, dir, verdicts);
}

// Where each pair of brackets opens and closes.
function brackets(list) {
  const open = [];
  const pairs = [];
  list.forEach((token, index) => {
    if (token === "(" || token === "{") open.push(index);
    else if ((token === ")" || token === "}") && open.length > 0) pairs.push([open.pop(), index]);
  });
  return pairs.sort(([a, b], [c, d]) => d - c - (b - a));
}

// Programs with something taken out, the largest things first.
function* reductions(source) {
  const lines = source.split("\n");
  for (let size = lines.length >> 1; size > 0; size >>= 1) {
    for (let at = 0; at < lines.length; at++) yield lines.toSpliced(at, size).join("\n");
  }
  const list = tokens(source);
  for (const [open, close] of brackets(list)) {
    const inside = list.slice(open + 1, close);
    const around = (middle) => list.toSpliced(open, close - open + 1, ...middle).join("");
    yield around([]);
    yield around(inside);
    yield around([list[open], list[close]]);
    yield around(["0"]);
  }
  for (const size of [32, 24, 16, 12, 8, 6, 5, 4, 3, 2, 1]) {
    for (let at = 0; at < list.length; at++) yield list.toSpliced(at, size).join("");
  }
  for (const [at, token] of list.entries()) {
    if (/^\s+$/.test(token)) yield list.with(at, token.includes("\n") ? "\n" : " ").join("");
    else yield list.with(at, "0").join("");
  }
}

// A step must make the program shorter, or earlier in the alphabet, so that shrinking ends.
const smaller = (a, b) => a.length < b.length || (a.length === b.length && a < b);

// Takes things out of a program for as long as it still disagrees in the same way.
async function shrink(rustc, dir, found) {
  let best = found;
  const tried = new Set();
  const step = async () => {
    let batch = [];
    const attempt = async () => {
      const verdicts = await compare(rustc, dir, batch);
      batch = [];
      return verdicts.find(({ kind }) => kind === best.kind);
    };
    for (const source of reductions(best.source)) {
      if (tried.has(source) || !smaller(source, best.source)) continue;
      tried.add(source);
      batch.push(source);
      if (batch.length < SHRINK_BATCH) continue;
      const next = await attempt();
      if (next) return next;
    }
    return attempt();
  };
  for (let next = await step(); next; next = await step()) best = next;
  return best;
}

const indented = (lines) => (lines.length === 0 ? ["nothing"] : lines).map((line) => `  ${line}`);

function report({ source, kind, ours, theirs }, original) {
  return [
    `\n--- ${source === original ? "program" : "shrunk program"}: ${kind} ---`,
    source,
    "--- rustc ---",
    ...indented(theirs),
    "--- ours ---",
    ...indented(ours),
    "--- before shrinking ---",
    original,
  ].join("\n");
}

function summary(verdicts) {
  const reasons = new Map();
  let errors = 0;
  let traces = 0;
  for (const verdict of verdicts) {
    const { unsupported } = verdict;
    if (unsupported) reasons.set(unsupported, (reasons.get(unsupported) ?? 0) + 1);
    errors += verdict.errors ? 1 : 0;
    traces += verdict.expected ? 1 : 0;
  }
  const unsupported = [...reasons.values()].reduce((sum, n) => sum + n, 0);
  const share = ((100 * unsupported) / verdicts.length).toFixed(1);
  const common = [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 10);
  return [
    `Agreed: ${traces} accepted and ${errors} rejected.`,
    `Unsupported: ${unsupported} (${share}%). The most common reasons:`,
    ...common.map(([what, n]) => `  ${String(n).padStart(5)}  ${what}`),
  ].join("\n");
}

// Returns whether every program agreed.
async function fuzz(rustc, dir, { seed, count, features }) {
  const sources = Array.from({ length: count }, (_, index) =>
    generate(seeded(seed, index), features),
  );
  const verdicts = [];
  for (let start = 0; start < count; start += BATCH) {
    verdicts.push(...(await compare(rustc, dir, sources.slice(start, start + BATCH))));
  }
  console.log(`${rustc.version}\nSeed ${seed}, ${count} programs.\n${summary(verdicts)}`);

  const wrong = verdicts.filter(({ kind }) => kind);
  if (wrong.length === 0) {
    console.log("All agree.");
    return true;
  }
  // The shortest is the quickest to shrink, and likely the clearest.
  const [first] = wrong.toSorted((a, b) => a.source.length - b.source.length);
  const number = sources.indexOf(first.source);
  console.error(`\nDisagree: ${wrong.length}. Seed ${seed}, program ${number}: ${first.kind}.`);
  // Each try at shrinking a program that hangs would last the whole time limit.
  const shrunk = first.kind === HANGS ? first : await shrink(rustc, dir, first);
  console.error(report(shrunk, first.source));
  return false;
}

const chosen = options();
const rustc = findRustc();
if (rustc.problem) {
  console.error(rustc.problem);
  process.exit(1);
}
const interpreter = startInterpreter();
const dir = mkdtempSync(join(tmpdir(), "fuzz-rust-"));
const remove = () => rmSync(dir, { recursive: true, force: true });
// Stopping the fuzzer by hand would skip the finally below.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    remove();
    process.exit(1);
  });
}
try {
  if (!(await fuzz(rustc, dir, chosen))) process.exitCode = 1;
} finally {
  remove();
  await interpreter.stop();
}
