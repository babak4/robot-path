// Compares every Rust sample with the real rustc pinned in rust-toolchain.toml.
//
// Each program in lang-corpus/ is built as src/lang wraps it. The ordered list of
// error codes and lines must be the same three ways: what rustc says, what the
// program expects and what our interpreter says.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runnerImport } from "vite";

// The interpreter is TypeScript, so Vite loads it.
const { module: lang } = await runnerImport(resolve("src/lang/index.ts"), { configFile: false });

// The commands that the programs in lang-corpus/ may use.
const commands = [
  { name: "walk", params: [{ name: "tiles", type: "u32" }] },
  { name: "turn_left", params: [] },
  { name: "turn_right", params: [] },
];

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
// such as a constant index that is out of bounds.
function compile(dir, name, source) {
  const file = join(dir, `${name}.rs`);
  writeFileSync(file, source);
  const args = ["--edition=2024", "--error-format=json", "--emit=link", "--out-dir", dir, file];
  return spawnSync("rustc", args, { encoding: "utf8" });
}

// rustc writes one JSON diagnostic per line to stderr.
function diagnostics(stderr) {
  return stderr
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));
}

// An error without a span only sums up the others, so it is left out.
function rustcErrors(dir, source) {
  const { program, lineOffset } = lang.wrapForRustc(source, commands);
  const result = compile(dir, "sample", program);
  const errors = diagnostics(result.stderr)
    .filter((d) => d.level === "error" && d.spans.length > 0)
    .map((d) => ({
      code: d.code?.code ?? null,
      line: d.spans.find((span) => span.is_primary).line_start - lineOffset,
    }));
  if (result.status !== 0 && errors.length === 0) {
    throw new Error(`rustc failed without an error we can read:\n${result.stderr}`);
  }
  return errors;
}

function ourErrors(source) {
  const result = lang.run(source, commands);
  if (result.kind === "unsupported") return `unsupported: ${result.what}`;
  if (result.kind === "trace") return [];
  return result.diagnostics.map((d) => ({ code: d.code, line: d.span.line }));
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

// Returns one report for each program where the three lists differ.
function compareCorpus(dir, programs) {
  return programs.flatMap(({ name, source, expect }) => {
    const lists = { expect, rustc: rustcErrors(dir, source), run: ourErrors(source) };
    if (show(lists.rustc) === show(lists.expect) && show(lists.run) === show(lists.expect)) {
      return [];
    }
    const report = Object.entries(lists).map(([key, list]) => `  ${key}: ${show(list)}`);
    return [[name, ...report].join("\n")];
  });
}

// Returns what went wrong, or nothing if every check passes.
function check(dir) {
  const empty = compile(dir, "empty", "fn main() {}\n");
  if (empty.status !== 0) {
    return `Compiler check failed: rustc could not build an empty program.\n${empty.stderr}`;
  }

  // The bad index is on line 3.
  const source = 'fn main() {\n    let cells = [1, 2, 3];\n    println!("{}", cells[5]);\n}\n';
  const lint = compile(dir, "out_of_bounds", source);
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

const programs = corpus();
const dir = mkdtempSync(join(tmpdir(), "verify-rust-"));
let failure;
try {
  failure = check(dir);
  if (!failure) {
    const disagreements = compareCorpus(dir, programs);
    if (disagreements.length > 0) {
      const summary = `${disagreements.length} of ${programs.length} programs disagree.`;
      failure = [...disagreements, summary].join("\n");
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

console.log(`${version}: compared ${programs.length} programs. All agree.`);
