import { describe, expect, it } from "vitest";
import { run } from "../lang";
import { step11 } from "../steps/step-1-1";
import { underlineRange } from "./underlineRange";

const span = (start: number, end: number) => ({ start, end, line: 1 });

describe("underlineRange", () => {
  it("keeps a span that covers something", () => {
    expect(underlineRange("walk(2);", span(0, 4))).toEqual({ from: 0, to: 4 });
  });

  it("widens a missing semicolon to the character before it", () => {
    const source = "walk(2)\nturn_left();";
    const result = run(source, step11.puzzle.commands);
    const found = result.kind === "error" ? result.diagnostics[0] : undefined;
    if (!found) throw new Error("expected an error");
    const range = underlineRange(source, found.span);
    expect(source.slice(range.from, range.to)).toBe(")");
  });

  it("uses the first character for an empty span at the start", () => {
    expect(underlineRange("walk", span(0, 0))).toEqual({ from: 0, to: 1 });
  });
});
