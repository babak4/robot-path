// Offsets are UTF-16 code units, as JavaScript strings count them. end is exclusive.
export type Span = { start: number; end: number; line: number }; // line is 1-based, of start

export type Diagnostic = {
  code: string | null; // rustc's error code or lint name; null for a syntax error
  message: string; // rustc's own words
  plain: string; // our words, for the player
  span: Span;
  related: { span: Span; label: string }[];
};

export type RustType =
  | { kind: "u32" }
  | { kind: "i32" }
  | { kind: "bool" }
  | { kind: "unit" }
  | { kind: "named"; name: string } // a command type, such as Crate
  | { kind: "ref"; mutable: boolean; to: RustType };

export type Item = { type: string; id: number }; // id is unique within a run
export type TraceArg = number | boolean | Item; // a reference gives the Item it points to

// One thing a run did. A tick is one executed instruction, counted from 1. A statement
// that calls the player's own function can command the robot after the function's
// ticks, so the ticks of the events do not always rise.
export type TraceEvent = {
  tick: number;
  command: string | null; // null: a line that ran without a command
  args: TraceArg[];
  result: TraceArg | null; // what the command gave back; null for ()
  span: Span; // the call, or the statement or condition
};

// Called for every event as it happens. Its answer is what the command gives back, and
// null leaves the default for the command's type: 0, false or a new item.
// Task 5.1: TraceArg becomes Value when the language of levels 1 to 3 arrives.
export type Host = (event: Omit<TraceEvent, "result">) => TraceArg | null;
export type RunOptions = { host?: Host };

export type RunResult =
  | { kind: "error"; diagnostics: Diagnostic[] }
  | { kind: "unsupported"; span: Span; what: string; advice?: string }
  | { kind: "trace"; events: TraceEvent[]; stopped: "finished" | "tickLimit" | "panic" };

// givenTo finishes "you gave crate_a to ...", such as "the drone".
export type CommandSignature = {
  name: string;
  params: { name: string; type: RustType; givenTo?: string }[];
  result: RustType; // unit or named in M2
};

export const TICK_LIMIT = 1000;
