import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { commands as corpusCommands } from "../../lang-corpus/commands";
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
    expect(corpusCommands.slice(3).map(rustSignature)).toEqual([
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
        { tick: 1, command: "walk", args: [2], result: null, span: span(0, 7, 1) },
        { tick: 2, command: "turn_left", args: [], result: null, span: span(9, 20, 2) },
        { tick: 3, command: "walk", args: [6], result: null, span: span(22, 29, 3) },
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

  it("finishes an empty program with no ticks", () => {
    expect(run("", commands)).toEqual({ kind: "trace", events: [], stopped: "finished" });
  });
});

const semicolon =
  "Line 1 needs a semicolon at the end, so Rust knows where one instruction stops and the next one starts.";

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
          "Line 1 needs a semicolon after the call to walk, so Rust knows where one instruction stops and the next one starts.",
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
  // rustc also reports the earlier name or count. We leave it out on purpose: we do
  // not read past the keyword, and what follows could define that name.
  it.each([
    ["an unknown name", "jump();\nwalk(1)\nlet x = 1;"],
    ["a wrong count", "walk();\nwalk(1)\nlet x = 1;"],
  ])("reports only the syntax error, not %s before it", (_, source) => {
    expect(diagnostics(source).map((d) => [d.code, d.span.line])).toEqual([[null, 2]]);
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
        plain: "There is no function called turnleft. Did you mean turn_left?",
        span: span(0, 8, 1),
        related: [],
      },
    ]);
  });

  it("lists the commands when nothing is similar", () => {
    const [diagnostic] = diagnostics("walk(1);\njump();");
    expect(diagnostic?.plain).toBe(
      "There is no function called jump. In this step you can use walk, turn_left and turn_right.",
    );
    expect(diagnostic?.span).toEqual(span(9, 13, 2));
  });

  it("uses rustc's longer message for a capital letter", () => {
    const [diagnostic] = diagnostics("Walk(1);");
    expect(diagnostic?.message).toBe(
      "cannot find function, tuple struct or tuple variant `Walk` in this scope",
    );
    expect(diagnostic?.plain).toBe("There is no function called Walk. Did you mean walk?");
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
    "drop(3);",
    "main();",
    "walk(-1);",
    "walk(1.5);",
    'walk("a");',
    "let x = 1;",
    "walk(3); } fn f() {",
    'println!("hi");',
    "Some(3);",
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
    ["a nested call", "walk(walk(1));"],
    ["a boolean", "walk(true);"],
    ["a letter outside ASCII", "wálk(1);"],
    ["a call of a call", "walk(1)(2);"],
    ["a cast on the next line", "walk(1)\nas u32;"],
    ["a minus on the next line", "walk(1)\n-1;"],
    ["a number on its own", "walk(1)\n5;"],
    ["else on the next line", "walk(1)\nelse {}"],
    ["a string after a missing semicolon", 'walk(1)\nlet x = "a;'],
    ["an open brace after a missing semicolon", "walk(1)\nif true {"],
    ["a cast after a call", "walk(1) as u32;"],
    ["a decimal without brackets", "walk 1.5;"],
    ["a name with no brackets", "jump 3;"],
  ])("%s", (_, source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });

  it("says what it does not know, and where", () => {
    expect(run("walk(1);\nwalk(-1);", commands)).toEqual({
      kind: "unsupported",
      span: span(14, 15, 2),
      what: "a negative number",
    });
    expect(run('walk("a");', commands)).toMatchObject({ what: "text in quotes" });
    expect(run("let x = 1;", commands)).toMatchObject({ what: "the keyword let" });
  });

  it("adds advice only when there is some", () => {
    expect(run("# go", commands)).toEqual({
      kind: "unsupported",
      span: span(0, 1, 1),
      what: "the character #",
      advice: "In Rust, a comment starts with //.",
    });
    expect(run("let x = 1;", commands)).not.toHaveProperty("advice");
  });
});
