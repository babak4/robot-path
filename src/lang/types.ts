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
  | { kind: "u8" }
  | { kind: "u32" }
  | { kind: "usize" }
  | { kind: "i32" }
  | { kind: "bool" }
  | { kind: "unit" }
  | { kind: "str" } // only behind a &, as in &str
  | { kind: "String" }
  | { kind: "tuple"; items: RustType[] } // of 2 or 3
  | { kind: "array"; of: RustType; length: number } // [T; N]
  | { kind: "slice"; of: RustType } // only behind a &, as in &[u32]
  | { kind: "vec"; of: RustType } // Vec<T>
  | { kind: "option"; of: RustType } // Option<T>
  | { kind: "result"; ok: RustType } // Result<T, ParseIntError>, from .parse()
  | { kind: "named"; name: string } // a command type, such as Crate
  | { kind: "ref"; mutable: boolean; to: RustType };

export type Item = { type: string; id: number }; // id is unique within a run

// A value as a command is given it or gives it back. A reference gives the value it
// points to.
export type Value =
  | number
  | boolean
  | string
  | Item
  | { list: Value[] } // a tuple, array, slice or Vec
  | { option: Value | null };

// The old name of Value, kept so that older code still reads.
export type TraceArg = Value;

// One thing a run did. A tick is one executed instruction, counted from 1. A statement
// that calls the player's own function can command the robot after the function's
// ticks, so the ticks of the events do not always rise.
export type TraceEvent = {
  tick: number;
  command: string | null; // null: a line that ran without a command
  args: Value[];
  result: Value | null; // what the command gave back; null for ()
  span: Span; // the call, or the statement or condition
  // Who holds what as this happens. A borrow is known to have ended only once the program
  // has, so the list is empty until then, and is filled in place.
  holdings: Holding[];
  atEnd?: true; // a drop that a block or function did at its }
};

// Who owns an item, and who has borrowed it. owner is a variable, such as "crate_a" or
// "part in service" for one inside a function, or whoever was given the item, such as
// "the drone". given is true for the second kind.
// moved is true once a second variable has owned it, even one of the same name.
export type Holding = {
  item: Item;
  owner: string;
  given: boolean;
  moved?: boolean;
  borrowedBy: { name: string; mutable: boolean }[];
};

// Called for every event as it happens. Its answer is what the command gives back, and
// null leaves the default for the command's type: 0, false, "", a new item, or a list of
// defaults of the right length.
export type Host = (event: Omit<TraceEvent, "result">) => Value | null;
// cloneable names the command types that have .clone(), such as Crate.
export type RunOptions = { host?: Host; cloneable?: string[] };

export type RunResult =
  | { kind: "error"; diagnostics: Diagnostic[] }
  | { kind: "unsupported"; span: Span; what: string; advice?: string }
  | { kind: "trace"; events: TraceEvent[]; stopped: Stopped; why?: string };

// why, beside "panic", says what Rust could not do, such as ".unwrap() found no value".
export type Stopped = "finished" | "tickLimit" | "panic";

// givenTo finishes "you gave crate_a to ...", such as "the drone".
export type CommandSignature = {
  name: string;
  params: { name: string; type: RustType; givenTo?: string }[];
  result: RustType;
};

export const TICK_LIMIT = 1000;
