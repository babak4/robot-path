import { describe, expect, it } from "vitest";
import { stepLabel } from "./stepLabel";

describe("stepLabel", () => {
  it("names the level and step", () => {
    expect(stepLabel("4.3")).toBe("Level 4, step 3");
  });

  it("names a level with a single step", () => {
    expect(stepLabel("0")).toBe("Level 0");
  });
});
