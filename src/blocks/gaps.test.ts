import { describe, expect, it } from "vitest";
import { fillGaps, firstEmpty, gapCount, valuesFrom } from "./gaps";

const template = "for distance in ____ {\n  walk(____);\n}";

describe("gaps", () => {
  it("counts gaps", () => {
    expect(gapCount(template)).toBe(2);
    expect(gapCount("walk(1);")).toBe(0);
  });
  it("fills and reads back the same values", () => {
    const { source } = fillGaps(template, ["1..4", "distance"]);
    expect(source).toBe("for distance in 1..4 {\n  walk(distance);\n}");
    expect(valuesFrom(source, template)).toEqual(["1..4", "distance"]);
  });
  it("points spans at the filled text", () => {
    const { source, spans } = fillGaps(template, ["1..4", "d"]);
    expect(spans.map((s) => source.slice(s.start, s.end))).toEqual(["1..4", "d"]);
  });
  it("works with no gaps", () => {
    expect(fillGaps("walk(1);", [])).toEqual({ source: "walk(1);", spans: [] });
    expect(valuesFrom("walk(1);", "walk(1);")).toEqual([]);
  });
  it("keeps a value that holds ____ itself", () => {
    const { source } = fillGaps(template, ["____", "x"]);
    expect(valuesFrom(source, template)).toEqual(["____", "x"]);
  });
  it("is null when the fixed text differs", () => {
    expect(valuesFrom("for distance in 1..4 {\n  run(1);\n}", template)).toBeNull();
    expect(valuesFrom("walk(1);\nwalk(2);", "walk(____);")).toBeNull();
  });
  it("finds the first empty gap", () => {
    expect(firstEmpty(["1..4", " ", ""])).toBe(1);
    expect(firstEmpty(["a"])).toBeNull();
  });
});
