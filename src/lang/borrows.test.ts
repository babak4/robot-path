import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { run } from "./index";

function diagnostics(...lines: string[]) {
  const result = run(lines.join("\n"), commands);
  if (result.kind !== "error") throw new Error(`Expected errors, not ${result.kind}.`);
  return result.diagnostics;
}

// The first error, with the text that it and each related place mark.
function marked(...lines: string[]) {
  const source = lines.join("\n");
  const [found] = diagnostics(...lines);
  if (!found) throw new Error("No error.");
  const text = ({ start, end }: { start: number; end: number }) => source.slice(start, end);
  return {
    code: found.code,
    message: found.message,
    plain: found.plain,
    at: [text(found.span), found.span.line],
    related: found.related.map(({ span, label }) => [label, text(span), span.line]),
  };
}

const lamp = "let mut lamp = pick_up();";

describe("lamp lent out while it is still being looked at", () => {
  it("says who is looking, where lamp is used again and what cannot be done", () => {
    expect(marked(lamp, "let reader = &lamp;", "repair(&mut lamp);", "", "scan(reader);")).toEqual({
      code: "E0502",
      message: "cannot borrow `lamp` as mutable because it is also borrowed as immutable",
      plain:
        "reader is still looking at lamp, and is used again on line 5. " +
        "So lamp cannot be lent out for changes on line 3.",
      at: ["&mut lamp", 3],
      related: [
        ["`lamp` is borrowed here", "&lamp", 2],
        ["borrow later used here", "reader", 5],
      ],
    });
  });

  it("is content when the loan ends first", () => {
    const source = [lamp, "let reader = &lamp;", "scan(reader);", "repair(&mut lamp);"];
    expect(run(source.join("\n"), commands).kind).toBe("trace");
  });

  it("says when the next use is the next time round a loop", () => {
    const [found] = diagnostics(
      lamp,
      "let mut reader = &lamp;",
      "for i in 0..3 {",
      "  scan(reader);",
      "  repair(&mut lamp);",
      "}",
    );
    expect(found?.plain).toBe(
      "reader is still looking at lamp, and is used again the next time round the loop, " +
        "on line 4. So lamp cannot be lent out for changes on line 5.",
    );
  });
});

describe("the other clashes", () => {
  it.each([
    [
      "E0499",
      ["let first = &mut lamp;", "let second = &mut lamp;", "repair(first);"],
      "cannot borrow `lamp` as mutable more than once at a time",
      "first is still changing lamp, and is used again on line 4. " +
        "So lamp cannot be lent out for changes a second time on line 3.",
    ],
    [
      "E0502",
      ["let fixer = &mut lamp;", "scan(&lamp);", "repair(fixer);"],
      "cannot borrow `lamp` as immutable because it is also borrowed as mutable",
      "fixer is still changing lamp, and is used again on line 4. " +
        "So lamp cannot be lent out to be looked at on line 3.",
    ],
    [
      "E0505",
      ["let reader = &lamp;", "give(lamp);", "scan(reader);"],
      "cannot move out of `lamp` because it is borrowed",
      "reader is still looking at lamp, and is used again on line 4. " +
        "So lamp cannot be given away on line 3.",
    ],
    [
      "E0506",
      ["let reader = &lamp;", "lamp = pick_up();", "scan(reader);"],
      "cannot assign to `lamp` because it is borrowed",
      "reader is still looking at lamp, and is used again on line 4. " +
        "So lamp cannot be given a new value on line 3.",
    ],
  ])("words %s", (code, lines, message, plain) => {
    expect(diagnostics(lamp, ...lines)).toMatchObject([{ code, message, plain }]);
  });

  it("words E0503, for a number read while it is lent for changes", () => {
    expect(
      diagnostics(
        "let mut n = 1u32;",
        "let changer = &mut n;",
        "walk(n);",
        "change(changer);",
        "fn change(a: &mut u32) {}",
      ),
    ).toMatchObject([
      {
        code: "E0503",
        message: "cannot use `n` because it was mutably borrowed",
        plain:
          "changer is still changing n, and is used again on line 4. So n cannot be used on line 3.",
      },
    ]);
  });

  it("names the call that a value is already lent to", () => {
    const both = "fn both(a: &mut Crate, b: &mut Crate) {}";
    expect(marked(lamp, "both(&mut lamp, &mut lamp);", both)).toMatchObject({
      plain:
        "lamp is already lent to both, which has not run yet. " +
        "So lamp cannot be lent out for changes a second time on line 2.",
      related: [
        ["`lamp` is borrowed here", "&mut lamp", 2],
        ["borrow later used here", "both(&mut lamp, &mut lamp)", 2],
      ],
    });
  });

  it("speaks of what a reference refers to when it is the reference that is lent on", () => {
    expect(
      marked(
        lamp,
        "let fixer = &mut lamp;",
        "both(fixer, fixer);",
        "fn both(a: &mut Crate, b: &mut Crate) {}",
      ),
    ).toMatchObject({
      message: "cannot borrow `*fixer` as mutable more than once at a time",
      plain:
        "fixer is already lent to both, which has not run yet. " +
        "So what fixer refers to cannot be lent out for changes a second time on line 3.",
    });
  });
});

describe("a reference to a value that is gone", () => {
  it("marks the & and the closing bracket", () => {
    expect(
      marked("let reader;", "{", "  let lamp = pick_up();", "  reader = &lamp; }", "scan(reader);"),
    ).toEqual({
      code: "E0597",
      message: "`lamp` does not live long enough",
      plain:
        "lamp is gone when its curly brackets end, but reader still borrows it. " +
        "reader is used again on line 5. Make lamp outside those brackets.",
      at: ["&lamp", 4],
      related: [
        [
          "`lamp` dropped here while still borrowed",
          "{\n  let lamp = pick_up();\n  reader = &lamp; }",
          2,
        ],
        ["borrow later used here", "reader", 5],
      ],
    });
  });

  it("does not ask for the number of a for to be made somewhere else", () => {
    const [found] = diagnostics(
      "let n = 0;",
      "let mut reader = &n;",
      "for turn in 0..3 {",
      "  reader = &turn;",
      "}",
      "show(reader);",
      "fn show(a: &u32) {}",
    );
    expect(found?.plain).toBe(
      "turn is gone at the end of each turn of the for, but reader still borrows it. " +
        "reader is used again on line 6. Keep the value itself, not a reference to it.",
    );
  });

  it("names the call when the reference has no name", () => {
    const [found] = diagnostics(
      "take({ let lamp = pick_up(); &lamp }, 1);",
      "fn take(a: &Crate, n: u32) {}",
    );
    expect(found?.plain).toBe(
      "lamp is gone when its curly brackets end, but it is still lent to take, " +
        "which has not run yet. Make lamp outside those brackets.",
    );
  });

  it("says that a function cannot give back a reference to its own value", () => {
    expect(
      marked(
        "fn find(a: &Crate) -> &Crate {",
        "  let lamp = pick_up();",
        "  let reader = &lamp;",
        "  reader",
        "}",
      ),
    ).toEqual({
      code: "E0515",
      message: "cannot return value referencing local variable `lamp`",
      plain:
        "lamp is made inside this function, so it is gone when the function ends. " +
        "The function cannot give back a reference to it on line 4. Give back the value itself.",
      at: ["reader", 4],
      related: [["`lamp` is borrowed here", "&lamp", 3]],
    });
  });

  it("says the same of a parameter", () => {
    expect(
      marked("fn find(a: &Crate, lamp: Crate) -> &Crate {", "  return &lamp;", "}"),
    ).toMatchObject({
      message: "cannot return reference to function parameter `lamp`",
      plain:
        "lamp belongs to this function, so it is gone when the function ends. " +
        "The function cannot give back a reference to it on line 2. Give back the value itself.",
      at: ["&lamp", 2],
    });
  });

  it("says why a value stays lent in a function that gives the reference back", () => {
    const [first] = diagnostics(
      "fn find(a: &mut Crate) -> &Crate {",
      "  let reader: &Crate = a;",
      "  if true {",
      "    return reader;",
      "  }",
      "  repair(a);",
      "  a",
      "}",
    );
    expect(first?.plain).toBe(
      "a stays lent until this function ends, because the function gives back " +
        "a reference to it. So what a refers to cannot be lent out for changes on line 6.",
    );
  });
});

describe("a reference result with nothing to borrow from", () => {
  it("marks the & when no reference goes in", () => {
    expect(marked("fn make(n: u32) -> &Crate {", "  loop {}", "}")).toEqual({
      code: "E0106",
      message: "missing lifetime specifier",
      plain:
        "make gives back a reference, but no reference goes into its brackets. So Rust " +
        "cannot tell what the result borrows from. Give back the value itself, without &.",
      at: ["&", 1],
      related: [],
    });
  });

  it("shows each reference when two go in", () => {
    expect(marked("fn pick(a: &Crate, b: &mut Crate) -> &Crate {", "  a", "}")).toEqual({
      code: "E0106",
      message: "missing lifetime specifier",
      plain:
        "pick gives back a reference, but 2 references go into its brackets. So Rust " +
        "cannot tell which one the result borrows from. Name a lifetime, such as 'a, and write it on each & that the result may borrow from: fn pick<'a>(...).",
      at: ["&", 1],
      related: [
        ["a reference goes in", "&Crate", 1],
        ["a reference goes in", "&mut Crate", 1],
      ],
    });
  });
});

describe("errors of several kinds", () => {
  it("are given in the order they are written", () => {
    const found = diagnostics(
      lamp,
      "let reader = &lamp;",
      "give(lamp);",
      "scan(reader);",
      "scan(&lamp);",
    );
    expect(found.map(({ code, span }) => [code, span.line])).toEqual([
      ["E0505", 3],
      ["E0382", 5],
    ]);
  });
});
