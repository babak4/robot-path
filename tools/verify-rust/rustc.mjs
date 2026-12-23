// What verify:rust and fuzz:rust share: loading the game's code, the pinned rustc and
// reading what it says. Run them from the root of the project.
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { runnerImport } from "vite";

// The interpreter and the steps are TypeScript, so Vite loads them.
export const load = async (path) =>
  (await runnerImport(resolve(path), { configFile: false })).module;

// Checks that rustc is the pinned one. Gives its version and where the compiler
// itself is, or says what is wrong.
export function findRustc() {
  const pinned = /channel\s*=\s*"([^"]+)"/.exec(readFileSync("rust-toolchain.toml", "utf8"))?.[1];
  let version, path;
  try {
    version = execFileSync("rustc", ["--version"], { encoding: "utf8" }).trim();
    // The rustc on the PATH may only pass each call on, which takes time.
    const sysroot = execFileSync("rustc", ["--print", "sysroot"], { encoding: "utf8" }).trim();
    path = join(sysroot, "bin", "rustc");
  } catch {
    return { problem: "rustc was not found. Install rustup: https://rustup.rs" };
  }
  if (!pinned || !version.startsWith(`rustc ${pinned} `)) {
    return { problem: `Expected rustc ${pinned}, found: ${version}` };
  }
  return { pinned, version, path };
}

// Builds a Rust file in dir. Each build has its own name, so that builds can run side
// by side. binary is where "link" puts the program.
//
// emit is "link" or "obj". Both do all of rustc's checks, so they give the same errors,
// and "obj" is quicker because it stops before the program is put together. Never
// "metadata": it skips lints that rustc reports as errors, such as a constant index
// that is out of bounds.
let builds = 0;
export function compile(rustc, dir, source, emit = "link") {
  const name = `sample${builds++}`;
  const file = join(dir, `${name}.rs`);
  writeFileSync(file, source);
  const args = ["--edition=2024", "--error-format=json", `--emit=${emit}`, "--out-dir", dir, file];
  const options = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 };
  return new Promise((done, fail) => {
    execFile(rustc.path, args, options, (error, _, stderr) => {
      // A number is rustc's own exit status. Anything else means it did not run.
      if (error && typeof error.code !== "number") fail(error);
      else done({ status: error?.code ?? 0, stderr, binary: join(dir, name) });
    });
  });
}

// Runs work on every item, a few at a time, and gives the results in the same order. If
// one fails, no more are started. It throws only when nothing is still running, so that
// the folder they use can then be removed.
export async function inParallel(items, work) {
  const results = new Array(items.length);
  let next = 0;
  let failure;
  const worker = async () => {
    while (!failure && next < items.length) {
      const index = next++;
      try {
        results[index] = await work(items[index], index);
      } catch (error) {
        failure ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));
  if (failure) throw failure;
  return results;
}

// rustc writes one JSON diagnostic per line to stderr.
export function diagnostics(stderr) {
  return stderr
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));
}

// The errors in what compile gave, as code, line and message. A line is one of the
// player's, so lineOffset is taken off. An error without a span only sums up the
// others, so it is left out.
export function errorsOf({ status, stderr }, lineOffset) {
  const errors = diagnostics(stderr)
    .filter((d) => d.level === "error" && d.spans.length > 0)
    .map((d) => ({
      code: d.code?.code ?? null,
      line: d.spans.find((span) => span.is_primary).line_start - lineOffset,
      message: d.message,
    }));
  if (status !== 0 && errors.length === 0) {
    throw new Error(`rustc failed without an error we can read:\n${stderr}`);
  }
  return errors;
}
