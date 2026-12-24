import type { TerminalStep } from "./types";

// Every reply is what Cargo 1.100.1 prints, without paths and times.
export const step72: TerminalStep = {
  id: "7.2",
  subject: "Debug and release builds",
  docsUrl: "https://doc.rust-lang.org/book/ch14-01-release-profiles.html",
  briefing:
    "The broadcast dish can only send a program that runs fast. Cargo can build the same code in " +
    "two ways. A debug build is quick to make, but the program runs slowly. A release build takes " +
    "longer to make, and the program runs fast. Ferro’s copy of the project is called signal-home, " +
    "and rand, which nothing used, has been taken out.",
  goalText: "Build the launch program fast enough to broadcast.",
  successText: "The release build is fast enough. The dish is ready to send it.",
  pythonNote:
    "Python has one way to run a program. In Rust you use debug builds while you write, and a " +
    "release build when you share.",
  mode: "terminal",
  hint: "A debug build is cargo build, and its file is ./target/debug/signal-home. For the fast one, type cargo build --release, then run ./target/release/signal-home",
  puzzle: {
    start: { dir: "~/signal-home", ls: "Cargo.lock  Cargo.toml  src" },
    tasks: [
      {
        ask: "First make a debug build, as you did for Ferro",
        accept: ["cargo build", "cargo b"],
        prints:
          "   Compiling signal-home v0.1.0\n" +
          "    Finished `dev` profile [unoptimized + debuginfo] target(s)",
        then: "Look at the last line. Unoptimized means that the compiler did not spend time on making the program fast.",
        ls: "Cargo.lock  Cargo.toml  src  target",
      },
      {
        ask: "Run the file it made. It is called signal-home, in target/debug",
        accept: ["./target/debug/signal-home"],
        prints: "Hello, world!",
        then: "It works, but the dish turns it down: a debug build is too slow to broadcast.",
      },
      {
        ask: "Now build the fast version. Add `--release` to the build command",
        accept: ["cargo build --release", "cargo build -r", "cargo b --release", "cargo b -r"],
        prints:
          "   Compiling signal-home v0.1.0\n" +
          "    Finished `release` profile [optimized] target(s)",
        then: "Optimized. The new file has its own folder, target/release, so the debug build is still there.",
      },
      {
        ask: "Run the fast version",
        accept: ["./target/release/signal-home"],
        prints: "Hello, world!",
        then: "It does the same thing. In a program this small you could not feel the difference. In one that works hard, a release build is often many times faster.",
      },
    ],
    files: [],
    checklist: null,
  },
  remix: null,
};
