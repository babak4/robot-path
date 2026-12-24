// What to do on a real computer, beside what the practice terminal pretends to do. Text
// between backquotes is a command to copy. docs/decisions/M7.md has the pages these are from.
import type { Checklist } from "../terminal";

const unixInstall =
  "Install Rust. Open a terminal and run `curl --proto '=https' --tlsv1.2 https://sh.rustup.rs -sSf | sh`, then open a new terminal.";
const editor =
  "Get an editor. In Visual Studio Code, install the extension called rust-analyzer. It shows mistakes as you type.";
const check =
  "Check it. Run `rustc --version` and `cargo --version`. Each prints a version number.";
const make = "Make a project. Run `cargo new ferro`, then `cd ferro`.";
const run = "Run it. `cargo run` builds the program and prints Hello, world!";

export const setUp: Checklist = {
  macOS: [
    "Install Apple’s command line tools, which hold the linker. Run `xcode-select --install`.",
    unixInstall,
    editor,
    check,
    make,
    run,
  ],
  Windows: [
    "Install Rust. Go to rust-lang.org/tools/install, then download and run the installer.",
    "When it offers to install Visual Studio, say yes. That is the linker, and it is a big download. Then open a new terminal.",
    editor,
    check,
    make,
    run,
  ],
  Linux: [
    "Install a linker. On Ubuntu, run `sudo apt install build-essential curl git`.",
    unixInstall,
    editor,
    check,
    make,
    run,
  ],
};

const build = "Build the fast version. In the project’s folder, run `cargo build --release`.";
const others =
  "For other systems, build on each one. Many projects let GitHub Actions do it for them.";
const crates = [
  "To share with people who have Rust, use crates.io. In Cargo.toml, under `[package]`, add a `description` and a `license`. The name must be one that nobody on crates.io has taken.",
  'Save your files in git: `git add .`, then `git commit -m "First version"`. If git asks who you are, it prints the two commands to tell it.',
  "Make an account on crates.io and confirm your email address there. Make a token on its settings page, then run `cargo login` and paste the token. Keep the token secret.",
  "Try it with `cargo publish --dry-run`. When you are sure, run `cargo publish`. A version that you publish cannot be deleted.",
];
const unixShare = (system: string) => [
  build,
  "Try it with no help from Cargo. Run `./target/release/ferro`.",
  `Give that one file to someone on ${system} with the same kind of processor. They do not need Rust. They may need to run \`chmod +x ferro\` first.`,
];

export const share: Checklist = {
  macOS: [
    ...unixShare("a Mac"),
    "A Mac may refuse a program that came from the internet. They can allow it in System Settings, under Privacy and Security.",
    others,
    ...crates,
  ],
  Windows: [
    build,
    "Try it with no help from Cargo. Run `.\\target\\release\\ferro.exe`.",
    "Give that one file to someone on Windows with the same kind of processor. They do not need Rust. Windows may warn them that it does not know who made it. If it asks for VCRUNTIME140.dll, they need the Visual C++ Redistributable from Microsoft.",
    others,
    ...crates,
  ],
  Linux: [
    ...unixShare("Linux"),
    "A Linux much older than yours may refuse it. If so, build it on the older one.",
    others,
    ...crates,
  ],
};
