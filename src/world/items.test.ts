import { describe, expect, it } from "vitest";
import type { Holding, TraceEvent, Value } from "../lang";
import { judge, mapFromText, startWorld, type Goal, type MapSpec } from "./index";

const crate = (id: number) => ({ type: "Crate", id });
const spot = mapFromText(["g"], { x: 0, y: 0, facing: "east" }, null);

// Plays plain events, one for each line, and gives what each command gave back.
function play(map: MapSpec, calls: [command: string, args?: Value[], holdings?: Holding[]][]) {
  const world = startWorld(map);
  const results = calls.map(([command, args = [], holdings = []], index) => {
    const span = { start: 0, end: 0, line: index + 1 };
    const event: Omit<TraceEvent, "result"> = { tick: index + 1, command, args, holdings, span };
    return world.host(event);
  });
  return { frames: world.frames, results, problems: world.frames.map((frame) => frame.problem) };
}

const bays: MapSpec = {
  ...spot,
  answers: { take_crate: { 1: crate(1), 2: crate(2) } },
  says: { take_crate: "Ferro takes {result} from bay {0}.", close_bay: "The bay closes." },
};

describe("take_crate", () => {
  it("gives the crate of the bay, in any order", () => {
    const { results, frames } = play(bays, [
      ["take_crate", [2]],
      ["take_crate", [1]],
    ]);
    expect(results).toEqual([crate(2), crate(1)]);
    expect(frames[0]?.said).toBe("Ferro takes crate 2 from bay 2.");
  });

  it("has a problem with an empty bay, and gives a crate that is not there", () => {
    const { results, problems } = play(bays, [
      ["take_crate", [1]],
      ["take_crate", [1]],
      ["take_crate", [7]],
    ]);
    expect(results).toEqual([crate(1), crate(0), crate(0)]);
    expect(problems).toEqual([null, "bay 1 was already empty", "there was no crate in bay 7"]);
  });
});

describe("close_bay", () => {
  it("has a problem while a crate is still held", () => {
    const { problems } = play(bays, [
      ["take_crate", [1]],
      ["take_crate", [2]],
      ["drop", [crate(2)]],
      ["close_bay"],
    ]);
    expect(problems.at(-1)).toBe("crate 1 was still in the bay");
  });

  it("closes when every crate is dropped, and says what was dropped", () => {
    const { frames, problems } = play(bays, [
      ["take_crate", [1]],
      ["drop", [crate(1)]],
      ["close_bay"],
    ]);
    expect(problems).toEqual([null, null, null]);
    expect(frames.map((frame) => frame.said).slice(1)).toEqual([
      "Crate 1 is dropped.",
      "The bay closes.",
    ]);
  });
});

describe("label", () => {
  const goal: Goal = { kind: "tasks", tasks: [{ command: "label", missing: "label the crate" }] };
  const label = (name: string, owner: string) => {
    const holding: Holding = { item: crate(1), owner, given: false, borrowedBy: [] };
    return judge(
      bays,
      goal,
      play(bays, [["label", [crate(1), name], [holding]]]).frames,
      "finished",
    );
  };

  it("works with the name of the variable that owns the crate", () => {
    expect(label("food", "food")).toEqual({ reached: true });
    expect(label("food", "food in tag")).toEqual({ reached: true });
  });

  it("has a problem with any other name", () => {
    expect(label("tools", "food")).toEqual({
      reached: false,
      message:
        'On line 1, the label said "tools", but the variable that owns the crate is food. Ferro still needs to label the crate.',
    });
  });
});

describe("what commands give", () => {
  it("gives an item once, and then has a problem", () => {
    const lamp = { type: "Lamp", id: 1 };
    const map = { ...spot, inputs: { take_lamp: [lamp] } };
    const { results, problems } = play(map, [["take_lamp"], ["take_lamp"]]);
    expect(results).toEqual([lamp, { type: "Lamp", id: 0 }]);
    expect(problems).toEqual([null, "there was nothing left for take_lamp to take"]);
  });

  it("finds a part once, and gives None for one that is not there", () => {
    const coil = { option: { type: "Part", id: 1 } };
    const map = {
      ...spot,
      answers: { find_part: { coil } },
      says: { find_part: "The {0}: {result}." },
    };
    const { results, frames, problems } = play(map, [
      ["find_part", ["coil"]],
      ["find_part", ["valve"]],
      ["find_part", ["coil"]],
    ]);
    expect(results).toEqual([coil, { option: null }, { option: null }]);
    expect(problems).toEqual([null, null, null]);
    expect(frames.map((frame) => frame.said).slice(0, 2)).toEqual([
      "The coil: it is there.",
      "The valve: it is not there.",
    ]);
  });

  it("reads a log as often as asked, and has a problem with a name that is not there", () => {
    const map = { ...spot, answers: { read_log: { coast: "Go east." } } };
    const { results, problems } = play(map, [
      ["read_log", ["coast"]],
      ["read_log", ["coast"]],
      ["read_log", ["cost"]],
    ]);
    expect(results).toEqual(["Go east.", "Go east.", null]);
    expect(problems.at(-1)).toBe('there was no log called "cost"');
  });

  it("gives back the part that was repaired", () => {
    const part = { type: "Part", id: 1 };
    expect(play(spot, [["repair", [part]]]).results).toEqual([part]);
  });
});

describe("a task that must work an exact number of times", () => {
  const goal: Goal = {
    kind: "tasks",
    tasks: [{ command: "charge", times: 2, missing: "charge the lamp exactly 2 times" }],
  };
  const charged = (times: number) => {
    const calls = Array.from({ length: times }, (): [string] => ["charge"]);
    return judge(spot, goal, play(spot, calls).frames, "finished").reached;
  };

  it("is met by that number, and not by fewer or more", () => {
    expect([1, 2, 3].map(charged)).toEqual([false, true, false]);
  });
});

describe("launch", () => {
  // There is no coil in the stores, so a spare may be used once Ferro has looked.
  const ship: MapSpec = {
    ...spot,
    answers: { find_part: {} },
    launch: { crew: ["Ada", "Bo"], fuel: 40, fullTank: 100 },
  };
  const ready: [string, Value[]?][] = [
    ["board", ["Ada"]],
    ["board", ["Bo"]],
    ["add_fuel", [60]],
    ["find_part", ["coil"]],
    ["use_spare"],
    ["close_hatch"],
    ["launch"],
  ];
  const without = (command: string) => ready.filter(([name]) => name !== command);
  const last = (calls: [string, Value[]?][]) => play(ship, calls).problems.at(-1);

  it("works when nothing is missing", () => {
    expect(play(ship, ready).problems).toEqual(ready.map(() => null));
  });

  it("names the first thing still missing", () => {
    const why = (rest: string) => `the Wren could not launch, because ${rest}`;
    expect(last([["launch"]])).toBe(why("Ada was not on board"));
    expect(last(ready.slice(0, 1).concat([["launch"]]))).toBe(why("Bo was not on board"));
    expect(last(without("add_fuel"))).toBe(why("the tank had 40 litres and not 100"));
    expect(last(without("use_spare"))).toBe(why("the engine had no coil and no spare"));
    expect(last(without("close_hatch"))).toBe(why("the hatch was open"));
  });

  it("reads the fuel as it is now", () => {
    const { results } = play(ship, [["read_fuel"], ["add_fuel", [5]], ["read_fuel"]]);
    expect(results).toEqual([40, null, 45]);
  });

  it("has a problem with someone it does not know, or who comes after the hatch closed", () => {
    expect(last([["board", ["Eve"]]])).toBe('nobody called "Eve" is waiting');
    expect(last([["close_hatch"], ["board", ["Ada"]]])).toBe(
      "the hatch was closed before Ada could board",
    );
  });
});
