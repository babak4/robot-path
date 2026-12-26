import type { TerminalTask } from "../terminal";
import type { TerminalStep } from "./types";

// The replies are what rustup and Cargo print when the build works, without paths and times.
function buildFor(robot: string, target: string, ask: string, then: string): TerminalTask[] {
  return [
    {
      ask,
      accept: [`rustup target add ${target}`],
      prints: "info: downloading component rust-std",
      then: `Rust can now make programs for ${robot}.`,
    },
    {
      ask: `Make a release build for ${robot}. Add \`--target\` and the same target to the release command`,
      accept: ["build", "b"].flatMap((build) =>
        ["--release", "-r"].flatMap((release) =>
          [`--target ${target}`, `--target=${target}`].flatMap((to) => [
            `cargo ${build} ${release} ${to}`,
            `cargo ${build} ${to} ${release}`,
          ]),
        ),
      ),
      prints:
        "   Compiling signal-home v0.1.0\n    Finished `release` profile [optimized] target(s)",
      then,
    },
  ];
}

export const step73: TerminalStep = {
  id: "7.3",
  subject: "Builds for each system",
  docsUrl: "https://rust-lang.github.io/rustup/cross-compilation.html",
  briefing:
    "Three robots are waiting. Dot runs Windows, Moss runs macOS and Pip runs Linux. A compiled " +
    "program only runs on the kind of system it was built for, so each needs a build of its own. " +
    "Rust calls each kind of system a target. The list beside the terminal shows the three you need.",
  goalText: "Make a build that each robot can run.",
  successText: "Dot, Moss and Pip each have a build that they can run.",
  pythonNote:
    "The same Python file runs on any system that has Python. A Rust program needs no Rust there, " +
    "but it needs one build for each kind of system.",
  mode: "terminal",
  hint: "Look for the name of the system inside each target. Dot needs x86_64-pc-windows-msvc. The build command is then cargo build --release --target x86_64-pc-windows-msvc. Do the same for the other two.",
  puzzle: {
    start: {
      dir: "~/signal-home",
      ls: "Cargo.lock  Cargo.toml  src  target",
      shows: {
        path: "Targets",
        text: "aarch64-apple-darwin\nx86_64-pc-windows-msvc\nx86_64-unknown-linux-gnu",
      },
    },
    tasks: [
      ...buildFor(
        "Dot",
        "x86_64-pc-windows-msvc",
        "Dot runs Windows. Type `rustup target add` and then Dot’s target",
        "Now for the truth about real computers. Building for another system also needs that system’s linker. Without it, this command stops with an error.",
      ),
      ...buildFor(
        "Moss",
        "aarch64-apple-darwin",
        "Moss runs macOS. Darwin is the name of the system inside it. Add Moss’s target",
        "The first part of a target is the processor. aarch64 is the kind in newer Macs, and x86_64 is the kind in most PCs.",
      ),
      ...buildFor(
        "Pip",
        "x86_64-unknown-linux-gnu",
        "Pip runs Linux. Add Pip’s target",
        "Because of the linkers, most projects build on each system in turn. Many use GitHub Actions, which lends them a computer of each kind.",
      ),
    ],
    files: [],
    checklist: null,
  },
  remix: null,
};
