// Compares every Rust sample with the real rustc pinned in rust-toolchain.toml.
//
// Milestone M0 only proves the pinned compiler runs. Milestone M2 adds the step
// solutions, the step mistakes and lang-corpus/, and compares code and line.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pinned = /channel\s*=\s*"([^"]+)"/.exec(readFileSync("rust-toolchain.toml", "utf8"))?.[1];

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

// Returns what went wrong, or nothing if both checks pass.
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

const dir = mkdtempSync(join(tmpdir(), "verify-rust-"));
let failure;
try {
  failure = check(dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
// Exit only after the temporary folder has gone: process.exit would skip finally.
if (failure) {
  console.error(failure);
  process.exit(1);
}

console.log(`${version}: compiler works. 0 samples to compare so far.`);
