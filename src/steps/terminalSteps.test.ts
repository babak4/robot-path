import { describe, expect, it } from "vitest";
import { enter, isDone, saveFile, startTerminal } from "../terminal";
import { share } from "./checklists";
import { steps } from "./index";
import type { TerminalStep } from "./types";

const terminalSteps = steps.filter((step): step is TerminalStep => step.mode === "terminal");
const FILE = ["signal-home", "0.1.0", "A launch program for robots", "MIT"];

describe("the terminal steps", () => {
  it("are 0 and 7.1 to 7.4", () => {
    expect(terminalSteps.map((step) => step.id)).toEqual(["0", "7.1", "7.2", "7.3", "7.4"]);
  });
});

describe.each(terminalSteps)("terminal step $id", ({ puzzle, briefing, hint }) => {
  it("is solved by each spelling of each command", () => {
    const most = Math.max(...puzzle.tasks.map((task) => task.accept.length));
    for (let choice = 0; choice < most; choice++) {
      let state = startTerminal();
      for (const task of puzzle.tasks) {
        const before = state.done;
        state = task.edit
          ? saveFile(state, FILE, puzzle).state
          : enter(state, task.accept[choice] ?? task.accept[0] ?? "", puzzle);
        expect(state.done, task.ask).toBe(before + 1);
      }
      expect(isDone(state, puzzle)).toBe(true);
      expect(JSON.stringify(state.lines)).not.toMatch(/\{\d\}/);
    }
  });

  it("has a free hint, a short briefing, and a file for each file task", () => {
    expect(hint).not.toBe("");
    expect(briefing.split(/\s+/).length).toBeLessThanOrEqual(80);
    for (const { edit, accept } of puzzle.tasks) {
      expect(accept.length > 0).toBe(edit === undefined);
      if (edit) expect(puzzle.files.map((file) => file.path)).toContain(edit);
    }
  });

  it("names no computer's own folders", () => {
    expect(JSON.stringify(puzzle)).not.toMatch(/\/Users\/|\/home\/|\/private\//);
  });
});

// The task that a command finishes, wherever it is in the step.
const accepted = (id: string, typed: string) => {
  const puzzle = terminalSteps.find((step) => step.id === id)?.puzzle;
  if (!puzzle) throw new Error(`No step ${id}`);
  return puzzle.tasks.some((_, done) => {
    const state = { ...startTerminal(), done };
    return enter(state, typed, puzzle).done === done + 1;
  });
};

describe("spellings that work for real", () => {
  it.each([
    ["0", ".\\target\\debug\\ferro.exe"],
    ["0", "target\\debug\\ferro.exe"],
    ["0", "./target/debug/ferro.exe"],
    ["0", "cd .\\ferro\\"],
    ["7.2", "target\\release\\signal-home.exe"],
    ["7.3", "cargo b --release --target x86_64-pc-windows-msvc"],
    ["7.3", "cargo build -r --target=aarch64-apple-darwin"],
    ["7.4", 'git commit -m "Ready to send"'],
    ["7.4", "git commit -m 'go'"],
    ["7.4", 'git commit -am "go"'],
    ["7.4", 'git commit --quiet -m "go"'],
  ])("%s takes %s", (id, typed) => expect(accepted(id, typed)).toBe(true));

  it.each([
    ["7.4", 'git commit -m ""'],
    ["7.4", "download signal-home-windows.exe"],
    ["7.3", "cargo build --release --target linux"],
  ])("%s does not take %s", (id, typed) => expect(accepted(id, typed)).toBe(false));
});

describe("the share checklist", () => {
  it("names what cargo publish needs, before it", () => {
    for (const items of Object.values(share)) {
      const text = items.join(" ");
      for (const needed of ["description", "license", "git add .", "git commit", "cargo login"]) {
        expect(text, needed).toContain(needed);
        expect(text.indexOf(needed), needed).toBeLessThan(text.indexOf("cargo publish"));
      }
    }
  });
});

describe("Cargo.toml in 7.1", () => {
  const check = terminalSteps.find((step) => step.id === "7.1")?.puzzle.files[0]?.check;
  const saying = (index: number, value: string) =>
    check?.(FILE.map((old, at) => (at === index ? value : old)));

  it("takes what crates.io takes", () => {
    expect(check?.(FILE)).toBeNull();
    for (const name of ["a", "Ferro_2", "x".repeat(64)]) expect(saying(0, name)).toBeNull();
    for (const version of ["1.0.0", "0.10.25"]) expect(saying(1, version)).toBeNull();
    for (const licence of ["Apache-2.0", "MIT OR Apache-2.0", "Apache-2.0 OR MIT"])
      expect(saying(3, licence)).toBeNull();
  });

  it("says which line to look at", () => {
    for (const name of [
      "",
      "2fast",
      "signal home",
      "café",
      "x".repeat(65),
      "std",
      "fn",
      "nul",
      "COM1",
    ])
      expect(saying(0, name), name).toMatch(/name/);
    for (const version of ["", "1.0", "v1.0.0", "1.0.0.0", "01.0.0"])
      expect(saying(1, version), version).toMatch(/version/);
    for (const text of ["", "short", "1234567890123", 'say "hello" to all', "back\\slash here"])
      expect(saying(2, text), text).toMatch(/description/);
    for (const licence of ["", "mit", "Free"]) expect(saying(3, licence)).toMatch(/license/);
  });
});
