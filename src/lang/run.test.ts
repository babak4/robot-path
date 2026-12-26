import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { commands as corpusCommands } from "../../lang-corpus/commands";
import { Flow } from "./flow";
import {
  run,
  RUST_NAMES_VERSION,
  rustSignature,
  TICK_LIMIT,
  wrapForRustc,
  type CommandSignature,
} from "./index";

const unit = { kind: "unit" } as const;
const u32 = { kind: "u32" } as const;
const commands: CommandSignature[] = [
  { name: "walk", params: [{ name: "tiles", type: u32 }], result: unit },
  { name: "turn_left", params: [], result: unit },
  { name: "turn_right", params: [], result: unit },
];

function diagnostics(source: string) {
  const result = run(source, commands);
  if (result.kind !== "error") throw new Error(`expected errors, got ${result.kind}`);
  return result.diagnostics;
}

function trace(source: string) {
  const result = run(source, commands);
  if (result.kind !== "trace") throw new Error(`expected a trace, got ${result.kind}`);
  return result;
}

const span = (start: number, end: number, line: number) => ({ start, end, line });
const walked = (source: string) =>
  trace(source)
    .events.filter((event) => event.command === "walk")
    .map((event) => event.args[0]);
const lines = (source: string) => trace(source).events.map((event) => event.span.line);

describe("rustSignature", () => {
  it("writes a command as Rust declares it", () => {
    expect(commands.map(rustSignature)).toEqual([
      "fn walk(tiles: u32)",
      "fn turn_left()",
      "fn turn_right()",
    ]);
    const two: CommandSignature = {
      name: "move_to",
      params: [
        { name: "x", type: u32 },
        { name: "y", type: u32 },
      ],
      result: unit,
    };
    expect(rustSignature(two)).toBe("fn move_to(x: u32, y: u32)");
  });

  it("writes command types, borrows and results", () => {
    expect(corpusCommands.slice(3, 7).map(rustSignature)).toEqual([
      "fn pick_up() -> Crate",
      "fn scan(item: &Crate)",
      "fn repair(item: &mut Crate)",
      "fn give(item: Crate)",
    ]);
  });
});

describe("wrapForRustc", () => {
  it("puts the source on its own lines inside main", () => {
    const { program, lineOffset } = wrapForRustc("walk(1);\n// done", commands);
    const lines = program.split("\n");
    expect(lines.slice(lineOffset - 1)).toEqual(["fn main() {", "walk(1);", "// done", "}", ""]);
    expect(lines.slice(0, 2)).toEqual([
      "#[allow(dead_code, unused_variables)]",
      "fn walk(tiles: u32) {}",
    ]);
  });

  it("declares each command type once, and gives what each command promises", () => {
    const { program, lineOffset } = wrapForRustc("give(pick_up());", corpusCommands);
    expect(program.match(/struct Crate;/g)).toHaveLength(1);
    expect(program).toContain("fn pick_up() -> Crate { Crate }");
    expect(program.split("\n")[lineOffset]).toBe("give(pick_up());");
  });
});

describe("running a program", () => {
  it("records one tick for each call", () => {
    expect(trace("walk(2);\nturn_left();\nwalk(6)")).toEqual({
      kind: "trace",
      stopped: "finished",
      events: [
        { tick: 1, command: "walk", args: [2], result: null, holdings: [], span: span(0, 7, 1) },
        {
          tick: 2,
          command: "turn_left",
          args: [],
          result: null,
          holdings: [],
          span: span(9, 20, 2),
        },
        { tick: 3, command: "walk", args: [6], result: null, holdings: [], span: span(22, 29, 3) },
      ],
    });
  });

  it("reads numbers with separators and a suffix", () => {
    expect(trace("walk(1_000u32);").events[0]?.args).toEqual([1000]);
  });

  it("stops after the tick limit", () => {
    const long = trace("walk(1);\n".repeat(TICK_LIMIT + 1));
    expect(TICK_LIMIT).toBe(1000);
    expect(long.stopped).toBe("tickLimit");
    expect(long.events).toHaveLength(1000);

    const exact = trace("walk(1);\n".repeat(TICK_LIMIT));
    expect(exact.stopped).toBe("finished");
    expect(exact.events).toHaveLength(1000);
  });

  it("ticks once for a line that runs without a command", () => {
    expect(trace("let distance = 2;\nwalk(distance);").events).toEqual([
      { tick: 1, command: null, args: [], result: null, holdings: [], span: span(0, 16, 1) },
      { tick: 2, command: "walk", args: [2], result: null, holdings: [], span: span(18, 32, 2) },
    ]);
  });

  it("ticks for each check of a while, and for each statement in it", () => {
    const source = "let mut n = 0;\nwhile n < 3 {\n  walk(n);\n  n += 1;\n}";
    expect(walked(source)).toEqual([0, 1, 2]);
    expect(lines(source)).toEqual([1, 2, 3, 4, 2, 3, 4, 2, 3, 4, 2]);
    expect(trace(source).events.map((event) => event.tick)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
  });

  it("runs the player's own function", () => {
    const source = "fn twice(n: u32) -> u32 {\n  n * 2\n}\nwalk(twice(3));";
    expect(walked(source)).toEqual([6]);
    // The call, the function's last line, then the command the call gives to walk.
    expect(trace(source).events.map((e) => [e.tick, e.command, e.span.line])).toEqual([
      [1, null, 4],
      [2, null, 2],
      [1, "walk", 4],
    ]);
  });

  it("ticks for each check of a for", () => {
    expect(walked("for i in 1..=3 { walk(i); }")).toEqual([1, 2, 3]);
    expect(trace("for i in 1..=3 { walk(i); }").events).toHaveLength(7);
    expect(walked("for i in 1..3 { walk(i); }")).toEqual([1, 2]);
    expect(walked("for i in 3..3 { walk(i); }")).toEqual([]);
  });

  it("ticks for each pass of a loop, and not for blocks or lone semicolons", () => {
    expect(lines("loop {\n  break;\n}")).toEqual([1, 2]);
    expect(lines(";\n{\n  ;\n}\nfn f() {}")).toEqual([]);
    expect(lines("if false {\n} else if true {\n}")).toEqual([1, 2]);
  });

  it.each([
    ["loop {}"],
    ["while true {}"],
    ["fn f() { f(); }\nf();"],
    [`fn f(n: u32) -> u32 { ${"(".repeat(10)}f(n)${")".repeat(10)} }\nf(1);`],
    ["fn a() { b(); }\nfn b() { if true { a(); } }\na();"],
    ["for i in 0..4000000000u32 {}"],
  ])("stops %s at the tick limit", (source) => {
    const result = trace(source);
    expect(result.stopped).toBe("tickLimit");
    expect(result.events).toHaveLength(TICK_LIMIT);
  });

  it("gives each call of a function its own variables", () => {
    const source = "fn f(n: u32) {\n  if n > 0 {\n    f(n - 1);\n  }\n  walk(n);\n}\nf(3);";
    expect(walked(source)).toEqual([0, 1, 2, 3]);
  });

  it.each([
    ["walk(2 + 3 * 4);", 14],
    ["walk((2 + 3) * 4);", 20],
    ["walk(10 - 2 - 3);", 5],
    ["let a = -7;\nif a / 2 == -3 && a % 2 == -1 { walk(1); }", 1],
    ["let a = !0;\nif a == -1 { walk(1); }", 1],
    ["let a: u32 = !0;\nwalk(a);", 4294967295],
    ["let x = 1;\nlet x = x + 1;\nwalk(x);", 2],
    ["let n = { let a = 2; a * 3 };\nwalk(n);", 6],
  ])("works out %s", (source, value) => {
    expect(walked(source)).toEqual([value]);
  });

  it("finishes an empty program with no ticks", () => {
    expect(run("", commands)).toEqual({ kind: "trace", events: [], stopped: "finished" });
  });
});

const semicolon =
  "line 1 needs a semicolon at the end, so Rust knows where one instruction stops and the next one starts.";

describe("a missing semicolon", () => {
  it("points just after the line that needs it", () => {
    expect(diagnostics("walk(1)\nturn_left();")).toEqual([
      {
        code: null,
        message: "expected `;`, found `turn_left`",
        plain: semicolon,
        span: span(7, 7, 1),
        related: [{ span: span(8, 17, 2), label: "unexpected token" }],
      },
    ]);
  });

  it("names a keyword as rustc does", () => {
    const [diagnostic] = diagnostics("walk(1)\nlet x = 1;");
    expect(diagnostic?.message).toBe("expected `;`, found keyword `let`");
    expect(diagnostic?.plain).toBe(semicolon);
  });

  it("points at the second instruction when both are on one line", () => {
    expect(diagnostics("walk(1) turn_left();")).toEqual([
      {
        code: null,
        message: "expected one of `.`, `;`, `?`, `}`, or an operator, found `turn_left`",
        plain:
          "line 1 needs a semicolon after the call to walk, so Rust knows where one instruction stops and the next one starts.",
        span: span(8, 17, 1),
        related: [],
      },
    ]);
  });
});

describe("a reserved word after a call", () => {
  it("is called reserved, as rustc calls it", () => {
    const [diagnostic] = diagnostics("walk(1) yield;");
    expect(diagnostic?.message).toBe(
      "expected one of `.`, `;`, `?`, `}`, or an operator, found reserved keyword `yield`",
    );
  });
});

describe("a missing bracket", () => {
  it("points at the value", () => {
    expect(diagnostics("walk 3;")).toEqual([
      {
        code: null,
        message: "expected one of `!`, `.`, `::`, `;`, `?`, `{`, `}`, or an operator, found `3`",
        plain: "walk needs brackets around what you give it, like this: walk(3).",
        span: span(5, 6, 1),
        related: [],
      },
    ]);
  });

  it("does not offer a value to a command that takes none", () => {
    const [diagnostic] = diagnostics("turn_left 3;");
    expect(diagnostic?.plain).toBe(
      "turn_left takes nothing in its brackets. Write it like this: turn_left().",
    );
  });

  it("does not offer a number that is too big", () => {
    const [diagnostic] = diagnostics("walk 5000000000;");
    expect(diagnostic?.plain).toBe(
      "walk needs brackets around what you give it, like this: walk(3).",
    );
  });

  it("names every value of a command that takes more than one", () => {
    const moveTo: CommandSignature = {
      name: "move_to",
      params: [
        { name: "x", type: u32 },
        { name: "y", type: u32 },
      ],
      result: unit,
    };
    const result = run("move_to 3;", [moveTo]);
    expect(result.kind === "error" && result.diagnostics[0]?.plain).toBe(
      "move_to needs 2 values in its brackets: x and y.",
    );
  });
});

describe("a keyword on the line after a missing semicolon", () => {
  it.each([
    ["an unknown name", "E0425", "jump();\nwalk(1)\nlet x = 1;"],
    ["a wrong count", "E0061", "walk();\nwalk(1)\nlet x = 1;"],
  ])("reports the syntax error first, then %s before it", (_, code, source) => {
    expect(diagnostics(source).map((d) => [d.code, d.span.line])).toEqual([
      [null, 2],
      [code, 1],
    ]);
  });
});

describe("the list of names Rust already has", () => {
  it("was made with the pinned compiler", () => {
    const toolchain = readFileSync("rust-toolchain.toml", "utf8");
    expect(toolchain).toContain(`channel = "${RUST_NAMES_VERSION}"`);
  });
});

describe("an unknown name", () => {
  it("suggests a similar command", () => {
    expect(diagnostics("turnleft();")).toEqual([
      {
        code: "E0425",
        message: "cannot find function `turnleft` in this scope",
        plain: "there is no function called turnleft. Did you mean turn_left?",
        span: span(0, 8, 1),
        related: [],
      },
    ]);
  });

  it("lists the commands when nothing is similar", () => {
    const [diagnostic] = diagnostics("walk(1);\njump();");
    expect(diagnostic?.plain).toBe(
      "there is no function called jump. In this step you can use walk, turn_left and turn_right.",
    );
    expect(diagnostic?.span).toEqual(span(9, 13, 2));
  });

  it("uses rustc's longer message for a capital letter", () => {
    const [diagnostic] = diagnostics("Walk(1);");
    expect(diagnostic?.message).toBe(
      "cannot find function, tuple struct or tuple variant `Walk` in this scope",
    );
    expect(diagnostic?.plain).toBe("there is no function called Walk. Did you mean walk?");
  });
});

describe("the wrong number of values", () => {
  it("says what is missing", () => {
    expect(diagnostics("walk();")).toEqual([
      {
        code: "E0061",
        message: "this function takes 1 argument but 0 arguments were supplied",
        plain: "walk needs 1 value in its brackets: tiles. You gave it none.",
        span: span(0, 4, 1),
        related: [],
      },
    ]);
  });

  it("says what is extra", () => {
    const [diagnostic] = diagnostics("turn_left(1);");
    expect(diagnostic?.message).toBe("this function takes 0 arguments but 1 argument was supplied");
    expect(diagnostic?.plain).toBe("turn_left takes nothing in its brackets. You gave it 1 value.");
    expect(diagnostic?.span).toEqual(span(0, 9, 1));
  });

  it("counts more than one value", () => {
    const [diagnostic] = diagnostics("walk(1, 2);");
    expect(diagnostic?.plain).toBe(
      "walk needs 1 value in its brackets: tiles. You gave it 2 values.",
    );
  });
});

describe("a number that is too big", () => {
  it("points at the number", () => {
    expect(diagnostics("walk(5000000000);")).toEqual([
      {
        code: "overflowing_literals",
        message: "literal out of range for `u32`",
        plain: "5000000000 is too big for walk. The largest number it can take is 4294967295.",
        span: span(5, 15, 1),
        related: [],
      },
    ]);
  });
});

describe("code the interpreter cannot judge", () => {
  it.each([
    "main();",
    "walk(1.5);",
    'walk("a\\q");',
    'walk("a);',
    "walk(3); } fn f() {",
    'println!("hi");',
    "walk(0x3);",
    "walk;",
  ])("%s", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });

  // rustc gives these a different error, several errors or a line we cannot predict.
  it.each([
    ["an unclosed bracket", "walk(3;"],
    ["a bracket too many", "walk(3));"],
    ["a missing opening bracket", "walk3);"],
    ["two values without a comma", "walk(1 2);"],
    ["a comma without a value", "walk(,);"],
    ["a macro name without !", "println();"],
    ["a crate name", "std();"],
    ["a type name", "u32();"],
    ["an attribute name", "inline();"],
    ["a compiler attribute name", "rustc_dummy();"],
    ["an attribute newer Rust added", "eii();"],
    ["another capital name", "Jump();"],
    ["an underscore", "_(1);"],
    ["a doc comment", "/// Walk.\nwalk(1);"],
    ["an inner doc comment", "//! Walk.\nwalk(1);"],
    ["a block doc comment", "/** Walk. */ walk(1);"],
    ["an unclosed comment", "walk(1); /* /* */"],
    ["a hidden direction mark", `// ${String.fromCharCode(0x202e)}\nwalk(1);`],
    ["a number above u128", "walk(340282366920938463463374607431768211456);"],
    ["another suffix", "walk(3u64);"],
    ["a letter outside ASCII", "wálk(1);"],
    ["a call of a call", "walk(1)(2);"],
    ["a cast on the next line", "walk(1)\nas u32;"],
    ["else on the next line", "walk(1)\nelse {}"],
    ["a string after a missing semicolon", 'walk(1)\nlet x = "a;'],
    ["an open brace after a missing semicolon", "walk(1)\nif true {"],
    ["a cast after a call", "walk(1) as u32;"],
    ["a decimal without brackets", "walk 1.5;"],
  ])("%s", (_, source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });

  it("says what it does not know, and where", () => {
    expect(run("walk(1);\nlet f = 1.5;", commands)).toMatchObject({
      kind: "unsupported",
      span: { line: 2 },
      what: "a decimal number",
    });
    expect(run('walk("a);', commands)).toMatchObject({ what: "text in quotes with no end" });
    expect(run("struct A;", commands)).toMatchObject({ what: "a struct with no named fields" });
  });

  it("adds advice only when there is some", () => {
    expect(run("# go", commands)).toEqual({
      kind: "unsupported",
      span: span(0, 1, 1),
      what: "the character #",
      advice: "In Rust, a comment starts with //.",
    });
    expect(run("trait A {}", commands)).not.toHaveProperty("advice");
  });
});

describe("a semicolon missing from other instructions", () => {
  const needs = (what: string) =>
    `line 1 needs a semicolon ${what}, so Rust knows where one instruction stops and the next one starts.`;

  it("says so after let at the end of the program", () => {
    expect(diagnostics("let n = 2")).toEqual([
      {
        code: null,
        message: "expected `;`, found `}`",
        plain: needs("at the end"),
        span: span(9, 9, 1),
        related: [],
      },
    ]);
  });

  it("names what comes next when the line is not a call", () => {
    const [diagnostic] = diagnostics("let n = 2 walk(n);");
    expect(diagnostic?.message).toBe(
      "expected one of `.`, `;`, `?`, `else`, or an operator, found `walk`",
    );
    expect(diagnostic?.plain).toBe(needs("before walk"));
  });

  it.each(["def f() {}", "func f() {}", "function f() {}"])("says how to write %s", (source) => {
    const [diagnostic] = diagnostics(source);
    expect(diagnostic?.plain).toBe(
      "in Rust, you make a function with fn. Line 1 uses another word.",
    );
  });

  it.each([
    "let a = true; let b = a and a;",
    "let a = true; let b = not a;",
    "var x = 1;",
    "mut x = 1;",
    "x++;",
    "if true then { walk(1); }",
  ])("does not guess what rustc says about %s", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });
});

describe("what a variable or a value gets wrong", () => {
  const first = (source: string) => diagnostics(source)[0];

  it("names a variable that does not exist, and a similar one", () => {
    expect(first("let tiles = 2;\nwalk(tilse);")?.plain).toBe(
      "there is no variable called tilse here. Did you mean tiles?",
    );
    expect(first("walk(n);")?.plain).toBe(
      "there is no variable called n here. Make it with let before you use it.",
    );
  });

  it.each([
    ["walk(true);", "walk needs tiles to be a u32, but this is true or false."],
    ["let done: bool = 1;", "done is declared as true or false, but this is a whole number."],
    ["if 1 {}", "the condition of an if must be true or false, but this is a whole number."],
    [
      "fn f() -> u32 {}",
      "f says it gives back a u32, but its last line gives nothing. Write the value on the last line, with no semicolon.",
    ],
    [
      "let n = if true { 1 } else { false };",
      "both parts of an if and else must give the same kind of value. One gives a whole number and the other true or false.",
    ],
    [
      "fn f(a: u32, b: bool) {}\nf(true, 1);",
      "f needs 2 values in its brackets: a and b. Check the kind of each value, and their order.",
    ],
    ["fn go(n: u32) {}\ngo();", "go needs 1 value in its brackets: n. You gave it none."],
    [
      "let a: i32 = 3000000000;",
      "3000000000 is too big for an i32. The largest i32 is 2147483647.",
    ],
  ])("explains %s", (source, plain) => {
    expect(first(source)?.plain).toBe(plain);
  });

  it("says what to do about a missing last value only where that is what is wrong", () => {
    const plains = diagnostics("fn f() -> u32 {\n  let done: bool = 1;\n}").map((d) => d.plain);
    expect(plains).toEqual([
      "done is declared as true or false, but this is a whole number.",
      "f says it gives back a u32, but its last line gives nothing. Write the value on the last line, with no semicolon.",
    ]);
  });
});

describe("what M2 does not cover yet", () => {
  it.each([
    "let x;",
    "let a: u64 = 1;",
    "for i in 0..3 { break i; }",
    "break;",
    "fn f() -> u32 { return; }",
    "if true { 1 };",
    "fn walk() {}",
    "let N = 1;",
    "let a = 1; a();",
    "fn f() {}\nlet a = f;",
    "let a = 1;\nfn f() -> u32 { a }",
    "{ fn f() {} }",
    "fn main() {}",
    // rustc says something here that we have not copied.
    "let c = 1\n* 2 }",
    "{ let c = 1\n* 2 }",
    "for i in 6..={}",
    // For rustc the range ends before "=", and what follows is a syntax error.
    "let mut x = 1;\nfor i in 0..x = 3 {}",
    "let mut x = 1;\nfor i in 0..x += 3 {}",
    "let mut x = 1;\nfor i in x = 0..3 {}",
    "for i in 0..4294967296 { walk(i); }",
    "for i in {4}..f(1) {}",
    "loop { while break {} }",
    "loop { while { continue; } {} }",
    // For rustc "name {" after return makes a struct, even in the test of an if or a while.
    "fn f() -> u32 { let k = 0; if return k {} 0 }",
    "fn f(a: u32) -> u32 { if return a {} 0 }",
    "fn f(a: bool) -> bool { if a == return a {} true }",
    "while return x {}",
    "if return y {}",
    "let x = 1;\nfor i in 0..return x {}",
    "let x = 1;\nif true {} else if return x {}",
    // As the fuzzer shrank them.
    "fn f()->u32{let k1=0;if return k1{}0}",
    "fn h(a:u32)->u32{if return a{}0}",
    "while return x{}",
    // The order of these two errors hangs on how rustc shares the code that leaves.
    "fn f(p: &u32, c: bool) -> &u32 { let a: u32 = 1; let y; if c { y = &a; } return y; }",
    // rustc reports one of these two loans, by how it shares the code that leaves.
    "fn f(p: &u32, c: bool) -> &u32 { let a: u32 = 1; let y; if c { y = p; } else { y = &a; } if c {\nreturn y; }\n&a }",
    // rustc blames one of the two returns by how it numbers its blocks.
    "fn f(p: &u32, q: u32, c: bool) -> &u32 { let t = &q;\nif !(q > 1) {\nreturn t; }\nt }",
    // What comes after a for may be numbered before what is inside it.
    "fn f(p: &u32, q: u32) -> &u32 { let t = &q;\nfor i in 0..2 { if i > 0 {\nreturn t; } }\nt }",
    "fn f(p: &u32, q: u32, c: bool) -> &u32 { let t = &q;\nfor i in 0..2 {}\nif c { walk(1);\nreturn t; }\nt }",
    // rustc drops what two returns leave behind in one place, after both of them.
    "fn f(p: &u32, c: bool) -> &u32 { let q = 1;\nlet mut r = p;\nloop {\nif !c { return r; }\nif !c { return r; }\nr = &q;\n}\n}",
    // rustc may put something before a & that is the value of an if, which ends the loan.
    "let mut b = pick_up();\nlet mut s;\nfor i in 0..2 { s = if 1 > 2 { &mut b } else { s }; }",
    "let mut b = pick_up();\nlet c = true;\nlet mut s;\nfor i in 0..2 { s = if c || c { &mut b } else { s }; }",
    // What comes after a loop left by a break may be numbered before what is after the break.
    "fn f(p: &u32, q: u32, c: bool) -> &u32 { let t = &q;\nloop {\nif c { break; }\nreturn t; }\nt }",
    // After two returns, rustc may speak of all the curly brackets that the body ends with.
    "fn f(p: &u32, q: u32, c: bool) -> &u32 {\nif c { return p; }\nif c { return k(p); }\n{\n&q\n}\n}\nfn k(a: &u32) -> &u32 { a }",
    // Where one reference is given back in two places, rustc blames one of them by how it
    // numbers its blocks.
    "fn f(p: &u32, q: u32, c: bool) -> &u32 { let t = &q;\nif c {\nreturn t; }\nt }",
    "fn h(a: &Crate) -> &Crate {\n  let x = pick_up();\n  let r = &x;\n  if true {\n    return r;\n  }\n  r\n}",
    "fn h(a: &u32, q: u32, c: bool) -> &u32 {\n  let t = &q;\n  if c {\n    return t;\n  }\n  t\n}",
    "fn h(a: &u32, q: u32, c: bool) -> &u32 {\n  let t = &q;\n  if c {\n    t\n  } else {\n    t\n  }\n}",
    "fn h(a: &u32, q: u32, c: bool) -> &u32 {\n  let t = &q;\n  if c {\n    walk(1);\n    return t;\n  }\n  t\n}",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet mut q = pick_up();\nlet mut r = p;\nwhile c {\nif c { return r; }\nr = &mut q;\n}\nr\n}\n",
    "fn f(p: &u32, c: bool) -> &u32 {\nlet x = 1;\nlet r = &x;\nif !c {\nreturn r;\n}\nr\n}",
    "fn f(p: &u32) -> &u32 {\nlet x = 1;\nlet r = &x;\nif !is_dark() {\nreturn r;\n}\nr\n}\nfn is_dark() -> bool { false }",
    "fn f(p: &u32, c: bool, d: bool) -> &u32 {\nlet x = 1;\nlet r = &x;\nif d { return p; }\nif !c {\nreturn r;\n}\nreturn r;\n}",
    "fn f(p: &u32, c: bool, d: bool) -> &u32 {\nlet x = 1;\nlet r = &x;\nif d { return p; }\nif !c {\nreturn r;\n}\n{ return r; }\n}",
    // The order of errors on one line hangs on how rustc shares the code that leaves.
    "fn f(p: &Crate, c: bool, d: bool, n: u32) -> &Crate {\nlet q = pick_up();\nlet mut t = pick_up();\nlet mut r = p;\nr = &q;\nlet s = &q;\nif !c { return s; }\nwhile c {\nloop {\nif !c { return s; }\nbreak;\n}\nr = &t;\n}\nr\n}",
    "fn f(p: &Crate, c: bool, d: bool, n: u32) -> &Crate {\nlet mut q = pick_up();\nlet mut t = pick_up();\nlet mut r = p;\nr = &q;\nlet s = &q;\nif c { return s; }\nif c && d {\nif !c { return p; }\n} else {\nr = &t;\n}\nr\n}",
    "fn f(p: &u32, c: bool) -> &u32 { let a: u32 = 1; let b: u32 = 2; let r = if c { &a } else { &b };\nif c { return p; }\nr }",
    "fn f(p: &u32, c: bool) -> &u32 { let r;\nif c { let a: u32 = 1; r = &a; } else { let b: u32 = 2; r = &b; }\nr }",
    "fn f(p: &Crate, a: Crate, b: Crate, c: bool) -> &Crate { let r = if c { &a } else { &b };\nr }",
    // A variable lent twice in loops, where rustc may come to an end of it before either &.
    "fn f(p: &mut Crate, c: bool, d: bool, n: u32) -> &mut Crate {\nlet mut q = pick_up();\nlet mut r = p;\nif !(1 > 2) {\nfor i in 0..2 {\nlet s = &mut q;\nif c && d { return s; }\n}\n}\nloop {\nwhile c {\nr = &mut q;\n}\nif c { break; }\n}\nreturn r;\n}",
    // Given back in two places, of which rustc blames one by the length of the ways there.
    "fn f(p: &u32, c: bool, d: bool) -> &u32 {\nlet x = 1;\nlet r = &x;\nif d { return p; }\nlet s = r;\nif c { return s; }\nr\n}",
    // After a return of more than a parameter, rustc may speak of more than the &.
    "fn f(p: &u32, c: bool, d: bool) -> &u32 {\nlet b: u32 = 3;\nlet e: u32 = 7;\nlet t = &b;\nif c { return p; }\nif d { return t; }\nif c { &e } else { p }\n}",
    "fn f(p: &u32, c: bool, d: bool) -> &u32 {\nlet x = 1;\nif c { return p; }\nif c { return view(p); }\nif d { return p; }\nif c { &x } else { p }\n}\nfn view(a: &u32) -> &u32 { a }",
    // Several & that are given back and linked, where rustc may say E0597 or take another order.
    "fn f(p: &Crate, c: bool, d: bool) -> &Crate {\nlet mut a = pick_up();\nlet mut e = pick_up();\nlet mut r = &e;\nlet mut s = r;\nlet mut t = &a;\nif c {\nlet mut z = pick_up();\ns = &z;\nt = if c { s } else { r };\n}\nif d { return s; }\nt = t;\nreturn r;\n}",
    "fn f(p: &mut Crate, c: bool, d: bool) -> &mut Crate {\nlet mut a = pick_up();\nlet mut r = &mut a;\nlet mut s = &mut a;\ns = r;\nif c { return r; }\nreturn s;\n}",
    "fn f(p: &Crate, c: bool) -> &Crate {\nlet a = pick_up();\nlet b = pick_up();\nlet r = &a;\nlet mut s = r;\ns = &b;\nif c { view(r) } else { s }\n}\nfn view(a: &Crate) -> &Crate { a }",
    "fn f(p: &Crate, c: bool) -> &Crate {\nlet a = pick_up();\nlet b = pick_up();\nlet r = &a;\nlet mut s = r;\nloop { s = &b; break; }\nif c { view(r) } else { s }\n}\nfn view(a: &Crate) -> &Crate { a }",
    // A &mut given back from inside brackets in a return, beside another return, where
    // rustc may say "reference to" for "value referencing", and mark a later line.
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet mut x = pick_up();\nif c { return p; }\nreturn { { &mut x } };\n}",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet mut x = pick_up();\nif c { return p; }\nreturn {\n{\n&mut x\n}\n};\n}",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet mut x = pick_up();\nif c { return p; }\nreturn if c { p } else { { &mut x } };\n}",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet mut x = pick_up();\nif c { return p; }\nif c { return { {\n&mut x\n} }; }\np\n}",
    "fn f(p: &mut u32, c: bool) -> &mut u32 {\nlet mut x: u32 = 1;\nif c { return p; }\nif c { return { {\n&mut x\n} }; }\np\n}",
    "fn f(p: &mut u32, c: bool) -> &mut u32 {\nlet mut x: u32 = 1;\nif c { return p; }\nreturn { { &mut x } };\n}",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet mut x = pick_up();\nreturn {\n{\nif c { return p; }\n&mut x\n}\n};\n}",
    // A reference from inner curly brackets that goes two ways, where rustc says E0597.
    "fn f(p: &u32) -> &u32 {\nlet mut s = p;\nlet t;\n{ let z = 1; s = &z; t = s; }\nshow(t);\ns\n}\nfn show(a: &u32) {}",
    // Another mistake with the variable that is given back.
    "fn f(p: &mut Crate) -> &mut Crate {\nlet mut a = pick_up();\nlet r = &mut a;\nlet s = &mut a;\nrepair(s);\nreturn r;\n}",
    // Another mistake with a variable that a reference links to what is given back.
    "fn h(a: &Crate) -> &Crate {\n  let x = pick_up();\n  let r = &x;\n  give(x);\n  r\n}",
    "fn h(a: &Crate, b: Crate) -> &Crate {\n  let r = &b;\n  give(b);\n  r\n}",
    "fn h(a: &Crate) -> &Crate {\n  let mut x = pick_up();\n  let r = &x;\n  x = pick_up();\n  r\n}",
    "fn h(a: &Crate) -> &Crate {\n  let mut x = pick_up();\n  let r = &x;\n  if true {\n    return r;\n  }\n  x = pick_up();\n  a\n}",
    "fn h(a: &u32) -> &u32 {\n  let mut x = 1;\n  let r = &x;\n  walk(0);\n  x = 2;\n  r\n}",
    "fn h(a: &u32) -> &u32 {\n  let mut x = 1;\n  let r = &x;\n  if true {\n    walk(0);\n  }\n  x = 2;\n  r\n}",
    "fn h(a: &u32) -> &u32 {\n  let mut x = 1;\n  let r = &x;\n  let n = 1 + 1;\n  x = 2;\n  r\n}",
    "fn h(a: &u32) -> &u32 {\n  let mut x = 1;\n  let r = &x;\n  loop {\n    break;\n  }\n  x = 2;\n  r\n}",
    "fn h(a: &Crate) -> &Crate {\n  let steps;\n  &steps\n}",
    "fn h(a: &Crate) -> &Crate {\n  let steps;\n  &mut steps\n}",
    "fn h(p: &Crate, q: Crate) -> &Crate {\n  give(q);\n  &q\n}",
    "fn f(p: &mut Crate) -> &mut Crate {\nlet mut q = pick_up();\nlet mut r = p;\nfor i in 0..2 {\nrepair(&mut q);\nr = &mut q;\n}\nr\n}",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet q = pick_up();\nlet mut r = p;\nfor i in 0..2 {\nr = &mut q;\n}\nif c { repair(&mut q); }\nr\n}\n",
    "fn f(p: &mut Crate, c: bool) -> &mut Crate {\nlet q = pick_up();\nlet mut r = p;\nrepair(&mut q);\nfor i in 0..2 {\nr = &mut q;\n}\nr\n}\n",
    // One & whose reference gets into the result in two places.
    "fn h(a: &Crate) -> &Crate {\n  let x = pick_up();\n  let r = &x;\n  let s = r;\n  if true {\n    return s;\n  }\n  r\n}",
    "fn f(p: &u32, c: bool) -> &u32 {\nlet x: u32 = 1;\nlet r = &x;\nif c { return r; } r\n}",
    // Two & that are given back, where one variable may hold both.
    "fn h(p: &Crate, q: Crate) -> &Crate {\n  let mut steps = &q;\n  {\n    let count = pick_up();\n    steps = &count;\n  }\n  steps\n}",
    "fn f(p: &Crate, q: Crate) -> &Crate {\nlet mut x: &Crate = &mut q;\nwhile true {\nx = &q;\n}\nx\n}",
    "fn f(p: &Crate, q: Crate) -> &Crate {\nlet x: &Crate = &mut q;\nwhile true {\nx = &q;\n}\nx\n}",
    "fn f(p: &u32, c: bool) -> &u32 {\nlet x: u32 = 1;\nlet y: u32 = 2;\nlet r = if c { &x } else { &y };\nr\n}",
    "fn f(p: &u32, c: bool) -> &u32 {\nif c { return p; }\nlet x: u32 = 1;\nlet y: u32 = 2;\nlet r = if c { &x } else { &y };\nr\n}",
  ])("%s", (source) => {
    const result = run(source, corpusCommands);
    expect(result.kind).toBe("unsupported");
  });
});

describe("as", () => {
  const u8 = { kind: "u8" } as const;
  const setRange = { name: "set_range", params: [{ name: "tiles", type: u8 }], result: unit };
  const args = (source: string) => {
    const result = run(source, [...commands, setRange]);
    return result.kind === "trace" ? result.events.flatMap((event) => event.args) : result;
  };
  it("keeps the lowest bits, as Rust does", () => {
    expect(args("let x: i32 = -1;\nwalk(x as u32);")).toEqual([4294967295]);
    expect(args("set_range(300u32 as u8);")).toEqual([44]);
    expect(args("let n = 3000000000u32 as i32;\nwalk((n as u8) as u32);")).toEqual([0]);
    expect(args("let n: u8 = 7;\nwalk(n as usize as u32 * 2);")).toEqual([14]);
  });
  it.each(["let b = true as u8;", "let n = 1 as bool;", "let b = 1 as u8 < 2;", "-0 as u32;"])(
    "%s is unsupported",
    (source) => expect(run(source, commands).kind).toBe("unsupported"),
  );
});

describe("arithmetic_overflow", () => {
  const u8 = { kind: "u8" } as const;
  const setRange = { name: "set_range", params: [{ name: "tiles", type: u8 }], result: unit };
  it("is rustc's lint on a sum of written numbers, in plain words", () => {
    const result = run("walk(1);\nlet range: u8 = 250 + 10;", [...commands, setRange]);
    expect(result).toMatchObject({
      kind: "error",
      diagnostics: [
        {
          code: "arithmetic_overflow",
          message: "this arithmetic operation will overflow",
          span: { start: 25, end: 33, line: 2 },
        },
      ],
    });
    if (result.kind === "error")
      expect(result.diagnostics[0]?.plain).toMatch(/too big or too small/);
  });
  it("says nothing of it in a body with a value of the wrong kind, as rustc", () => {
    const found = diagnostics("let r: u8 = 250 + 10;\nlet p: bool = 1;");
    expect(found.map(({ code, span }) => [code, span.line])).toEqual([["E0308", 2]]);
  });
  it("comes before a number written too big", () => {
    const result = run("let a: u8 = 300;\nlet b: u8 = 250 + 10;", commands);
    const codes = result.kind === "error" ? result.diagnostics.map(({ code }) => code) : [];
    expect(codes).toEqual(["arithmetic_overflow", "overflowing_literals"]);
  });
});

describe("a sum that Rust would stop at", () => {
  it.each([
    "let a: u32 = 0;\nwalk(a - 1);",
    // A sum of written numbers that a run may not reach, or alongside another error.
    "if false {\n  let r: u8 = 250 + 10;\n}",
    "walk(1);\nreturn;\nlet r: u8 = 250 + 10;",
    "while true {}\nlet r: u8 = 250 + 10;",
    "for i in 0..3 {\n  let r: u8 = 250 + 10;\n}",
    "let r: u8 = 300 + 10;",
    "fn f(a: u32) -> u32 {\n  a\n}\nwalk(f(return) + (4294967295 + 1));",
    "let a = 2147483647;\nlet b = a + 1;",
    "let a = - -2147483648;",
    "walk(1 / 0);",
    "let mut n = 0;\nwalk(1 % n);",
    "if false { walk(1 / 0); }",
    "fn unused(a: u32) -> u32 { a / 0 }",
    // Only one part of these ifs leads on, and rustc may not know which part runs.
    "let mut n: u32 = if if !true { false } else { false } { 0 } else { return };\nn -= 6;",
    "fn f(a: bool) { let n: u32 = if a { 0 } else { return };\nwalk(n - 1); }",
    "let c = !true;\nlet n: u32 = if c { 0 } else { loop {} };\nwalk(n - 1);",
    "let c = !true;\nlet n: u32 = if c { 0 } else { { return; } };\nwalk(n - 1);",
    "let c = !true;\nlet n: u32 = if c { 0 } else if c { return } else { return };\nwalk(n - 1);",
    "let c = !true;\nlet mut n: u32 = 5;\nif c { n = 0; } else { return; }\nwalk(n - 1);",
    "let c = !true;\nloop { let n: u32 = if c { 0 } else { break };\nwalk(n - 1); }",
    "let c = !true;\nfor i in 0..3 { let n: u32 = if c { 0 } else { continue };\nwalk(n - 1); }",
    "let mut n=if if!true{false}else{false}{0}else{return};n-=6;fn f(n:u32)->i32{0}for i4 in 0..if false{0}else{f(n)}{}",
    // A break that cannot be reached says nothing about what a loop leaves behind.
    "fn g() { let mut n: u32 = 0;\nloop { break; n = 1; break; }\nwalk(n - 1); }",
    "fn g() { let mut n: u32 = 0;\nloop { n = 5; break; n = 1; break; }\nwalk(10 / (n - 5)); }",
    // These loops never go round, so rustc knows what n holds in them.
    "fn g(c: bool) { let mut n: u32 = 0;\nloop { walk(n - 1); if c { n = 1; break; } else { return; } } }",
    "fn g() { let mut n: u32 = 0;\nloop { walk(n - 1); n = 1; { break; } } }",
    "fn g() { let mut n: u32 = 0;\nloop { walk(n - 1); n = 1; return; continue; } }",
    "fn g() { let mut n: u32 = 0;\nloop { walk(n - 1); n = 1; walk(return); } }",
    "walk(5000000000 - 1);",
    "let mut x = 5;\nwalk(10 / (x - 5));\nx = 1;",
    "let mut x = 1;\n{ x = 5; }\nwalk(10 / (x - 5));",
    "let mut x = 1;\nloop { x = 5; break; }\nwalk(10 / (x - 5));",
    "let mut x = 1;\nif true { x = 5; }\nwalk(10 / (x - 5));",
    // Only the run finds these.
    "fn f() -> u32 { 0 }\nwalk(10 / f());",
    "fn f() -> u32 { 4294967295 }\nwalk(f() + 1);",
    "let mut n: u32 = 3;\nloop { n -= 1; }",
  ])("%s is unsupported", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });

  it("says what went wrong, and where", () => {
    expect(run("let a: u32 = 0;\nwalk(a - 1);", commands)).toEqual({
      kind: "unsupported",
      span: span(21, 26, 2),
      what: "a number outside what a u32 can hold",
      advice: "A u32 holds whole numbers from 0 to 4294967295.",
    });
  });
});

// Changes to n that no run can reach. rustc drops them, so it still knows that n is 0.
describe("a change that can never run", () => {
  it.each([
    "for i in 0..3 { continue; n = 1; }\nwalk(n - 1);",
    "while c { break; n = 1; }\nwalk(n - 1);",
    "while c { loop {} n = 1; }\nwalk(n - 1);",
    "while c { if c { break; n = 1; } }\nwalk(n - 1);",
    "for i in 0..3 { walk(n - 1); if c { break; n = 1; } }",
    "while c { walk(n - 1); if c { return; n = 1; } }",
    "loop { walk(n - 1); if c { break; n = 1; } }",
    "loop { if c { break; n = 1; } }\nwalk(n - 1);",
    "loop { walk(n - 1); if c { break; } continue; n = 1; }",
    "loop { (break) || { n = 1; break }; }\nwalk(n - 1);",
    "loop { (break) && { n = 1; break }; }\nwalk(n - 1);",
    "loop { let a = (break) || { n = 1; break }; }\nwalk(n - 1);",
    "while c { for i in 0..3 { continue; n = 1; } }\nwalk(n - 1);",
    "for i in 0..3 { loop { break; n = 1; } }\nwalk(n - 1);",
    "while c { loop {} while c { n = 1; } }\nwalk(n - 1);",
    "while c { loop { continue; n = 1; } }\nwalk(n - 1);",
    "for i in 0..3 { n = continue; }\nwalk(n - 1);",
    "while c { loop { if c {} } n = 1; }\nwalk(n - 1);",
    "while c { loop { for i in 0..3 { break; } } n = 1; }\nwalk(n - 1);",
  ])("%s does not hide a value from us", (body) => {
    const source = `fn g(c: bool) { let mut n: u32 = 0;\n${body} }`;
    expect(run(source, commands).kind).toBe("unsupported");
  });

  it.each([
    "while c { if true { return; } n = 1; }\nwalk(n + 1);",
    "loop { walk(n); n = 1; if c { continue; } return; }",
    "return; walk(n);",
  ])("%s still runs, as every change and jump in it can happen", (body) => {
    const source = `fn g(c: bool) { let mut n: u32 = 0;\n${body} }`;
    expect(run(source, commands).kind).toBe("trace");
  });
  // As the fuzzer shrank them.
  it.each([
    "fn trap(c:bool){let mut z=0;while!c{(break)&&{z=0;true};}walk(z-1)}",
    "fn trap(c:bool){let mut z=0;while c{for i in 0..(continue){}z=0}walk(z-1)}",
  ])("%s is unsupported", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });
});

describe("very deep code", () => {
  it.each([
    ["open brackets", "(".repeat(1000)],
    ["brackets", "(".repeat(1000) + "1" + ")".repeat(1000) + ";"],
    ["blocks", "{".repeat(5000) + "}".repeat(5000)],
    ["signs", "let a = " + "!".repeat(10000) + "true;"],
    ["a long sum", "let a = " + "1 + ".repeat(10000) + "1;"],
    ["else ifs", "if true {}" + " else if true {}".repeat(5000)],
    ["assignments", "let mut a = ();\n" + "a = ".repeat(5000) + "();"],
    ["returns", "return ".repeat(5000) + ";"],
    ["borrows", "let a: " + "&".repeat(5000) + "u32;"],
    ["borrows apart", "let a: " + "& ".repeat(100000) + "u32;"],
    // The test of an if or a while, and the ends of a range, also nest.
    ["ifs", "if ".repeat(1000)],
    ["whiles", "while ".repeat(100000)],
    ["fors", "for a in ".repeat(100000)],
    ["range ends", "for a in 0..".repeat(100000)],
    ["ifs in sums", "let x = " + "1 + if ".repeat(5000)],
    ["ifs after signs", "if -".repeat(100000)],
    ["ifs after comparisons", "if 1 == ".repeat(100000)],
    ["ifs in returns", "return if ".repeat(100000)],
    ["ifs in let values", "let x = if ".repeat(100000)],
    ["ifs in assignments", "a = if ".repeat(100000)],
    ["whiles in brackets", "while (".repeat(100000) + ")".repeat(100000)],
    ["ifs in calls", "walk(if ".repeat(100000) + ")".repeat(100000)],
    ["ifs in blocks", "if { ".repeat(100000) + "}".repeat(100000)],
    ["calls", "walk(".repeat(100000) + ")".repeat(100000)],
    ["loop bodies", "loop { ".repeat(100000) + "}".repeat(100000)],
    ["while bodies", "while true { ".repeat(100000) + "}".repeat(100000)],
  ])("gives unsupported for %s, and does not crash", (_, source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });

  it("copes with a long program that is not deep", () => {
    expect(trace("let a = 1;\nif a > 0 {}\n".repeat(5000)).stopped).toBe("tickLimit");
  });
});

describe("how long checking takes", () => {
  const nest = (levels: number, start: string, wrap: (inner: string) => string): string =>
    Array.from({ length: levels }).reduce<string>(wrap, start);
  const milliseconds = (source: string) => {
    const before = performance.now();
    run(source, corpusCommands);
    return performance.now() - before;
  };

  it.each([
    [
      "whiles in the tests of whiles",
      `while ${nest(22, "true", (test) => `{ while ${test} { break; } true }`)} { break; }`,
    ],
    [
      "loops in the tests of ifs",
      `if ${nest(22, "true", (test) => `{ loop { if ${test} { break; } } true }`)} {}`,
    ],
    [
      "fors in the ends of ranges",
      `for i in 0..${nest(22, "1", (end) => `({ for i in 0..${end} {} 1 })`)} {}`,
    ],
    ["whiles in whiles", nest(40, "", (body) => `while true { ${body} break; }`)],
    ["loops in loops", nest(40, "", (body) => `loop { ${body} break; }`)],
    ["fors in fors", nest(40, "", (body) => `for i in 0..1 { ${body} }`)],
  ])("does not double with each level of %s", (_, source) => {
    expect(run(source, corpusCommands).kind).toBe("trace");
    expect(milliseconds(source)).toBeLessThan(500);
  });

  // Each of these once took time that grew with the square of the length.
  const lines = (count: number, line: (index: number) => string) =>
    Array.from({ length: count }, (_, index) => line(index)).join("\n");

  const given = "let a = pick_up();\ngive(a);\n";

  it.each([
    ["uses in branches of a value given away", given + lines(4000, () => "if true { scan(&a); }")],
    [
      "uses in a loop of a value given away later in it",
      "let a = pick_up();\nloop {\n" + lines(4000, () => "if true { scan(&a); }") + "\ngive(a);\n}",
    ],
    ["uses one after another of a value given away", given + lines(4000, () => "scan(&a);")],
    ["moves in branches", given + lines(4000, () => "if true { give(a); }")],
    [
      "uses of a value that has none yet",
      "let a: u32;\n" + lines(4000, () => "if true { walk(a); }") + "\na = 1;",
    ],
    [
      "values given away, each used much later",
      lines(1000, (i) => `let a${i} = pick_up();\ngive(a${i});`) +
        "\n" +
        lines(1000, (i) => `scan(&a${i});\nscan(&a${i});`),
    ],
    [
      "references, each used much later",
      "let c = pick_up();\n" +
        lines(4000, (i) => `let r${i} = &c;`) +
        "\n" +
        lines(4000, (i) => `scan(r${i});`),
    ],
    [
      "changes while a value is lent",
      "let mut c = pick_up();\nlet r = &c;\n" + lines(8000, () => "repair(&mut c);") + "\nscan(r);",
    ],
    [
      "references passed on from one to the next",
      "let c = pick_up();\nlet r0 = &c;\n" +
        lines(16000, (i) => `let r${i + 1} = r${i};`) +
        "\nscan(r16000);\nscan(&c);",
    ],
    [
      "returns after many variables",
      "fn f() -> u32 {\n" +
        lines(4000, (i) => `let x${i} = 1;\nif true { return x${i}; }`) +
        "\n0 }",
    ],
    [
      "values lent to what a function gives back",
      "fn f(a: &Crate) -> &Crate {\n" +
        lines(1000, (i) => `let x${i} = pick_up(); let r = &x${i};\nif true { return r; }`) +
        "\na }",
    ],
  ])(
    "copes with many %s",
    (_, source) => {
      expect(["trace", "error", "unsupported"]).toContain(run(source, corpusCommands).kind);
      expect(milliseconds(source)).toBeLessThan(3000);
    },
    30_000,
  );

  // How often a run asks the graph of its blocks about one of them. This counts the work of
  // walking it and, unlike the time that takes, is the same on every machine.
  const looks = (source: string): number => {
    type Ask = (this: Flow, ...blocks: number[]) => unknown;
    const flow = Flow.prototype as unknown as Record<string, Ask>;
    const real = ["next", "previous", "points", "blockDominates"].map(
      (name) => [name, flow[name] as Ask] as const,
    );
    let count = 0;
    for (const [name, ask] of real) {
      flow[name] = function (...blocks) {
        count += 1;
        return ask.apply(this, blocks);
      };
    }
    try {
      expect(run(source, corpusCommands).kind).toBe("error");
    } finally {
      for (const [name, ask] of real) flow[name] = ask;
    }
    return count;
  };

  // Eight times the length asks about eight times as often if the work grows with the
  // length, and sixty-four times as often if it grows with the square of it.
  it.each([
    [
      "uses in branches of a value given away",
      500,
      (n: number) => given + lines(n, () => "if true { scan(&a); }"),
    ],
    [
      "uses in a loop of a value given away later in it",
      500,
      (n: number) =>
        "let a = pick_up();\nloop {\n" + lines(n, () => "if true { scan(&a); }") + "\ngive(a);\n}",
    ],
    [
      "values given away, each used much later",
      250,
      (n: number) =>
        lines(n, (i) => `let a${i} = pick_up();\ngive(a${i});`) +
        "\n" +
        lines(n, (i) => `scan(&a${i});`),
    ],
    [
      "values used in a loop, each given away later in it",
      100,
      (n: number) =>
        lines(n, (i) => `let a${i} = pick_up();`) +
        "\nloop {\n" +
        lines(n, (i) => `scan(&a${i});`) +
        "\n" +
        lines(n, (i) => `give(a${i});`) +
        "\n}",
    ],
    [
      "values that have none yet",
      250,
      (n: number) => lines(n, (i) => `let a${i}: u32;\nwalk(a${i});`),
    ],
    [
      "places that give a value, none with a way to where it is used",
      500,
      (n: number) =>
        "let mut a: u32;\nif true { walk(a); } else {\n" +
        lines(n, () => "if true { a = 1; }") +
        "\n}",
    ],
    [
      "places that give a value in a loop, none with a way to where it is used",
      500,
      (n: number) =>
        "let mut a: u32;\nif true { walk(a); } else {\nloop {\n" +
        lines(n, () => "a = 1; walk(1);") +
        "\n} }",
    ],
    [
      "variables, each used on one way and given a value on the other",
      125,
      (n: number) =>
        lines(n, (i) => `let a${i}: u32;\nif true { walk(a${i}); } else { a${i} = 1; }`),
    ],
    [
      "uses after a long if that gives the value away early on",
      125,
      (n: number) =>
        "let a = pick_up();\nif true { give(a);\n" +
        lines(n, () => "if true { walk(1); }") +
        "\n}\n" +
        lines(n, () => "if true { scan(&a); }"),
    ],
  ])(
    "walks the graph about in line with the length, for %s",
    (_, count, program) => {
      const short = looks(program(count));
      expect(short).toBeGreaterThan(0);
      expect(looks(program(8 * count))).toBeLessThan(16 * short);
    },
    60_000,
  );

  // Longer than any player writes. Refusing these would pass the tests above.
  const block = (i: number) =>
    `let mut c${i} = pick_up();\nlet r${i} = &c${i};\nscan(r${i});\nrepair(&mut c${i});\n` +
    `for j in 0..2 { if j > 0 { scan(&c${i}); } else { repair(&mut c${i}); } }\ngive(c${i});`;
  it.each([
    ["values lent and given away", lines(150, block), "trace"],
    ["values lent, with a mistake at the end", lines(150, block) + "\nscan(&c0);", "error"],
    [
      "functions that give back a reference",
      lines(150, (i) => `fn f${i}(a: &Crate, n: u32) -> &Crate { if n > 1 { return a; } a }`) +
        "\nlet c = pick_up();\n" +
        lines(150, (i) => `scan(f${i}(&c, ${i}));`),
      "trace",
    ],
    [
      "references in one variable, one after another",
      "let c = pick_up();\nlet d = pick_up();\nlet mut r = &c;\n" +
        lines(100, () => "scan(r);\nr = &d;\nscan(r);\nr = &c;"),
      "trace",
    ],
  ])("judges a long program of %s", (_, source, kind) => {
    expect(run(source, corpusCommands).kind).toBe(kind);
    expect(milliseconds(source)).toBeLessThan(2000);
  });

  it.each([
    ["sums of one variable", "let a = 1;\n" + lines(20000, () => "let b = a + 1;")],
    ["a chain of variables", "let a0 = 1;\n" + lines(20000, (i) => `let a${i + 1} = a${i} + 1;`)],
    ["changes to one variable", "let mut a = 1;\n" + lines(20000, () => "a = a + 1;")],
  ])("copes with a long run of %s", (_, source) => {
    expect(milliseconds(source)).toBeLessThan(2000);
  });
});

describe("an if that ends a block and settles the block's own kind", () => {
  // rustc then reports a part of the if, by rules we have not copied. The fuzzer found the
  // first one, with seed 507. rustc puts its second E0308 on the else, on line 2.
  it.each([
    "let count;count={if 0{let b:i32=count\n}else{}}",
    "let count;count={if true{let b:i32=count;\n}else{}};",
    "let count;count={if true{count = 1;\n}else{\n}};",
    "let n;\nn = {if true {\n    n = 1;\n    false\n} else {\n    true\n}};",
  ])("%j is unsupported", (source) => {
    expect(run(source, corpusCommands).kind).toBe("unsupported");
  });

  it("still judges an if with no block round it", () => {
    const result = run("let count;count=if true{let b:i32=count;\n}else{};", corpusCommands);
    expect(result.kind === "error" && result.diagnostics.map((d) => d.span.line)).toEqual([1]);
  });
});
