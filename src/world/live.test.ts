import { describe, expect, it } from "vitest";
import { command, run, type CommandSignature } from "../lang";
import { step43 } from "../steps/step-4-3";
import { judge, mapFromText, simulate, startWorld, type Goal, type MapSpec } from "./index";

const unit = { kind: "unit" } as const;
const bool = { kind: "bool" } as const;
const u32 = { kind: "u32" } as const;
const commands: CommandSignature[] = [
  { name: "walk", params: [{ name: "tiles", type: u32 }], result: unit },
  { name: "turn_left", params: [], result: unit },
  { name: "tracks_ahead", params: [], result: bool },
  { name: "rock_ahead", params: [], result: bool },
  { name: "next_beep", params: [], result: u32 },
];

function play(source: string, map: MapSpec, given = commands) {
  const world = startWorld(map);
  const result = run(source, given, { host: world.host });
  if (result.kind !== "trace") throw new Error(`Not a program: ${JSON.stringify(result)}`);
  return { world, result };
}

const tracks = mapFromText(["gtttgr"], { x: 0, y: 0, facing: "east" }, { x: 3, y: 0 });

describe("the world answers while the program runs", () => {
  it("stops a while loop at the end of the tracks", () => {
    const { world } = play("while tracks_ahead() {\n  walk(1);\n}", tracks);
    expect(world.frames.at(-1)?.robot.x).toBe(3);
  });

  it("gives the same frames when run twice, because each run has a fresh world", () => {
    const source = "while tracks_ahead() {\n  walk(1);\n}";
    expect(play(source, tracks).world.frames).toEqual(play(source, tracks).world.frames);
  });

  it("gives a command's inputs in order, with the last one repeating", () => {
    const map = { ...tracks, inputs: { next_beep: [1, 2] } };
    const source = "walk(next_beep());\nwalk(next_beep());\nnext_beep();\nnext_beep();";
    const { result } = play(source, map);
    const beeps = result.events.filter((e) => e.command === "next_beep").map((e) => e.result);
    expect(beeps).toEqual([1, 2, 2, 2]);
  });

  it("gives the default for its type with no host", () => {
    const result = run("next_beep();\nrock_ahead();", commands);
    expect(result.kind === "trace" && result.events.map((e) => e.result)).toEqual([0, false]);
  });

  it("stops a loop that never ends at the tick limit", () => {
    const { result } = play("while true {\n  rock_ahead();\n}", tracks);
    expect(result.stopped).toBe("tickLimit");
  });

  it("sees a rock ahead", () => {
    const map = mapFromText(["gr"], { x: 0, y: 0, facing: "east" }, null);
    const { result } = play("rock_ahead();\nturn_left();\nrock_ahead();", map);
    expect(result.events.filter((e) => e.command === "rock_ahead").map((e) => e.result)).toEqual([
      true,
      false,
    ]);
  });

  it("keeps a clone apart from the item that the world gave", () => {
    const given = [command("fn take_map() -> Map"), command("fn keep(item: Map)", "the pack")];
    const world = startWorld({ ...tracks, inputs: { take_map: [{ type: "Map", id: 1 }] } });
    const source = "let map = take_map();\nlet copy = map.clone();\nkeep(copy);\nkeep(map);";
    run(source, given, { host: world.host, cloneable: ["Map"] });
    const kept = world.frames.filter((frame) => frame.command === "keep");
    expect(kept.map((frame) => frame.args)).toEqual([
      [{ type: "Map", id: 2 }],
      [{ type: "Map", id: 1 }],
    ]);
  });

  it("gives the same frames as simulate for 4.3", () => {
    const { puzzle } = step43;
    const { world, result } = play(puzzle.solution, puzzle.map, puzzle.commands);
    expect(world.frames).toEqual(simulate(puzzle.map, result.events));
  });
});

describe("what Ferro did, in words", () => {
  it("says what a sensor saw and what an input gave", () => {
    const map = { ...tracks, inputs: { next_beep: [7] } };
    const { world } = play("tracks_ahead();\nnext_beep();\nwalk(1);", map);
    expect(world.frames.map((frame) => frame.said)).toEqual([
      "Ferro looks ahead: yes.",
      "Ferro gets 7 from next_beep.",
      null,
    ]);
  });

  it("plays a command that gives nothing back, with the map's words or its own", () => {
    const given: CommandSignature[] = [
      ...commands,
      { name: "tune", params: [{ name: "frequency", type: u32 }], result: unit },
      { name: "show_battery", params: [{ name: "level", type: u32 }], result: unit },
    ];
    const map = { ...tracks, says: { tune: "Ferro tunes to {0}.", next_beep: "Beep {result}." } };
    const { world } = play(
      "tune(97);\nshow_battery(3);\nnext_beep();",
      { ...map, inputs: { next_beep: [4] } },
      given,
    );
    expect(world.frames.map((frame) => frame.said)).toEqual([
      "Ferro tunes to 97.",
      "Ferro uses show_battery.",
      "Beep 4.",
    ]);
    expect(world.frames.map((frame) => frame.robot)).toEqual([
      tracks.robot,
      tracks.robot,
      tracks.robot,
    ]);
  });
});

describe("a command that works only in one place", () => {
  const near = { ...tracks, near: { next_beep: { x: 2, y: 0 } }, inputs: { next_beep: [5] } };

  it("has a problem away from its place", () => {
    const { world } = play("next_beep();", near);
    expect(world.frames[0]?.problem).toBe("Ferro was too far away to use next_beep");
  });

  it("works on its tile or beside it", () => {
    const { world, result } = play("walk(1);\nnext_beep();", near);
    expect(world.frames.at(-1)?.problem).toBeNull();
    expect(result.events.at(-1)?.result).toBe(5);
  });
});

describe("a task that asks for a value", () => {
  const goal: Goal = {
    kind: "tasks",
    tasks: [{ command: "walk", args: [2], missing: "walk exactly 2 tiles" }],
  };
  const outcome = (source: string) => {
    const { world, result } = play(source, tracks);
    return judge(tracks, goal, world.frames, result.stopped);
  };

  it("is done only when the command was given that value", () => {
    expect(outcome("walk(1);\nwalk(2);")).toEqual({ reached: true });
    expect(outcome("walk(1);\nwalk(1);")).toEqual({
      reached: false,
      message: "Ferro followed every line. Ferro still needs to walk exactly 2 tiles.",
    });
  });

  it("takes anything where the task says null", () => {
    const any: Goal = {
      kind: "tasks",
      tasks: [{ command: "walk", args: [null], missing: "walk" }],
    };
    const { world, result } = play("walk(1);", tracks);
    expect(judge(tracks, any, world.frames, result.stopped)).toEqual({ reached: true });
  });
});
