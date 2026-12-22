// Offsets are UTF-16 code units, as JavaScript strings count them. end is exclusive.
export type Span = { start: number; end: number; line: number }; // line is 1-based, of start

export type Diagnostic = {
  code: string | null; // rustc's error code or lint name; null for a syntax error
  message: string; // rustc's own words
  plain: string; // our words, for the player
  span: Span;
  related: { span: Span; label: string }[];
};

// tick counts from 1. span covers the whole call.
export type TraceEvent = { tick: number; command: string; args: number[]; span: Span };

export type RunResult =
  | { kind: "error"; diagnostics: Diagnostic[] }
  | { kind: "unsupported"; span: Span; what: string; advice?: string }
  | { kind: "trace"; events: TraceEvent[]; stopped: "finished" | "tickLimit" | "panic" };

export type CommandSignature = { name: string; params: { name: string; type: "u32" }[] };

export const TICK_LIMIT = 1000;
