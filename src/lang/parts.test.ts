import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "./index";

const go = (source: string) => run(source, commands, { cloneable });

// Each command with its line and what it was given.
function events(source: string) {
  const result = go(source);
  if (result.kind !== "trace") throw new Error(`Not a program: ${JSON.stringify(result)}`);
  return result.events
    .filter(({ command }) => command !== null)
    .map(({ command, args, span }) => {
      const given = args.map((arg) =>
        typeof arg === "object" && "id" in arg ? `${arg.type} ${arg.id}` : JSON.stringify(arg),
      );
      return `${span.line} ${command} ${given.join(" ")}`.trim();
    });
}

// The code and words of the first error.
function said(source: string) {
  const result = go(source);
  if (result.kind !== "error") throw new Error(`Not an error: ${JSON.stringify(result)}`);
  const [first] = result.diagnostics;
  return `${first?.code}: ${first?.plain}`;
}

describe("drop", () => {
  it("tells of an item that is dropped", () => {
    expect(events("let crate_a = pick_up();\ndrop(crate_a);\nturn_left();")).toEqual([
      "1 pick_up",
      "2 drop Crate 1",
      "3 turn_left",
    ]);
  });
  it("drops at the end of curly brackets, the last made first", () => {
    const source =
      "{\n  let a = pick_up();\n  let b = pick_up();\n  let c = pick_up();\n  give(b);\n}\nturn_left();";
    expect(events(source).slice(3)).toEqual([
      "5 give Crate 2",
      "6 drop Crate 3",
      "6 drop Crate 1",
      "7 turn_left",
    ]);
  });
  it("drops the old value when a variable gets a new one", () => {
    expect(events("let mut a = pick_up();\na = pick_up();").at(-1)).toBe("2 drop Crate 1");
  });
  it("tells of nothing at the end of the program, for a number or for a reference", () => {
    const source = "let a = pick_up();\ndrop(&a);\ndrop(3);\nscan(&a);";
    expect(events(source)).toEqual(["1 pick_up", "4 scan Crate 1"]);
  });
  it("explains a use after a drop", () => {
    expect(said("let crate_a = pick_up();\ndrop(crate_a);\nscan(&crate_a);")).toBe(
      "E0382: you dropped crate_a on line 2, so it cannot be used on line 3.",
    );
  });
});

describe("clone", () => {
  it("makes a new item", () => {
    expect(events("let map = take_map();\npack(map.clone());\nread(&map);")).toEqual([
      "1 take_map",
      "2 pack Map 2",
      "3 read Map 1",
    ]);
  });
  it("explains a type that has no clone", () => {
    expect(said("let crate_a = pick_up();\nlet b = crate_a.clone();")).toBe(
      "E0599: a Crate cannot be cloned. There is only one of it, so it can move, or be lent with &.",
    );
  });
});

describe("* and a reference", () => {
  it("changes the variable that is lent", () => {
    const source =
      "fn charge(level: &mut u32) {\n  *level += 10;\n}\nlet mut level = 2;\ncharge(&mut level);\nwalk(level);";
    expect(events(source)).toEqual(["6 walk 12"]);
  });
  it.each([
    [
      "let n = 5;\nlet r = &n;\n*r = 6;",
      "E0594: r is a & reference, so it can only be used to look. What it refers to cannot be changed on line 3. Use &mut where r is made.",
    ],
    [
      "let n = 5;\nwalk(*n);",
      "E0614: n is a whole number, not a reference, so there is nothing for * to follow. Take the * away.",
    ],
    [
      "fn f(level: &mut u32) { level += 1; }",
      "E0368: level is a reference to a number, and += works on the number itself. Write *level += ...",
    ],
    [
      "let n = 5;\nlet r = &n;\nwalk(r);",
      "E0308: walk needs tiles to be a u32, but this is &i32. Write a * before it, to get the value that it refers to.",
    ],
  ])("%s", (source, plain) => {
    expect(said(source)).toBe(plain);
  });
});

describe("slices", () => {
  it("lends part of a list, and changes it", () => {
    const source =
      "let mut rope = take_rope();\nlet part = &mut rope[1..3];\npart[0] = 7;\ntie(part);\ntie(&rope[..2]);";
    expect(events(source).slice(1)).toEqual(['4 tie {"list":[7,0]}', '5 tie {"list":[0,7]}']);
  });
  it("stops at a part that goes past the end", () => {
    const result = go("let rope = take_rope();\ntie(&rope[4..9]);");
    expect(result).toMatchObject({ kind: "trace", stopped: "panic" });
  });
  it.each([
    [
      "let mut rope = take_rope();\nlet a = &mut rope[..3];\nlet b = &mut rope[3..];\nmark(a);",
      "E0499: a is still changing rope, and is used again on line 4. So rope cannot be lent out for changes a second time on line 3.",
    ],
    [
      "let rope = take_rope();\nrope[0] = 1;",
      "E0594: rope was made without mut, so nothing in it can change on line 2. Write let mut rope on line 1.",
    ],
    [
      "let rope = take_rope();\nlet n: u32 = 2;\ntie(&rope[..n]);",
      "E0277: A slice is cut with usize numbers, but this range has a u32. Make each end a usize, like this: i as usize.",
    ],
  ])("%s", (source, plain) => {
    expect(said(source)).toBe(plain);
  });
  it("advises on a value that is gone when its line ends", () => {
    const result = go(
      "fn part(r: &[u32]) -> &[u32] { &r[..2] }\nlet a = part(&take_rope());\ntie(a);",
    );
    expect(result).toMatchObject({
      kind: "unsupported",
      advice: "Put the value in a variable first, and lend that.",
    });
  });
});
