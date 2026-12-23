// Compares every Rust sample with the real rustc pinned in rust-toolchain.toml.
//
// Each sample is built as src/lang wraps it. For each program in lang-corpus/, the
// ordered list of error codes and lines must be the same three ways: what rustc
// says, what the program expects and what our interpreter says. Our messages must
// also be rustc's own words. In src/steps, each solution must compile with no errors
// or warnings, and the first error of each mistake must agree the same ways.
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runnerImport } from "vite";

// The interpreter and the steps are TypeScript, so Vite loads them.
const load = async (path) => (await runnerImport(resolve(path), { configFile: false })).module;
const lang = await load("src/lang/index.ts");
const { steps } = await load("src/steps/index.ts");

const { commands } = await load("lang-corpus/commands.ts");

const pinned = /channel\s*=\s*"([^"]+)"/.exec(readFileSync("rust-toolchain.toml", "utf8"))?.[1];
if (pinned !== lang.RUST_NAMES_VERSION) {
  console.error(
    [
      `The list of names Rust already has was made with rustc ${lang.RUST_NAMES_VERSION},`,
      `but rust-toolchain.toml pins ${pinned}. Remake RUST_NAMES in src/lang/check.ts`,
      "with the pinned compiler, then update RUST_NAMES_VERSION.",
    ].join("\n"),
  );
  process.exit(1);
}

let version;
try {
  version = execFileSync("rustc", ["--version"], { encoding: "utf8" }).trim();
} catch {
  console.error("rustc was not found. Install rustup: https://rustup.rs");
  process.exit(1);
}
if (!pinned || !version.startsWith(`rustc ${pinned} `)) {
  console.error(`Expected rustc ${pinned}, found: ${version}`);
  process.exit(1);
}

// Always a full build. --emit=metadata skips lints that rustc reports as errors,
// such as a constant index that is out of bounds. Each build has its own name, so
// that builds can run side by side.
let builds = 0;
function compile(dir, source) {
  const name = `sample${builds++}`;
  const file = join(dir, `${name}.rs`);
  writeFileSync(file, source);
  const args = ["--edition=2024", "--error-format=json", "--emit=link", "--out-dir", dir, file];
  const options = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 };
  return new Promise((done, fail) => {
    execFile("rustc", args, options, (error, _, stderr) => {
      // A number is rustc's own exit status. Anything else means it did not run.
      if (error && typeof error.code !== "number") fail(error);
      else done({ status: error?.code ?? 0, stderr });
    });
  });
}

// Runs work on every item, a few at a time, and gives the results in the same order.
async function inParallel(items, work) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));
  return results;
}

// rustc writes one JSON diagnostic per line to stderr.
function diagnostics(stderr) {
  return stderr
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));
}

// Builds the player's program with stand-ins for the commands.
async function compileSample(dir, source, commands) {
  const { program, lineOffset } = lang.wrapForRustc(source, commands);
  return { result: await compile(dir, program), lineOffset };
}

// An error without a span only sums up the others, so it is left out.
async function rustcErrors(dir, source, commands) {
  const { result, lineOffset } = await compileSample(dir, source, commands);
  const errors = diagnostics(result.stderr)
    .filter((d) => d.level === "error" && d.spans.length > 0)
    .map((d) => ({
      code: d.code?.code ?? null,
      line: d.spans.find((span) => span.is_primary).line_start - lineOffset,
      message: d.message,
    }));
  if (result.status !== 0 && errors.length === 0) {
    throw new Error(`rustc failed without an error we can read:\n${result.stderr}`);
  }
  return errors;
}

function ourErrors(source, commands) {
  const result = lang.run(source, commands);
  if (result.kind === "unsupported") return `unsupported: ${result.what}`;
  if (result.kind === "trace") return [];
  return result.diagnostics.map((d) => ({ code: d.code, line: d.span.line, message: d.message }));
}

function show(errors) {
  if (typeof errors === "string") return errors;
  return `[${errors.map((e) => `${e.code ?? "syntax"} on line ${e.line}`).join(", ")}]`;
}

function corpus() {
  return readdirSync("lang-corpus")
    .filter((file) => file.endsWith(".json"))
    .flatMap((file) => JSON.parse(readFileSync(join("lang-corpus", file), "utf8")));
}

// Returns one report for each program where the lists differ.
async function compareCorpus(dir, programs) {
  const reports = await inParallel(programs, async ({ name, source, expect }) => {
    const rustc = await rustcErrors(dir, source, commands);
    return compareLists(name, { expect, rustc, run: ourErrors(source, commands) });
  });
  return reports.flat();
}

// Our messages that are not rustc's, for lists that agree on codes and lines.
function wrongMessages({ rustc, run }) {
  return run.flatMap(({ message }, index) => {
    const theirs = rustc[index]?.message;
    return message === theirs ? [] : [`  message: ${message}\n  rustc's: ${theirs}`];
  });
}

// Returns a report if rustc or our interpreter differs from what is expected.
function compareLists(name, lists) {
  const expected = show(lists.expect);
  if (show(lists.rustc) !== expected || show(lists.run) !== expected) {
    const report = Object.entries(lists).map(([key, list]) => `  ${key}: ${show(list)}`);
    return [[name, ...report].join("\n")];
  }
  const wrong = wrongMessages(lists);
  return wrong.length === 0 ? [] : [[name, ...wrong].join("\n")];
}

function puzzles() {
  return steps.flatMap(({ id, puzzle, remix }) => [
    { name: `step ${id}`, puzzle },
    ...(remix ? [{ name: `step ${id} remix`, puzzle: remix }] : []),
  ]);
}

// A solution must give rustc nothing to say, not even a warning.
async function compareSolution(dir, name, { solution, commands }) {
  const { result } = await compileSample(dir, solution, commands);
  const complaints = diagnostics(result.stderr)
    .filter((d) => d.level === "error" || d.level === "warning")
    .map((d) => `  rustc ${d.level}: ${d.message}`);
  if (result.status !== 0 && complaints.length === 0) complaints.push(result.stderr);
  const ran = lang.run(solution, commands).kind;
  if (ran !== "trace") complaints.push(`  run: ${ran}`);
  return complaints.length === 0 ? [] : [[`${name} solution`, ...complaints].join("\n")];
}

// Only the first error of a mistake is shown to the player, so only it is compared.
async function compareMistake(dir, name, { source, code, line }, commands) {
  const first = (errors) => (typeof errors === "string" ? errors : errors.slice(0, 1));
  return compareLists(`${name} mistake ${JSON.stringify(source)}`, {
    expect: [{ code, line }],
    rustc: first(await rustcErrors(dir, source, commands)),
    run: first(ourErrors(source, commands)),
  });
}

async function compareSteps(dir, samples) {
  const checks = samples.flatMap(({ name, puzzle }) => [
    () => compareSolution(dir, name, puzzle),
    ...puzzle.mistakes.map((mistake) => () => compareMistake(dir, name, mistake, puzzle.commands)),
  ]);
  return (await inParallel(checks, (check) => check())).flat();
}

// Returns what went wrong, or nothing if every check passes.
async function check(dir) {
  const empty = await compile(dir, "fn main() {}\n");
  if (empty.status !== 0) {
    return `Compiler check failed: rustc could not build an empty program.\n${empty.stderr}`;
  }

  // The bad index is on line 3.
  const source = 'fn main() {\n    let cells = [1, 2, 3];\n    println!("{}", cells[5]);\n}\n';
  const lint = await compile(dir, source);
  const caught = diagnostics(lint.stderr).some(
    (d) =>
      d.level === "error" &&
      d.code?.code === "unconditional_panic" &&
      d.spans.some((span) => span.is_primary && span.line_start === 3),
  );
  if (lint.status === 0 || !caught) {
    return [
      "Lint self-check failed: rustc must reject an out-of-bounds index on line 3",
      "with unconditional_panic. Only a full build (--emit=link) reports it.",
      lint.stderr,
    ].join("\n");
  }
}

const samples = puzzles();
const programs = corpus();
const mistakes = samples.flatMap(({ puzzle }) => puzzle.mistakes);
const counts = [
  `Step solutions: ${samples.length}. Step mistakes: ${mistakes.length}.`,
  `Corpus programs: ${programs.length}.`,
].join("\n");
const dir = mkdtempSync(join(tmpdir(), "verify-rust-"));
let failure;
try {
  failure = await check(dir);
  if (!failure) {
    const inSteps = await compareSteps(dir, samples);
    const inCorpus = await compareCorpus(dir, programs);
    if (inSteps.length > 0 || inCorpus.length > 0) {
      const summary = [
        `Step samples that disagree: ${inSteps.length}.`,
        `Corpus: ${inCorpus.length} of ${programs.length} programs disagree.`,
      ];
      failure = [...inSteps, ...inCorpus, ...summary].join("\n");
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
// Exit only after the temporary folder has gone: process.exit would skip finally.
if (failure) {
  console.error(failure);
  process.exit(1);
}

console.log(`${version}\n${counts}\nAll agree.`);
