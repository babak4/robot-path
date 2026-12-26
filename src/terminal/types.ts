// A terminal step as data: what the player is asked to type, and what the real tool prints.
export type Shown = { path: string; text: string }; // a file of the project, shown beside the terminal

export type TerminalTask = {
  ask: string;
  accept: string[]; // the first is the one that help lists. Empty when the task is a file
  prints: string; // what the real tool prints, without paths and times. {0} is the first value of the file
  then?: string; // what to know, after it works
  wrong?: { starts: string; say: string }; // the reply to a wrong choice that starts like this
  edit?: string; // the path of the file to fill in, in place of a command
  dir?: string; // the folder the terminal is in from now on
  ls?: string; // what ls prints from now on
  shows?: Shown;
};

// ____ marks each gap. check says what is wrong with the values, or gives null.
export type TerminalFile = {
  path: string;
  template: string;
  check: (values: string[]) => string | null;
};

export type System = "macOS" | "Windows" | "Linux";
export type Checklist = Record<System, string[]>; // text between backquotes is a command

export type TerminalPuzzle = {
  start: { dir: string; ls: string; shows?: Shown };
  tasks: TerminalTask[];
  files: TerminalFile[];
  checklist: Checklist | null; // the same work on a real computer
};

export type TerminalLine = { kind: "typed" | "printed" | "note"; text: string };
export type TerminalState = {
  done: number; // tasks finished
  lines: TerminalLine[];
  history: string[]; // oldest first
  values: string[]; // what the player put in the file
};
