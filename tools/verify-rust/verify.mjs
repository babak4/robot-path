// Compares every Rust sample with the real rustc pinned in rust-toolchain.toml.
//
// Each sample is built as src/lang wraps it. For each program in lang-corpus/, the
// ordered list of error codes and lines must be the same three ways: what rustc
// says, what the program expects and what our interpreter says. Our messages must
// also be rustc's own words. In src/steps, each solution must compile with no errors
// or warnings, and the first error of each mistake must agree the same ways. Each
// Playground exercise's answer must build with no warnings, run, and print what it says.
// So must the program that "See the real thing" copies for each solution, which prints the
// robot commands in the order that our interpreter ran them.
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile, diagnostics, errorsOf, findRustc, inParallel, load } from "./rustc.mjs";

const lang = await load("src/lang/index.ts");
// The steps of levels 0 and 7 have commands for a terminal, and no Rust to compile.
const { codeSteps } = await load("src/steps/index.ts");
const { commands, cloneable } = await load("lang-corpus/commands.ts");
const { exercises } = await load("src/steps/exercises.ts");
const { startWorld } = await load("src/world/index.ts");

const rustc = findRustc();
if (rustc.problem) {
  console.error(rustc.problem);
  process.exit(1);
}
if (rustc.pinned !== lang.RUST_NAMES_VERSION) {
  console.error(
    [
      `The list of names Rust already has was made with rustc ${lang.RUST_NAMES_VERSION},`,
      `but rust-toolchain.toml pins ${rustc.pinned}. Remake RUST_NAMES in src/lang/check.ts`,
      "with the pinned compiler, then update RUST_NAMES_VERSION.",
    ].join("\n"),
  );
  process.exit(1);
}

// Builds the player's program with stand-ins for the commands.
async function compileSample(dir, source, { commands, cloneable }) {
  const { program, lineOffset } = lang.wrapForRustc(source, commands, cloneable);
  return { result: await compile(rustc, dir, program), lineOffset };
}

async function rustcErrors(dir, source, puzzle) {
  const { result, lineOffset } = await compileSample(dir, source, puzzle);
  return errorsOf(result, lineOffset);
}

function ourErrors(source, { commands, cloneable }) {
  const result = lang.run(source, commands, { cloneable });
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
    const puzzle = { commands, cloneable };
    const rustc = await rustcErrors(dir, source, puzzle);
    return compareLists(name, { expect, rustc, run: ourErrors(source, puzzle) });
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
  if (Object.values(lists).some((list) => show(list) !== expected)) {
    const report = Object.entries(lists).map(([key, list]) => `  ${key}: ${show(list)}`);
    return [[name, ...report].join("\n")];
  }
  const wrong = wrongMessages(lists);
  return wrong.length === 0 ? [] : [[name, ...wrong].join("\n")];
}

function puzzles() {
  return codeSteps.flatMap(({ id, puzzle, remix }) => [
    { name: `step ${id}`, puzzle },
    ...(remix ? [{ name: `step ${id} remix`, puzzle: remix }] : []),
  ]);
}

// A solution must give rustc nothing to say, not even a warning.
async function compareSolution(dir, name, puzzle) {
  const { solution, commands, cloneable } = puzzle;
  const { result } = await compileSample(dir, solution, puzzle);
  const complaints = diagnostics(result.stderr)
    .filter((d) => d.level === "error" || d.level === "warning")
    .map((d) => `  rustc ${d.level}: ${d.message}`);
  if (result.status !== 0 && complaints.length === 0) complaints.push(result.stderr);
  const ran = lang.run(solution, commands, { cloneable }).kind;
  if (ran !== "trace") complaints.push(`  run: ${ran}`);
  return complaints.length === 0 ? [] : [[`${name} solution`, ...complaints].join("\n")];
}

// The program for the Rust Playground must build with no warnings, run to its end, and use the
// same commands in the same order as our own run.
async function comparePlayground(dir, name, { solution, commands, cloneable, map }) {
  const ours = lang.run(solution, commands, { cloneable, host: startWorld(map).host });
  if (ours.kind !== "trace") return [`${name} playground\n  run: ${ours.kind}`];
  const program = lang.wrapForPlayground(solution, commands, lang.resultsOf(ours), cloneable);
  const result = await compile(rustc, dir, program);
  const complaints = diagnostics(result.stderr)
    .filter((d) => d.level === "error" || d.level === "warning")
    .map((d) => `  rustc ${d.level}: ${d.message}`);
  if (result.status !== 0 && complaints.length === 0) complaints.push(result.stderr);
  if (result.status === 0) {
    const ran = await runProgram(result.binary);
    if (ran.error) complaints.push(`  it did not run to the end: ${ran.error.message}`);
    const printed = ran.stdout.split("\n").flatMap((line) => /^\w+(?=\()/.exec(line) ?? []);
    const names = new Set(commands.map((command) => command.name));
    const played = ours.events.flatMap(({ command }) => (names.has(command) ? [command] : []));
    if (printed.join() !== played.join()) {
      complaints.push(`  prints: ${printed.join(" ")}`, `  our run: ${played.join(" ")}`);
    }
  }
  return complaints.length === 0 ? [] : [[`${name} playground`, ...complaints].join("\n")];
}

// Only the first error of a mistake is shown to the player, so only it is compared.
// The Playground program must give the same first error, on the same line of the player's.
async function compareMistake(dir, name, { source, code, line }, puzzle) {
  const program = lang.wrapForPlayground(source, puzzle.commands, {}, puzzle.cloneable);
  const above = program.slice(0, program.lastIndexOf("fn main() {\n")).split("\n").length;
  const first = (errors) => (typeof errors === "string" ? errors : errors.slice(0, 1));
  return compareLists(`${name} mistake ${JSON.stringify(source)}`, {
    expect: [{ code, line }],
    rustc: first(await rustcErrors(dir, source, puzzle)),
    playground: first(errorsOf(await compile(rustc, dir, program), above)),
    run: first(ourErrors(source, puzzle)),
  });
}

async function compareSteps(dir, samples) {
  const checks = samples.flatMap(({ name, puzzle }) => [
    () => compareSolution(dir, name, puzzle),
    () => comparePlayground(dir, name, puzzle),
    ...puzzle.mistakes.map((mistake) => () => compareMistake(dir, name, mistake, puzzle)),
  ]);
  return (await inParallel(checks, (check) => check())).flat();
}

function runProgram(binary) {
  return new Promise((done) => {
    execFile(binary, [], { encoding: "utf8", timeout: 10_000 }, (error, stdout, stderr) =>
      done({ error, stdout, stderr }),
    );
  });
}

// An exercise's answer is a full program, so it is built as it is, and then run.
async function compareExercise(dir, { answer, prints }, index) {
  const name = `exercise ${index + 1}`;
  const result = await compile(rustc, dir, answer);
  const complaints = diagnostics(result.stderr)
    .filter((d) => d.level === "error" || d.level === "warning")
    .map((d) => `  rustc ${d.level}: ${d.message}`);
  if (result.status !== 0) {
    if (complaints.length === 0) complaints.push(result.stderr);
    return [[name, ...complaints].join("\n")];
  }
  const ran = await runProgram(result.binary);
  if (ran.error) complaints.push(`  it did not run to the end: ${ran.error.message}`);
  else if (ran.stdout !== `${prints}\n`) {
    complaints.push(
      `  prints: ${JSON.stringify(ran.stdout)}`,
      `  expected: ${JSON.stringify(`${prints}\n`)}`,
    );
  }
  return complaints.length === 0 ? [] : [[name, ...complaints].join("\n")];
}

// Returns what went wrong, or nothing if every check passes.
async function check(dir) {
  const empty = await compile(rustc, dir, "fn main() {}\n");
  if (empty.status !== 0) {
    return `Compiler check failed: rustc could not build an empty program.\n${empty.stderr}`;
  }

  // The bad index is on line 3.
  const source = 'fn main() {\n    let cells = [1, 2, 3];\n    println!("{}", cells[5]);\n}\n';
  const lint = await compile(rustc, dir, source);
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
  `Step solutions: ${samples.length}, each also run as a Playground program. Step mistakes: ${mistakes.length}.`,
  `Corpus programs: ${programs.length}. Playground exercises: ${exercises.length}.`,
].join("\n");
const dir = mkdtempSync(join(tmpdir(), "verify-rust-"));
let failure;
try {
  failure = await check(dir);
  if (!failure) {
    const inSteps = await compareSteps(dir, samples);
    const inCorpus = await compareCorpus(dir, programs);
    const inExercises = (
      await inParallel(exercises, (exercise, index) => compareExercise(dir, exercise, index))
    ).flat();
    if (inSteps.length > 0 || inCorpus.length > 0 || inExercises.length > 0) {
      const summary = [
        `Step samples that disagree: ${inSteps.length}.`,
        `Corpus: ${inCorpus.length} of ${programs.length} programs disagree.`,
        `Playground exercises that disagree: ${inExercises.length}.`,
      ];
      failure = [...inSteps, ...inCorpus, ...inExercises, ...summary].join("\n");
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

console.log(`${rustc.version}\n${counts}\nAll agree.`);
