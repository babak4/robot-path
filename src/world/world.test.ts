import { describe, expect, it } from "vitest";
import { run, type CommandSignature, type TraceEvent } from "../lang";
import {
  judge,
  mapFromText,
  simulate,
  startWorld,
  type Facing,
  type Frame,
  type Goal,
} from "./index";

const unit = { kind: "unit" } as const;
const commands: CommandSignature[] = [
  { name: "walk", params: [{ name: "tiles", type: { kind: "u32" } }], result: unit },
  { name: "turn_left", params: [], result: unit },
  { name: "turn_right", params: [], result: unit },
];

function events(source: string): TraceEvent[] {
  const result = run(source, commands);
  if (result.kind !== "trace") throw new Error(`Not a program: ${source}`);
  return result.events;
}

// A map with the robot at the west end of a row, facing east.
function row(tiles: string, beaconX = tiles.length - 1) {
  return mapFromText([tiles], { x: 0, y: 0, facing: "east" }, { x: beaconX, y: 0 });
}

const places = (frames: Frame[]) => frames.map(({ robot }) => [robot.x, robot.y]);

describe("mapFromText", () => {
  it("reads each letter as a tile, with rows going south", () => {
    const robot = { x: 0, y: 0, facing: "south" as const };
    expect(mapFromText(["gpr", "csg"], robot, { x: 2, y: 1 })).toEqual({
      tiles: [
        ["grass", "path", "rock"],
        ["crystal", "ship", "grass"],
      ],
      robot,
      beacon: { x: 2, y: 1 },
    });
  });

  it("reads dig marks, a cache and a radio mast", () => {
    const robot = { x: 0, y: 0, facing: "east" as const };
    expect(mapFromText(["dhkm"], robot, null).tiles).toEqual([["sand", "dug", "cache", "mast"]]);
  });

  it("throws on uneven rows", () => {
    expect(() => row("ggg")).not.toThrow();
    expect(() =>
      mapFromText(["ggg", "gg"], { x: 0, y: 0, facing: "east" }, { x: 0, y: 0 }),
    ).toThrow("row 2");
  });

  it("throws on an unknown letter", () => {
    expect(() => row("gxg")).toThrow('"x"');
  });
});

describe("simulate", () => {
  it("crosses dig marks, and is stopped by a cache or a radio mast", () => {
    expect(simulate(row("ghhg"), events("walk(3);")).map((frame) => frame.blockedBy)).toEqual([
      null,
      null,
      null,
    ]);
    for (const [letter, blocker] of [
      ["k", "cache"],
      ["m", "mast"],
    ] as const) {
      const frames = simulate(row(`gg${letter}`), events("walk(2);"));
      expect(places(frames)).toEqual([
        [1, 0],
        [1, 0],
      ]);
      expect(frames.at(-1)?.blockedBy).toBe(blocker);
    }
  });

  it("makes one frame for each tile entered, on grass and path", () => {
    expect(simulate(row("ggpg"), events("walk(3);"))).toEqual(
      [1, 2, 3].map((x) => ({
        robot: { x, y: 0, facing: "east" },
        line: 1,
        tick: 1,
        command: "walk",
        blockedBy: null,
        crates: [],
        holdings: [],
        action: null,
        problem: null,
        said: null,
        args: [3],
      })),
    );
  });

  it.each([
    ["rock", "ggrg"],
    ["crystal", "ggcg"],
    ["ship", "ggsg"],
    ["edge", "gg"],
  ])("stops a walk at the %s with one more frame", (blocker, tiles) => {
    const frames = simulate(row(tiles), events("walk(3);"));
    expect(places(frames)).toEqual([
      [1, 0],
      [1, 0],
    ]);
    expect(frames.map((frame) => frame.blockedBy)).toEqual([null, blocker]);
  });

  it.each<[Facing]>([["north"], ["east"], ["south"], ["west"]])(
    "stops at the edge when walking %s",
    (facing) => {
      const map = mapFromText(["g"], { x: 0, y: 0, facing }, { x: 0, y: 0 });
      expect(simulate(map, events("walk(1);"))).toEqual([
        {
          robot: { x: 0, y: 0, facing },
          line: 1,
          tick: 1,
          command: "walk",
          blockedBy: "edge",
          crates: [],
          holdings: [],
          action: null,
          problem: null,
          said: null,
          args: [1],
        },
      ]);
    },
  );

  it.each<[Facing, number, number]>([
    ["north", 1, 0],
    ["east", 2, 1],
    ["south", 1, 2],
    ["west", 0, 1],
  ])("walks one tile %s", (facing, x, y) => {
    const map = mapFromText(["ggg", "ggg", "ggg"], { x: 1, y: 1, facing }, { x: 0, y: 0 });
    expect(places(simulate(map, events("walk(1);")))).toEqual([[x, y]]);
  });

  it.each([
    ["turn_left", ["west", "south", "east", "north"]],
    ["turn_right", ["east", "south", "west", "north"]],
  ])("%s turns through all four facings, one frame each", (command, facings) => {
    const map = mapFromText(["g"], { x: 0, y: 0, facing: "north" }, { x: 0, y: 0 });
    const frames = simulate(map, events(`${command}();\n`.repeat(4)));
    expect(frames.map((frame) => frame.robot.facing)).toEqual(facings);
    expect(frames.map((frame) => frame.line)).toEqual([1, 2, 3, 4]);
    expect(frames.map((frame) => frame.tick)).toEqual([1, 2, 3, 4]);
  });

  it("makes one frame without movement for walk(0)", () => {
    expect(simulate(row("gg"), events("walk(0);"))).toEqual([
      {
        robot: { x: 0, y: 0, facing: "east" },
        line: 1,
        tick: 1,
        command: "walk",
        blockedBy: null,
        crates: [],
        holdings: [],
        action: null,
        problem: null,
        said: null,
        args: [0],
      },
    ]);
  });

  it("carries on after a blocked walk", () => {
    const map = mapFromText(["gr", "gg"], { x: 0, y: 0, facing: "east" }, { x: 0, y: 1 });
    const frames = simulate(map, events("walk(1);\nturn_right();\nwalk(1);"));
    expect(frames).toEqual([
      {
        robot: { x: 0, y: 0, facing: "east" },
        line: 1,
        tick: 1,
        command: "walk",
        blockedBy: "rock",
        crates: [],
        holdings: [],
        action: null,
        problem: null,
        said: null,
        args: [1],
      },
      {
        robot: { x: 0, y: 0, facing: "south" },
        line: 2,
        tick: 2,
        command: "turn_right",
        blockedBy: null,
        crates: [],
        holdings: [],
        action: null,
        problem: null,
        said: null,
        args: [],
      },
      {
        robot: { x: 0, y: 1, facing: "south" },
        line: 3,
        tick: 3,
        command: "walk",
        blockedBy: null,
        crates: [],
        holdings: [],
        action: null,
        problem: null,
        said: null,
        args: [1],
      },
    ]);
  });

  it("stops a very long walk at once", () => {
    expect(simulate(row("gggg"), events("walk(4000000000);")).length).toBeLessThan(10);
  });

  it("leaves the map's robot where it was", () => {
    const map = row("ggg");
    simulate(map, events("walk(2);\nturn_left();"));
    expect(map.robot).toEqual({ x: 0, y: 0, facing: "east" });
  });

  it("makes one frame with the robot unchanged for a line without a command", () => {
    const span = { start: 0, end: 7, line: 2 };
    const idle = { tick: 4, command: null, args: [], result: null, holdings: [], span };
    expect(simulate(row("gg"), [idle])).toEqual([
      {
        robot: { x: 0, y: 0, facing: "east" },
        line: 2,
        tick: 4,
        command: null,
        blockedBy: null,
        crates: [],
        holdings: [],
        action: null,
        problem: null,
        said: null,
        args: [],
      },
    ]);
  });

  it("plays any other command a step declares in place, and says it was used", () => {
    const span = { start: 0, end: 0, line: 1 };
    const other = { tick: 1, command: "jump", args: [], result: null, holdings: [], span };
    const [frame] = simulate(row("g"), [other]);
    expect(frame?.said).toBe("Ferro uses jump.");
    expect(frame?.problem).toBeNull();
  });

  it("gives text from inputs, and words a tuple or array with commas", () => {
    const span = { start: 0, end: 0, line: 1 };
    const map = {
      ...row("g"),
      inputs: { receive: [" 97 "], locate: [{ list: [4, 3] }] },
      says: { receive: "Ferro hears '{result}'.", locate: "Ferro is at ({result})." },
    };
    const world = startWorld(map);
    expect(world.host({ tick: 1, command: "receive", args: [], holdings: [], span })).toBe(" 97 ");
    expect(world.host({ tick: 2, command: "locate", args: [], holdings: [], span })).toEqual({
      list: [4, 3],
    });
    expect(world.frames.map((frame) => frame.said)).toEqual([
      "Ferro hears ' 97 '.",
      "Ferro is at (4, 3).",
    ]);
  });

  it("throws on a walk with no number of tiles, and does not stand still", () => {
    const span = { start: 0, end: 7, line: 1 };
    const walk = { tick: 1, command: "walk", args: [], result: null, holdings: [], span };
    expect(() => simulate(row("gg"), [walk])).toThrow("walk");
  });
});

describe("tiles Ferro can cross", () => {
  it("crosses sand and tracks, and stops at a rock", () => {
    const map = mapFromText(["dtdr"], { x: 0, y: 0, facing: "east" }, { x: 2, y: 0 });
    const frames = simulate(map, events("walk(3);"));
    expect(frames.map((f) => [f.robot.x, f.blockedBy])).toEqual([
      [1, null],
      [2, null],
      [2, "rock"],
    ]);
  });
});

describe("judge", () => {
  const goal = { kind: "reachBeacon" } as const;

  function outcome(
    map: ReturnType<typeof row>,
    source: string,
    stopped: "finished" | "tickLimit" | "panic" = "finished",
  ) {
    return judge(map, goal, simulate(map, events(source)), stopped);
  }

  const missed = (message: string) => ({ reached: false, message });

  it("is reached when the robot ends on the beacon", () => {
    expect(outcome(row("ggg"), "walk(2);")).toEqual({ reached: true });
  });

  // Task 5.1: a run that hits the tick limit has not reached its goal, even on the beacon.
  it("is not reached after the tick limit, even on the beacon", () => {
    expect(outcome(row("ggg"), "walk(2);", "tickLimit")).toEqual(
      missed("Ferro stopped after 1,000 instructions. The program must come to an end to count."),
    );
  });

  it("is missed when the robot reaches the beacon and then leaves it", () => {
    expect(outcome(row("ggg", 1), "walk(1);\nwalk(1);")).toEqual(
      missed("Ferro followed every line. The beacon is 1 tile away."),
    );
  });

  it("counts tiles east-west plus north-south", () => {
    const map = mapFromText(["ggg", "ggg", "ggg"], { x: 2, y: 2, facing: "north" }, { x: 0, y: 0 });
    expect(judge(map, goal, simulate(map, events("walk(1);")), "finished")).toEqual(
      missed("Ferro followed every line. The beacon is 3 tiles away."),
    );
  });

  it("says first that the run reached the tick limit", () => {
    expect(outcome(row("grgg"), "walk(1);", "tickLimit")).toEqual(
      missed("Ferro stopped after 1,000 instructions. The beacon is 3 tiles away."),
    );
    expect(outcome(row("gggg"), "", "tickLimit")).toEqual(
      missed("Ferro stopped after 1,000 instructions. The beacon is 3 tiles away."),
    );
  });

  it("says that the robot did not move when there are no instructions", () => {
    expect(outcome(row("gggg"), "")).toEqual(
      missed("Ferro did not move. The beacon is 3 tiles away."),
    );
  });

  it("says that the robot did not move when only lines without commands ran", () => {
    const span = { start: 0, end: 7, line: 1 };
    const idle = { tick: 1, command: null, args: [], result: null, holdings: [], span };
    const map = row("gggg");
    expect(judge(map, goal, simulate(map, [idle]), "finished")).toEqual(
      missed("Ferro did not move. The beacon is 3 tiles away."),
    );
  });

  it.each([
    ["ggrg", "a rock"],
    ["ggcg", "a crystal"],
    ["ggsg", "the ship"],
  ])("names what stopped the robot on %s", (tiles, name) => {
    expect(outcome(row(tiles), "turn_left();\nturn_right();\nwalk(3);")).toEqual(
      missed(`Ferro met ${name} on line 3 and could not go further. The beacon is 2 tiles away.`),
    );
  });

  it("names the edge of the map", () => {
    expect(outcome(row("ggg"), "turn_left();\nwalk(1);")).toEqual(
      missed(
        "Ferro met the edge of the map on line 2 and could not go further. The beacon is 2 tiles away.",
      ),
    );
  });

  it("uses the last time the robot was blocked", () => {
    const source = "walk(3);\nturn_left();\nwalk(1);\nturn_left();";
    expect(outcome(row("ggrg"), source)).toEqual(
      missed(
        "Ferro met the edge of the map on line 3 and could not go further. The beacon is 2 tiles away.",
      ),
    );
  });
});

describe("crates and the drone", () => {
  const unitResult = { kind: "unit" } as const;
  const crate = { kind: "named", name: "Crate" } as const;
  const crateCommands: CommandSignature[] = [
    ...commands,
    { name: "pick_up", params: [], result: crate },
    {
      name: "scan",
      params: [{ name: "item", type: { kind: "ref", mutable: false, to: crate } }],
      result: unitResult,
    },
    { name: "give_to_drone", params: [{ name: "item", type: crate }], result: unitResult },
  ];
  // Ferro at the west end, the crate west of it, the drone three tiles east.
  const map = mapFromText(["gggggg"], { x: 1, y: 0, facing: "east" }, null, {
    crates: [{ x: 0, y: 0 }],
    drone: { x: 5, y: 0 },
  });
  const goal: Goal = {
    kind: "tasks",
    tasks: [
      { command: "scan", missing: "scan the crate" },
      { command: "give_to_drone", missing: "give the crate to the drone" },
    ],
  };

  function play(source: string, on = map, with_: Goal = goal) {
    const result = run(source, crateCommands);
    if (result.kind !== "trace") throw new Error(`Not a program: ${source}`);
    const frames = simulate(on, result.events);
    return { frames, outcome: judge(on, with_, frames, result.stopped) };
  }

  it("asks for tasks in order when the goal says so", () => {
    const inOrder: Goal = { ...goal, kind: "tasks", inOrder: true } as Goal;
    const scanLast = "let c = pick_up();\nwalk(3);\ngive_to_drone(c);";
    expect(play(scanLast, map, inOrder).outcome).toEqual({
      reached: false,
      message: "Ferro followed every line. Ferro still needs to scan the crate.",
    });
    const scanFirst = "let c = pick_up();\nscan(&c);\nwalk(3);\ngive_to_drone(c);";
    expect(play(scanFirst, map, inOrder).outcome).toEqual({ reached: true });
  });

  it("needs every goal of an all, and names the first one left", () => {
    const beaconMap = { ...map, beacon: { x: 4, y: 0 } };
    const both: Goal = { kind: "all", goals: [goal, { kind: "reachBeacon" }] };
    const solved = "let c = pick_up();\nscan(&c);\nwalk(3);\ngive_to_drone(c);";
    expect(play(solved, beaconMap, both).outcome).toEqual({ reached: true });
    expect(play("let c = pick_up();\nscan(&c);\nwalk(1);", beaconMap, both).outcome).toEqual({
      reached: false,
      message: "Ferro followed every line. Ferro still needs to give the crate to the drone.",
    });
    expect(play(solved, { ...map, beacon: { x: 3, y: 0 } }, both).outcome).toEqual({
      reached: false,
      message: "Ferro followed every line. The beacon is 1 tile away.",
    });
  });

  it("picks up, scans and hands over the crate", () => {
    const { frames, outcome } = play("let c = pick_up();\nscan(&c);\nwalk(3);\ngive_to_drone(c);");
    expect(frames.map((f) => [f.command, f.crates.join(), f.action, f.problem])).toEqual([
      ["pick_up", "robot", null, null],
      ["scan", "robot", "scanning", null],
      ["walk", "robot", null, null],
      ["walk", "robot", null, null],
      ["walk", "robot", null, null],
      ["give_to_drone", "drone", null, null],
    ]);
    expect(outcome).toEqual({ reached: true });
  });

  it("says what is left to do", () => {
    expect(play("let c = pick_up();\nscan(&c);").outcome).toEqual({
      reached: false,
      message: "Ferro followed every line. Ferro still needs to give the crate to the drone.",
    });
  });

  it("says why a command did not work", () => {
    const { frames, outcome } = play("let c = pick_up();\nscan(&c);\ngive_to_drone(c);");
    expect(frames.at(-1)?.problem).toBe("there was no drone beside Ferro");
    expect(frames.at(-1)?.crates).toEqual(["robot"]);
    expect(outcome).toEqual({
      reached: false,
      message:
        "On line 3, there was no drone beside Ferro. Ferro still needs to give the crate to the drone.",
    });
  });

  it("finds no crate when it is not beside Ferro", () => {
    const away = { ...map, robot: { x: 3, y: 0, facing: "east" as const } };
    expect(play("let c = pick_up();", away).frames[0]?.problem).toBe(
      "there was no crate beside Ferro",
    );
  });

  it("keeps several crates apart", () => {
    const two = { ...map, robot: { x: 2, y: 0, facing: "east" as const } };
    const on = {
      ...two,
      crates: [
        { x: 1, y: 0 },
        { x: 2, y: 1 },
      ],
      tiles: [...map.tiles, ...map.tiles],
    };
    const both = "let a = pick_up();\nlet b = pick_up();\nscan(&b);\nwalk(2);\ngive_to_drone(a);";
    expect(play(both, on).frames.map((f) => f.crates.join())).toEqual([
      "robot,ground",
      "robot,robot",
      "robot,robot",
      "robot,robot",
      "robot,robot",
      "drone,robot",
    ]);
  });

  it("is blocked by the crate on the ground and by the drone", () => {
    const facingCrate = { ...map, robot: { x: 1, y: 0, facing: "west" as const } };
    expect(play("walk(1);", facingCrate).frames[0]?.blockedBy).toBe("crate");
    expect(play("walk(5);").frames.at(-1)?.blockedBy).toBe("drone");
  });

  it("can walk where the crate was once it is carried", () => {
    const facingCrate = { ...map, robot: { x: 1, y: 0, facing: "west" as const } };
    const { frames } = play("let c = pick_up();\nwalk(1);\nscan(&c);", facingCrate);
    expect(frames[1]?.robot.x).toBe(0);
    expect(frames[1]?.blockedBy).toBeNull();
  });
});

describe("a goal of tasks, when another command fails", () => {
  const crate = { kind: "named", name: "Crate" } as const;
  const crateCommands: CommandSignature[] = [
    ...commands,
    { name: "pick_up", params: [], result: crate },
    {
      name: "scan",
      params: [{ name: "item", type: { kind: "ref", mutable: false, to: crate } }],
      result: { kind: "unit" },
    },
    { name: "give_to_drone", params: [{ name: "item", type: crate }], result: { kind: "unit" } },
  ];
  const map = mapFromText(["gggggg"], { x: 1, y: 0, facing: "east" }, null, {
    crates: [{ x: 0, y: 0 }],
    drone: { x: 5, y: 0 },
  });
  const goal: Goal = {
    kind: "tasks",
    tasks: [
      { command: "scan", missing: "scan the crate" },
      { command: "give_to_drone", missing: "give the crate to the drone" },
    ],
  };

  // Found in review: each of these did every task once, but with a crate it never had.
  it.each([
    "let a = pick_up();\nlet b = pick_up();\nscan(&b);\nwalk(3);\ngive_to_drone(b);",
    "let a = pick_up();\nlet b = pick_up();\nscan(&a);\nwalk(3);\ngive_to_drone(b);\ngive_to_drone(a);",
    "let a = pick_up();\nwalk(3);\nlet b = pick_up();\nscan(&a);\ngive_to_drone(a);",
  ])("is not reached by %j", (source) => {
    const result = run(source, crateCommands);
    if (result.kind !== "trace") throw new Error(`Not a program: ${source}`);
    const outcome = judge(map, goal, simulate(map, result.events), result.stopped);
    expect(outcome.reached).toBe(false);
  });

  it("names the line that went wrong", () => {
    const source = "let a = pick_up();\nlet b = pick_up();\nscan(&b);\nwalk(3);\ngive_to_drone(b);";
    const result = run(source, crateCommands);
    if (result.kind !== "trace") throw new Error("Not a program");
    expect(judge(map, goal, simulate(map, result.events), result.stopped)).toEqual({
      reached: false,
      message:
        "On line 2, Ferro was already carrying the crate. Ferro still needs to scan the crate.",
    });
  });
});
