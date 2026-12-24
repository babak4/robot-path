import { setUp } from "./checklists";
import type { TerminalStep } from "./types";

// Every reply is what rustup and Cargo 1.100.1 print, without paths and times.
export const step0: TerminalStep = {
  id: "0",
  subject: "Compiling and running",
  docsUrl:
    "https://doc.rust-lang.org/book/ch01-03-hello-cargo.html#building-and-running-a-cargo-project",
  briefing:
    "Ferro, a small repair robot, lies beside a crashed ship. Its lights are off. It needs a " +
    "program to wake up, and you are going to build its first one. This is a practice terminal: " +
    "nothing is installed on your computer. Type each command and press Enter.",
  goalText: "Build Ferro’s first program, and run it.",
  successText: "Ferro’s lights come on. Its first program is running.",
  pythonNote:
    "Python reads your program each time it runs, so Python must be on that computer. Rust is " +
    "compiled first, into a file that runs without Rust.",
  mode: "terminal",
  hint: "Each task gives the command to type. Copy it exactly, spaces and dashes too, then press Enter. If you are lost, type help to see every command in this step.",
  puzzle: {
    start: { dir: "~", ls: "" },
    tasks: [
      {
        ask: "Is the installer there? Type `rustup --version`",
        accept: ["rustup --version", "rustup -V"],
        prints:
          "rustup 1.28.2 (e4f3ad6f8 2025-04-28)\n" +
          "info: This is the version for the rustup toolchain manager, not the rustc compiler.\n" +
          "info: The currently active `rustc` version is `rustc 1.100.1 (20ddd0171 2026-11-25)`",
        then: "rustup installs Rust and keeps it up to date.",
      },
      {
        ask: "Is the compiler there? Type `rustc --version`",
        accept: ["rustc --version", "rustc -V"],
        prints: "rustc 1.100.1 (20ddd0171 2026-11-25)",
        then: "rustc is the compiler. You will seldom call it yourself, because cargo does it for you.",
      },
      {
        ask: "Make a project. Type `cargo new ferro`",
        accept: ["cargo new ferro"],
        prints:
          "    Creating binary (application) `ferro` package\n" +
          "note: see more `Cargo.toml` keys and their definitions at https://doc.rust-lang.org/cargo/reference/manifest.html",
        then:
          "cargo looks after projects. It made a folder called ferro:\n" +
          "ferro\n  Cargo.toml     about the project\n  src\n    main.rs      the program",
        ls: "ferro",
        shows: { path: "src/main.rs", text: 'fn main() {\n    println!("Hello, world!");\n}' },
      },
      {
        ask: "Go into the project’s folder. Type `cd ferro`",
        accept: ["cd ferro"],
        prints: "",
        then: "A Rust program starts at main. On a real computer you would change it in an editor. With rust-analyzer, the editor shows mistakes as you type.",
        dir: "~/ferro",
        ls: "Cargo.toml  src",
      },
      {
        ask: "Look for mistakes without building. Type `cargo check`",
        accept: ["cargo check", "cargo c"],
        prints:
          "    Checking ferro v0.1.0\n" +
          "    Finished `dev` profile [unoptimized + debuginfo] target(s)",
        then: "No mistakes. This is the quickest way to ask the compiler what it thinks, so use it often.",
        ls: "Cargo.lock  Cargo.toml  src  target",
      },
      {
        ask: "Now build the program. Type `cargo build`",
        accept: ["cargo build", "cargo b"],
        prints:
          "   Compiling ferro v0.1.0\n" +
          "    Finished `dev` profile [unoptimized + debuginfo] target(s)",
        then: "The compiler checked the code, turned it into machine code, and linked it into one file: target/debug/ferro",
      },
      {
        ask: "Run that file. Type `./target/debug/ferro`",
        accept: ["./target/debug/ferro"],
        prints: "Hello, world!",
        then: "The computer ran the file directly. It would run on a computer of the same kind that has no Rust. A Python program would need Python there.",
      },
      {
        ask: "Build and run in one go. Type `cargo run`",
        accept: ["cargo run", "cargo r"],
        prints:
          "    Finished `dev` profile [unoptimized + debuginfo] target(s)\n" +
          "     Running `target/debug/ferro`\n" +
          "Hello, world!",
        then: "Nothing had changed, so cargo did not build it again. This is the command you will use most.",
      },
    ],
    files: [],
    checklist: setUp,
  },
  remix: null,
};
