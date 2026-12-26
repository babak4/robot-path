import { share } from "./checklists";
import type { TerminalStep } from "./types";

const packaged =
  "   Packaging signal-home v0.1.0\n" +
  "    Updating crates.io index\n" +
  "    Packaged 6 files\n" +
  "   Verifying signal-home v0.1.0\n" +
  "   Compiling signal-home v0.1.0\n" +
  "    Finished `dev` profile [unoptimized + debuginfo] target(s)";
const warning =
  "warning: manifest has no documentation, homepage or repository\n  |\n" +
  "  = note: see https://doc.rust-lang.org/cargo/reference/manifest.html#package-metadata for more info\n";

// Replies are what git and Cargo 1.100.1 print, without paths, sizes and times. The reply to
// cargo install is from the Book, and download is made up.
export const step74: TerminalStep = {
  id: "7.4",
  subject: "Ways to share a program",
  docsUrl: "https://doc.rust-lang.org/book/ch14-04-installing-binaries.html",
  briefing:
    "Time to send the launch program. There are two ways. A robot that has Rust can install it " +
    "from crates.io, where Rust programs are shared. A robot without Rust needs a ready-made " +
    "download. Pack the program, try it, then help Moss, who has Rust, and Pip, who does not.",
  goalText: "Get the launch program to Moss and to Pip.",
  successText: "Moss and Pip both have the launch program. The dish turns to the sky.",
  pythonNote:
    "crates.io is like PyPI, and cargo install is like pipx install. Python has no everyday match " +
    "for the ready-made download, because its programs need Python.",
  mode: "terminal",
  hint: "All but the last task give the command to type. For the last, look at the list of downloads and find the one with Pip’s system in its name: download signal-home-linux",
  puzzle: {
    start: { dir: "~/signal-home", ls: "Cargo.lock  Cargo.toml  src  target" },
    tasks: [
      {
        ask: "cargo new also started a git project. cargo only packs files that git has saved, so first type `git add .`",
        accept: ["git add .", "git add -A", "git add --all"],
        prints: "",
      },
      {
        ask: 'Save them in git, with a message of your own. Type `git commit -qm "Ready to send"`',
        accept: ["-qm", "-q -m", "-m", "-am", "-qam", "--quiet -m", "--message"].map(
          (flags) => `git commit ${flags} "Ready to send"`,
        ),
        prints: "",
        then: "Saved. The q is for quiet. Without it, git also prints a line or two about what it saved.",
      },
      {
        ask: "Pack the program, to see what would be sent. Type `cargo package`",
        accept: ["cargo package"],
        prints: warning + packaged,
        then: "cargo put the files in one package, then unpacked it and built it, to be sure that it works. The warning suggests more labels for Cargo.toml.",
      },
      {
        ask: "Try to publish, but without sending. Type `cargo publish --dry-run`",
        accept: ["cargo publish --dry-run", "cargo publish -n"],
        prints:
          "    Updating crates.io index\n" +
          warning +
          packaged +
          "\n   Uploading signal-home v0.1.0\nwarning: aborting upload due to dry run",
        then: "A real cargo publish needs an account on crates.io, and a version that is sent can never be taken back. So always do a dry run first. Here, let us say that Ferro has now published it.",
      },
      {
        ask: "Moss has Rust. Install the program from crates.io, as Moss would. Type `cargo install signal-home`",
        accept: ["cargo install signal-home"],
        prints:
          "    Updating crates.io index\n" +
          "  Installing signal-home v0.1.0\n" +
          "   Compiling signal-home v0.1.0\n" +
          "    Finished `release` profile [optimized] target(s)\n" +
          "  Installing ~/.cargo/bin/signal-home\n" +
          "   Installed package `signal-home v0.1.0` (executable `signal-home`)",
        then: "cargo fetched the code and built it on Moss’s own computer. That is why Moss needs Rust.",
        shows: {
          path: "Downloads",
          text: "signal-home-linux\nsignal-home-macos\nsignal-home-windows.exe",
        },
      },
      {
        ask: "Pip runs Linux and has no Rust. Type `download` and then the file for Pip",
        accept: ["download signal-home-linux"],
        wrong: {
          starts: "download",
          say: "Pip could not run that one. Pip runs Linux, so look for Linux in the list of downloads.",
        },
        prints: "",
        then: "Pip has the program, and it runs without Rust. Dot takes the Windows file in the same way. We made up the download command. On a real computer you would click a link, often on the project’s page on GitHub.",
      },
    ],
    files: [],
    checklist: share,
  },
  remix: null,
};
