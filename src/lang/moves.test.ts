import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { run } from "./index";

function diagnostics(...lines: string[]) {
  const result = run(lines.join("\n"), commands);
  if (result.kind !== "error") throw new Error(`Expected errors, not ${result.kind}.`);
  return result.diagnostics;
}

const plain = (...lines: string[]) => diagnostics(...lines).map((d) => d.plain);

describe("a value used after it moved", () => {
  const example = ["let crate_a = pick_up();", "give(crate_a);", "scan(&crate_a);"];

  it("reports the example of the PRD as rustc does", () => {
    const source = example.join("\n");
    const [found, ...rest] = diagnostics(...example);
    expect(rest).toEqual([]);
    expect(found).toMatchObject({
      code: "E0382",
      message: "borrow of moved value: `crate_a`",
      span: { line: 3 },
      related: [{ span: { line: 2 }, label: "value moved here" }],
    });
    expect(source.slice(found?.span.start, found?.span.end)).toBe("&crate_a");
    const move = found?.related[0]?.span;
    expect(source.slice(move?.start, move?.end)).toBe("crate_a");
  });

  it("calls a use that is no borrow a use", () => {
    const [found] = diagnostics("let crate_a = pick_up();", "give(crate_a);", "give(crate_a);");
    expect(found?.message).toBe("use of moved value: `crate_a`");
  });

  it("names the drone for a parameter that says who takes the value", () => {
    expect(plain(...example)).toEqual([
      "you gave crate_a to the drone on line 2, so the robot no longer has it on line 3.",
    ]);
  });

  it("names the function that took the value", () => {
    expect(
      plain(
        "let crate_a = pick_up();",
        "store(crate_a);",
        "scan(&crate_a);",
        "fn store(c: Crate) {}",
      ),
    ).toEqual(["crate_a moved into store on line 2, so it cannot be used on line 3."]);
  });

  it("names the variable that took the value", () => {
    const expected = ["crate_a moved into crate_b on line 2, so it cannot be used on line 3."];
    const start = "let crate_a = pick_up();";
    expect(plain(start, "let crate_b = crate_a;", "scan(&crate_a);")).toEqual(expected);
    expect(
      plain("let crate_a = pick_up(); let crate_b;", "crate_b = crate_a;", "scan(&crate_a);"),
    ).toEqual(expected);
    expect(
      plain(start, "let crate_b = if true { crate_a } else { pick_up() };", "scan(&crate_a);"),
    ).toEqual(expected);
  });

  it("says that a move in a loop was on the pass before", () => {
    expect(plain("let crate_a = pick_up();", "loop {", "  give(crate_a);", "}")).toEqual([
      "crate_a moves on line 3 the first time round the loop, so it is not there the next time.",
    ]);
  });

  it("says where a value went when the loop that moved it is over", () => {
    expect(
      plain(
        "let crate_a = pick_up();",
        "for i in 0..1 {",
        "  give(crate_a);",
        "  break;",
        "}",
        "scan(&crate_a);",
      ),
    ).toEqual([
      "you gave crate_a to the drone on line 3, so the robot no longer has it on line 6.",
    ]);
  });

  it("says that a value written on its own has moved", () => {
    expect(plain("let crate_a = pick_up();", "crate_a;", "scan(&crate_a);")).toEqual([
      "crate_a moved on line 2, so it cannot be used on line 3.",
    ]);
  });
});

describe("a value used before it has one", () => {
  it("says to give it one first", () => {
    const [found] = diagnostics("let tiles: u32;", "walk(tiles);");
    expect(found).toMatchObject({
      code: "E0381",
      message: "used binding `tiles` isn't initialized",
      plain: "tiles has no value yet on line 2. Give it one before you use it.",
      span: { line: 2 },
      related: [{ span: { line: 1 } }],
    });
  });

  it.each([
    [
      "let x;\nwalk(x);\nx = 1;",
      "used binding `x` isn't initialized on any path leading to this point",
    ],
    ["let x: u32;\nif true { x = 1; }\nwalk(x);", "used binding `x` is possibly-uninitialized"],
    ["let x: u32;\nlet y = x;\nx = 1;", "used binding `x` is possibly-uninitialized"],
    [
      "let x: u32;\nif true { walk(x);\n x = 1; }",
      "used binding `x` isn't initialized on any path leading to this point",
    ],
    ["let x: u32;\nx += 1;", "used binding `x` isn't initialized"],
  ])("words %j as rustc does", (source, message) => {
    expect(diagnostics(source).map((d) => d.message)).toEqual([message]);
  });
});

describe("a change to a value made without mut", () => {
  it("says to write let mut where the value is made", () => {
    const [found] = diagnostics("let tiles = 1;", "tiles = 2;");
    expect(found).toMatchObject({
      code: "E0384",
      message: "cannot assign twice to immutable variable `tiles`",
      plain:
        "tiles was made without mut, so its value cannot change on line 2. Write let mut tiles on line 1.",
      span: { line: 2 },
      related: [{ span: { line: 1 } }],
    });
  });

  it("says to make a copy that can change for a parameter or the value of a for", () => {
    const [parameter] = diagnostics("fn f(n: u32) {", "  n = 2;", "}");
    expect(parameter).toMatchObject({
      message: "cannot assign to immutable argument `n`",
      plain:
        "n was made without mut, so its value cannot change on line 2. Write let mut n = n; before you change it.",
    });
    expect(plain("for i in 0..3 {", "  i = 1;", "}")).toEqual([
      "i was made without mut, so its value cannot change on line 2. Write let mut i = i; before you change it.",
    ]);
  });
});

describe("a change lent out from a value made without mut", () => {
  it("is reported where it is lent", () => {
    const [found] = diagnostics("let crate_a = pick_up();", "repair(&mut crate_a);");
    expect(found).toMatchObject({
      code: "E0596",
      message: "cannot borrow `crate_a` as mutable, as it is not declared as mutable",
      plain:
        "crate_a was made without mut, so it cannot be lent out for changes on line 2. Write let mut crate_a on line 1.",
      span: { line: 2 },
    });
  });

  it("is reported once, where the value is made, when it is lent twice", () => {
    const [found, ...rest] = diagnostics(
      "let crate_a = pick_up();",
      "repair(&mut crate_a);",
      "repair(&mut crate_a);",
    );
    expect(rest).toEqual([]);
    expect(found?.span.line).toBe(1);
    expect(found?.related.map((r) => r.span.line)).toEqual([2, 3]);
    expect(found?.plain).toBe(
      "crate_a was made without mut, so it cannot be lent out for changes on line 2. Write let mut crate_a on line 1.",
    );
  });
});

describe("what a run does with crates", () => {
  it("makes a crate for each pick_up, and passes it on", () => {
    const result = run(
      "let mut crate_a;\ncrate_a = pick_up();\nrepair(&mut crate_a);\nlet other = pick_up();\nscan(&other);\ngive(crate_a);",
      commands,
    );
    if (result.kind !== "trace") throw new Error(result.kind);
    const events = result.events.filter((e) => e.command !== null);
    const first = { type: "Crate", id: 1 };
    const second = { type: "Crate", id: 2 };
    expect(events.map((e) => [e.command, e.args, e.result])).toEqual([
      ["pick_up", [], first],
      ["repair", [first], null],
      ["pick_up", [], second],
      ["scan", [second], null],
      ["give", [first], null],
    ]);
  });

  it("shows a let with no value as a line of its own", () => {
    const result = run("let tiles;\ntiles = 2;\nwalk(tiles);", commands);
    if (result.kind !== "trace") throw new Error(result.kind);
    expect(result.events.map((e) => [e.tick, e.span.line, e.command])).toEqual([
      [1, 1, null],
      [2, 2, null],
      [3, 3, "walk"],
    ]);
  });
});

describe("what is not judged yet", () => {
  it.each([
    ["let c = pick_up();\nlet r = &c;"],
    ["let c = pick_up();\nif true { scan(if true { &c } else { &c }); }"],
    ["fn f(c: &Crate) {}\nlet c = pick_up();\nf(&c);"],
    ["let x;"],
    ["let x;\nlet y = x;"],
    // rustc finds the two moves in an order that we do not copy.
    [
      "let c = pick_up();\nlet x = 0;\nif x > 0 { give(c); } else { give(c); }\nif x > 0 { scan(&c); }\nscan(&c);",
    ],
    // rustc lints this function, though another has an error, and sees that z never
    // changes.
    ["fn f() -> bool {}\nfn g(c: bool) { let z = 0;\nwhile c { break; z += 0 }\nwalk(z - 1); }"],
    // rustc lints after this mistake in the syntax, and sees that z never changes.
    ["let z = 0\nfor i in 0..0 { continue; z = 0 }\nwalk(z - 1);"],
  ])("%j", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });

  it("refuses one value used twice in a call that borrows it", () => {
    const swap = { name: "swap", params: [], result: { kind: "unit" } as const };
    const crate = { kind: "named", name: "Crate" } as const;
    const both = {
      ...swap,
      params: [
        { name: "a", type: { kind: "ref", mutable: true, to: crate } as const },
        { name: "b", type: { kind: "ref", mutable: true, to: crate } as const },
      ],
    };
    const source = "let mut c = pick_up();\nswap(&mut c, &mut c);";
    expect(run(source, [...commands, both]).kind).toBe("unsupported");
  });
});
