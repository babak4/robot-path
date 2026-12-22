// Compares every Rust sample with the real rustc pinned in rust-toolchain.toml.
//
// Milestone M0 only proves the pinned compiler runs. Milestone M2 adds the step
// solutions, the step mistakes and lang-corpus/, and compares code and line.
import { execFileSync } from "node:child_process";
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

const dir = mkdtempSync(join(tmpdir(), "verify-rust-"));
try {
  const file = join(dir, "main.rs");
  writeFileSync(file, "fn main() {}\n");
  execFileSync(
    "rustc",
    ["--edition=2024", "--error-format=json", "--emit=metadata", "--out-dir", dir, file],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
} catch {
  console.error("rustc could not compile an empty program.");
  process.exit(1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`${version}: compiler works. 0 samples to compare so far.`);
