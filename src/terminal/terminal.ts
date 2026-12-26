// The practice terminal: a pretend one, because a web page cannot install software. It is
// pure, so the screen only draws the state that these functions give.
import type { Shown, TerminalPuzzle, TerminalState, TerminalTask } from "./types";

const LONGEST = 200; // letters kept of a line that was typed
const UNKNOWN =
  "This practice terminal does not know that command. Type help to see what it knows.";
const ALWAYS = ["help", "clear", "ls"];

// Real commands that a player may well try, though no step asks for them here.
const REAL = [
  ..."-V add b bench build c check clean clippy doc fix fmt info init install login new package publish r remove run search t test tree uninstall update"
    .split(" ")
    .map((name) => `cargo ${name}`),
  ...["cargo --version", "cargo help", "rustc --version", "rustc --explain"],
  ...["default", "doc", "show", "target", "toolchain", "update", "--version"].map(
    (name) => `rustup ${name}`,
  ),
  ...["add", "commit", "init", "log", "push", "status"].map((name) => `git ${name}`),
  "cd",
];

export const startTerminal = (): TerminalState => ({ done: 0, lines: [], history: [], values: [] });

export const isDone = (state: TerminalState, puzzle: TerminalPuzzle) =>
  state.done >= puzzle.tasks.length;

export const fill = (text: string, values: string[]) =>
  text.replace(/\{(\d)\}/g, (whole, index: string) => values[Number(index)] ?? whole);

// Where the terminal is, once the tasks done so far have had their effect.
export function placeOf(
  state: TerminalState,
  puzzle: TerminalPuzzle,
): { dir: string; ls: string; shows: Shown | null } {
  let { dir, ls, shows } = puzzle.start;
  for (const task of puzzle.tasks.slice(0, state.done)) {
    dir = task.dir ?? dir;
    ls = task.ls ?? ls;
    shows = task.shows ?? shows;
  }
  return { dir, ls, shows: shows ? { ...shows, text: fill(shows.text, state.values) } : null };
}

// Spaces do not matter, nor a copied prompt, nor which words are inside quotes. A path may
// be written as Windows does, with .exe, or with ./ before it or / after it.
const tidy = (typed: string) => typed.trim().replace(/\s+/g, " ").replace(/^\$ /, "");
const plain = (command: string) =>
  command
    .replace(/[“”]/g, '"')
    .replace(/"[^"]+"|'[^']+'/g, '"…"')
    .replaceAll("\\", "/")
    .split(" ")
    .map((word) =>
      word
        .replace(/^\.\/(?=.)/, "")
        .replace(/(?<=.)\/$/, "")
        .replace(/\.exe$/, ""),
    )
    .join(" ");
const matches = (task: TerminalTask, command: string) =>
  task.accept.some((accepted) => plain(accepted) === plain(command));

// How many letters to change, add, drop or swap with the next to turn one into the other.
function distance(a: string, b: string): number {
  let older: number[] = [];
  let above = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = (above[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      let best = Math.min(change, (above[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, (older[j - 2] ?? 0) + 1);
      }
      row.push(best);
    }
    older = above;
    above = row;
  }
  return above[b.length] ?? 0;
}

function nearest(command: string, known: string[]): string | null {
  const allowed = command.length < 4 ? 0 : command.length < 6 ? 1 : 2;
  let best: { word: string; off: number } | null = null;
  for (const word of known) {
    if (Math.abs(word.length - command.length) > allowed) continue;
    const off = distance(command, word);
    if (off <= allowed && off < (best?.off ?? Infinity)) best = { word, off };
  }
  return best?.word ?? null;
}

const isReal = (command: string) =>
  REAL.some((real) => command === real || command.startsWith(`${real} `));

function finish(state: TerminalState, task: TerminalTask): TerminalState {
  const lines = [...state.lines];
  if (task.prints) lines.push({ kind: "printed", text: fill(task.prints, state.values) });
  if (task.then) lines.push({ kind: "note", text: fill(task.then, state.values) });
  return { ...state, done: state.done + 1, lines };
}

// One line typed by the player. Gives the same state back for an empty line.
export function enter(state: TerminalState, typed: string, puzzle: TerminalPuzzle): TerminalState {
  const command = tidy(typed);
  if (command === "") return state;
  const shown = command.length > LONGEST ? `${command.slice(0, LONGEST)}…` : command;
  const history = state.history.at(-1) === shown ? state.history : [...state.history, shown];
  if (command === "clear") return { ...state, history, lines: [] };

  const now: TerminalState = {
    ...state,
    history,
    lines: [...state.lines, { kind: "typed", text: shown }],
  };
  const reply = (kind: "printed" | "note", text: string): TerminalState => ({
    ...now,
    lines: [...now.lines, { kind, text }],
  });
  const commands = puzzle.tasks.flatMap(({ accept }) => accept.slice(0, 1));

  if (command === "help") {
    return reply(
      "printed",
      [
        "help   show this list",
        "clear  empty the screen",
        "ls     list the files here",
        ...new Set(commands),
      ].join("\n"),
    );
  }
  if (command === "ls") {
    const { ls } = placeOf(state, puzzle);
    return ls ? reply("printed", ls) : reply("note", "This folder is empty.");
  }

  const task = puzzle.tasks[state.done];
  if (task && matches(task, command)) return finish(now, task);
  if (task?.wrong && `${command} `.startsWith(`${task.wrong.starts} `)) {
    return reply("note", task.wrong.say);
  }
  const early = puzzle.tasks.slice(state.done).some((later) => matches(later, command));
  const again = puzzle.tasks.slice(0, state.done).some((earlier) => matches(earlier, command));
  const known = [...ALWAYS, ...puzzle.tasks.flatMap(({ accept }) => accept)];
  const meant = early || again || REAL.includes(command) ? null : nearest(command, known);
  if (meant) return reply("note", `Did you mean ${meant}?`);
  if (!early && !again && !isReal(command)) return reply("note", UNKNOWN);
  if (!task) return reply("note", "Every task here is done. You can go on.");
  if (early) return reply("note", `Not yet. First: ${task.ask}`);
  if (again) return reply("note", `You have already done that. Next: ${task.ask}`);
  return reply(
    "note",
    `${shown} is a real command, but this step does not use it. Next: ${task.ask}`,
  );
}

// The player saves the file that the task asks for. problem says what to change, if anything.
export function saveFile(
  state: TerminalState,
  values: string[],
  puzzle: TerminalPuzzle,
): { state: TerminalState; problem: string | null } {
  const task = puzzle.tasks[state.done];
  const file = puzzle.files.find(({ path }) => path === task?.edit);
  if (!task || !file) return { state, problem: null };
  const problem = file.check(values);
  return problem ? { state, problem } : { state: finish({ ...state, values }, task), problem };
}

// Up is -1 and Down is 1. One place past the newest line is the empty line being typed.
export function recall(history: string[], at: number, by: -1 | 1): { at: number; text: string } {
  const next = Math.max(0, Math.min(history.length, at + by));
  return { at: next, text: history[next] ?? "" };
}
