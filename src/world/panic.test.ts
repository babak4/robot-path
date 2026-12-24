import { describe, expect, it } from "vitest";
import { judge, mapFromText, simulate } from "./index";

describe("a run that panics", () => {
  it("never reaches its goal, even on the beacon, and says where it stopped", () => {
    const map = mapFromText(["g"], { x: 0, y: 0, facing: "east" }, { x: 0, y: 0 });
    const span = { start: 0, end: 5, line: 2 };
    const frames = simulate(map, [
      { tick: 1, command: null, args: [], result: null, holdings: [], span },
    ]);
    const outcome = judge(map, { kind: "reachBeacon" }, frames, "panic");
    expect(outcome.reached).toBe(false);
    if (!outcome.reached) expect(outcome.message).toMatch(/stopped on line 2/);
  });
});
