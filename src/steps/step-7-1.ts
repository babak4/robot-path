import type { TerminalFile } from "../terminal";
import type { TerminalStep } from "./types";

// Names that cannot be used: Rust's own crates and words, and names Windows keeps for itself.
const KEPT = new Set(
  (
    "alloc core proc_macro proc-macro std test build deps examples incremental " +
    "as async await break const continue crate dyn else enum extern false fn for if impl in let " +
    "loop match mod move mut pub ref return self static struct super trait true type unsafe use " +
    "where while abstract become box do final gen macro override priv try typeof unsized virtual yield " +
    "con prn aux nul com1 com2 com3 com4 com5 com6 com7 com8 com9 lpt1 lpt2 lpt3 lpt4 lpt5 lpt6 lpt7 lpt8 lpt9"
  ).split(" "),
);
const LICENCES = ["MIT", "Apache-2.0", "MIT OR Apache-2.0", "Apache-2.0 OR MIT"];

function check([name = "", version = "", description = "", licence = ""]: string[]): string | null {
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)) {
    return "Look at name. It starts with a letter, and has only the letters a to z, numbers, - and _.";
  }
  if (name.length > 64) return "Look at name. It can have 64 letters at most.";
  if (KEPT.has(name.toLowerCase())) return "Look at name. That name is kept for something else.";
  if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version)) {
    return "Look at version. It has three numbers with dots between them, such as 0.1.0";
  }
  if (/["\\]/.test(description)) {
    return 'Look at description. Leave out " and \\ because they mean something else in this file.';
  }
  if ((description.match(/\p{L}/gu) ?? []).length < 10) {
    return "Look at description. Say what the program does, in 10 letters or more.";
  }
  if (!LICENCES.includes(licence))
    return "Look at license. Use MIT or Apache-2.0, spelled like that.";
  return null;
}

const cargoToml: TerminalFile = {
  path: "Cargo.toml",
  template:
    '[package]\nname = "____"\nversion = "____"\nedition = "2024"\n' +
    'description = "____"\nlicense = "____"',
  check,
};

const filled =
  '[package]\nname = "{0}"\nversion = "{1}"\nedition = "2024"\n' +
  'description = "{2}"\nlicense = "{3}"\n\n[dependencies]';

// Every reply is what Cargo 1.100.1 prints, without paths and times.
export const step71: TerminalStep = {
  id: "7.1",
  subject: "Cargo.toml",
  docsUrl:
    "https://doc.rust-lang.org/book/ch14-02-publishing-to-crates-io.html#adding-metadata-to-a-new-crate",
  briefing:
    "The crew are home. Now a call comes in: robots are stranded on other worlds, and they ask " +
    "for Ferro’s launch program. Before you can send it, it needs a label, so that others know " +
    "what it is. That label is a file called Cargo.toml.",
  goalText: "Label the launch program, and add a dependency.",
  successText: "The launch program has its label. Others can tell what it is, and who may use it.",
  pythonNote:
    "Cargo.toml does the work of pyproject.toml. cargo add is like pip install, but it also " +
    "writes the dependency down for you.",
  mode: "terminal",
  hint: "A new project takes cargo new and then its name. In Cargo.toml you could write signal-home, then 0.1.0, then a sentence about the program, then MIT. The last command is one you used on Ferro: cargo check",
  puzzle: {
    start: { dir: "~", ls: "ferro" },
    tasks: [
      {
        ask: "Make a project for the launch program. Call it signal-home, as you made ferro with `cargo new`",
        accept: ["cargo new signal-home"],
        prints:
          "    Creating binary (application) `signal-home` package\n" +
          "note: see more `Cargo.toml` keys and their definitions at https://doc.rust-lang.org/cargo/reference/manifest.html",
        ls: "ferro  signal-home",
        shows: {
          path: "Cargo.toml",
          text: '[package]\nname = "signal-home"\nversion = "0.1.0"\nedition = "2024"\n\n[dependencies]',
        },
      },
      {
        ask: "Go into its folder, with `cd`",
        accept: ["cd signal-home"],
        prints: "",
        dir: "~/signal-home",
        ls: "Cargo.toml  src",
      },
      {
        ask: "Fill in the four gaps in Cargo.toml, then press Save",
        accept: [],
        edit: "Cargo.toml",
        prints: "",
        then: "Cargo.toml is saved. Anyone may use a program under MIT or Apache-2.0. Many Rust projects offer both.",
        shows: { path: "Cargo.toml", text: filled },
      },
      {
        ask: "Add a dependency: rand, which makes random numbers. Type `cargo add rand`",
        accept: ["cargo add rand"],
        prints:
          "    Updating crates.io index\n" +
          "      Adding rand v0.10.5 to dependencies\n" +
          "             Features:\n" +
          "             + alloc\n             + std\n             + std_rng\n" +
          "             + sys_rng\n             + thread_rng\n             - chacha\n" +
          "             - log\n             - serde\n             - simd_support\n" +
          "             - unbiased\n" +
          "     Locking 8 packages to highest Rust 1.100.1 compatible versions",
        then: "Look at Cargo.toml: rand is now under [dependencies]. crates.io is where Rust programs share code, as PyPI is for Python.",
        ls: "Cargo.lock  Cargo.toml  src",
        shows: { path: "Cargo.toml", text: `${filled}\nrand = "0.10.5"` },
      },
      {
        ask: "Look for mistakes without building",
        accept: ["cargo check", "cargo c"],
        prints:
          "    Checking {0} v{1}\n" +
          "warning: unused dependency `rand`\n" +
          " --> Cargo.toml:9:1\n  |\n" +
          '9 | rand = "0.10.5"\n  | ^^^^^^^^^^^^^^^\n  |\n' +
          "  = note: `cargo::unused_dependencies` is set to `warn` by default\n" +
          "help: consider removing the dependency on `rand`\n" +
          "warning: `{0}` (manifest) generated 1 warning\n" +
          "    Finished `dev` profile [unoptimized + debuginfo] target(s)",
        then: "A warning is advice, and the check still passed. Nothing in the program uses rand yet, so it can come out again before the program is sent.",
        ls: "Cargo.lock  Cargo.toml  src  target",
      },
    ],
    files: [cargoToml],
    checklist: null,
  },
  remix: null,
};
