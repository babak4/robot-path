import { describe, expect, it } from "vitest";
import { enter, isDone, placeOf, recall, saveFile, startTerminal, type TerminalPuzzle } from ".";

const puzzle: TerminalPuzzle = {
  start: { dir: "~", ls: "" },
  tasks: [
    {
      ask: "Make a project.",
      accept: ["cargo new ferro"],
      prints: "Created",
      then: "Made.",
      ls: "ferro",
    },
    { ask: "Go in.", accept: ["cd ferro"], prints: "", dir: "~/ferro", ls: "Cargo.toml  src" },
    { ask: "Fill in the file.", accept: [], edit: "Cargo.toml", prints: "Saved." },
    { ask: "Build it.", accept: ["cargo build", "cargo b"], prints: "Compiling {0}" },
    { ask: "Commit it.", accept: ['git commit -qm "Ready"'], prints: "" },
  ],
  files: [
    {
      path: "Cargo.toml",
      template: 'name = "____"',
      check: ([name]) => (name ? null : "Give a name."),
    },
  ],
  checklist: null,
};
const type = (...typed: string[]) =>
  typed.reduce((state, line) => enter(state, line, puzzle), startTerminal());
const last = (...typed: string[]) => type(...typed).lines.at(-1);
const filled = () => saveFile(type("cargo new ferro", "cd ferro"), ["wren"], puzzle).state;

describe("the practice terminal", () => {
  it("does a task: shows what was typed, what it prints and what to know", () => {
    expect(type("cargo new ferro")).toMatchObject({
      done: 1,
      lines: [
        { kind: "typed", text: "cargo new ferro" },
        { kind: "printed", text: "Created" },
        { kind: "note", text: "Made." },
      ],
    });
  });

  it.each(["  cargo new ferro ", "cargo   new  ferro", "\tcargo new ferro\n", "$ cargo new ferro"])(
    "takes %j as pasted",
    (typed) => expect(type(typed).done).toBe(1),
  );

  it("does nothing for an empty line", () => {
    expect(type("", "   ")).toEqual(startTerminal());
  });

  it("knows help, clear and ls at any time, even when all is done", () => {
    const help = last("help")?.text ?? "";
    for (const word of ["help", "clear", "ls", "cargo new ferro"]) expect(help).toContain(word);
    expect(type("cargo new ferro", "clear")).toMatchObject({ done: 1, lines: [] });
    expect(last("cargo new ferro", "ls")?.text).toBe("ferro");
    expect(last("cargo new ferro", "cd ferro", "ls")?.text).toBe("Cargo.toml  src");
    const done = enter(enter(filled(), "cargo b", puzzle), "git commit -qm 'Any words'", puzzle);
    expect(isDone(done, puzzle)).toBe(true);
    expect(enter(done, "ls", puzzle).lines.at(-1)?.text).toBe("Cargo.toml  src");
    expect(enter(done, "cargo build", puzzle).lines.at(-1)?.text).toContain(
      "Every task here is done",
    );
  });

  it("says so when ls has nothing to list", () => {
    expect(last("ls")).toEqual({ kind: "note", text: "This folder is empty." });
  });

  it("says what to do first for a real command at the wrong moment", () => {
    expect(last("cargo build")).toEqual({ kind: "note", text: "Not yet. First: Make a project." });
    expect(last("cargo new ferro", "cargo new ferro")?.text).toBe(
      "You have already done that. Next: Go in.",
    );
    expect(last("cargo test")?.text).toBe(
      "cargo test is a real command, but this step does not use it. Next: Make a project.",
    );
    expect(last("cargo test --lib")?.text).toContain("is a real command");
  });

  it.each([
    ["cargo biuld", "cargo build"],
    ["Cargo build", "cargo build"],
    ["cargo buid", "cargo build"],
    ["cargonew ferro", "cargo new ferro"],
    ["hlep", "help"],
  ])("asks about %s", (typed, meant) => {
    expect(last(typed)).toEqual({ kind: "note", text: `Did you mean ${meant}?` });
  });

  it.each(["make me a sandwich", "xs", "constructor", "cargo"])("does not know %s", (typed) => {
    expect(last(typed)?.text).toBe(
      "This practice terminal does not know that command. Type help to see what it knows.",
    );
  });

  it("cuts a very long line short, and stays quick", () => {
    const state = type("x".repeat(200_000));
    expect(state.lines[0]?.text.length).toBeLessThan(250);
    expect(state.history[0]?.length).toBeLessThan(250);
    expect(state.lines.at(-1)?.text).toContain("does not know that command");
  });

  it("waits for the file, then uses its values", () => {
    const before = type("cargo new ferro", "cd ferro");
    expect(enter(before, "cargo build", puzzle).lines.at(-1)?.text).toBe(
      "Not yet. First: Fill in the file.",
    );
    expect(saveFile(before, [""], puzzle)).toEqual({ state: before, problem: "Give a name." });
    const saved = saveFile(before, ["wren"], puzzle);
    expect(saved).toMatchObject({ problem: null, state: { done: 3, values: ["wren"] } });
    expect(enter(saved.state, "cargo build", puzzle).lines.at(-1)?.text).toBe("Compiling wren");
  });

  it("saves no file when the task is a command", () => {
    const state = startTerminal();
    expect(saveFile(state, ["wren"], puzzle)).toEqual({ state, problem: null });
  });

  it("knows where it is", () => {
    expect(placeOf(startTerminal(), puzzle).dir).toBe("~");
    expect(placeOf(filled(), puzzle)).toMatchObject({ dir: "~/ferro", ls: "Cargo.toml  src" });
  });

  it.each(["cd ferro/", "cd ./ferro", "cd .\\ferro\\", "cd ferro\\"])(
    "takes %s as the same folder",
    (typed) => {
      expect(type("cargo new ferro", typed).done).toBe(2);
    },
  );

  it("knows cd elsewhere, and cargo -V, as real commands", () => {
    for (const real of ["cd ..", "cargo -V"])
      expect(last(real)?.text).toContain("is a real command");
  });

  it("answers a wrong choice in the task's own words", () => {
    const choice: TerminalPuzzle = {
      start: { dir: "~", ls: "" },
      tasks: [
        {
          ask: "Get Pip's file.",
          accept: ["download pip-linux"],
          prints: "",
          wrong: { starts: "download", say: "Pip runs Linux." },
        },
      ],
      files: [],
      checklist: null,
    };
    for (const typed of ["download pip-windows.exe", "download", "download pip"]) {
      const state = enter(startTerminal(), typed, choice);
      expect(state).toMatchObject({ done: 0 });
      expect(state.lines.at(-1)).toEqual({ kind: "note", text: "Pip runs Linux." });
    }
  });

  it("goes back and forth through the history", () => {
    const { history } = type("one", "two", "two");
    expect(history).toEqual(["one", "two"]); // the same line twice is kept once
    expect(recall(history, 2, -1)).toEqual({ at: 1, text: "two" });
    expect(recall(history, 1, -1)).toEqual({ at: 0, text: "one" });
    expect(recall(history, 0, -1)).toEqual({ at: 0, text: "one" });
    expect(recall(history, 0, 1)).toEqual({ at: 1, text: "two" });
    expect(recall(history, 1, 1)).toEqual({ at: 2, text: "" });
    expect(recall([], 0, -1)).toEqual({ at: 0, text: "" });
  });
});
