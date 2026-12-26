import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "./index";

// What the fuzzer found when M6 was closed. See docs/decisions/M6.md, F1 and up.
const judge = (source: string) => run(source, commands, { cloneable });

function messages(source: string) {
  const result = judge(source);
  if (result.kind !== "error") throw new Error(`expected errors, got ${JSON.stringify(result)}`);
  return result.diagnostics.map((d) => d.message);
}

const starts = "expected one of `!`, `(`, `.`, `::`, `;`, `<`, `?`";

describe("no ; after the type that follows as (F1)", () => {
  it.each([
    ["0 as u32 0", `${starts}, or \`}\`, found \`0\``],
    ["let x = 0 as u32 0", `${starts}, or \`else\`, found \`0\``],
    ["return 0 as u32 0", `${starts}, \`}\`, or an operator, found \`0\``],
    ["let x = return 1 as u32 0", `${starts}, \`else\`, or an operator, found \`0\``],
  ])("lists what rustc lists: %j", (source, message) => {
    expect(messages(source)).toEqual([message]);
  });

  it.each(["0 as u32 !", "let a = 1;\nlet b = a as u32\n!true;"])(
    "is unsupported before a !, which rustc reads as a macro: %j",
    (source) => {
      expect(judge(source).kind).toBe("unsupported");
    },
  );
});

describe("a - before an unsigned number keeps its type (F2)", () => {
  const no = "cannot apply unary operator `-` to type `u32`";

  it.each([
    "let a: u32 = -0;\nwhile a {}",
    "let a = -1u32;\nlet b: bool = a;",
    "fn f(x: u32) { -x }",
  ])("so what comes later is still judged: %j", (source) => {
    expect(messages(source)).toEqual([no, "mismatched types"]);
  });
});

describe("return in the main program with something to do (F3)", () => {
  const walks = (source: string) => {
    const result = judge(source);
    if (result.kind !== "trace") throw new Error(`expected a trace, got ${result.kind}`);
    return result.events.flatMap((e) => (e.command === "walk" ? [e.args[0]] : []));
  };

  it.each([
    "return walk(1);\nwalk(2);",
    "return\nwalk(1)",
    "if true { return walk(1) }\nwalk(2);",
    "if if true { return walk(1) } else { false } {}",
  ])("does it, and then stops: %j", (source) => {
    expect(walks(source)).toEqual([1]);
  });
});

describe("a while after a sign that its left side does not have (F4)", () => {
  it.each([
    "let b = ();\nb -= while true {};",
    "let b = String::new();\nb += while false {};",
    "let c = true + while true {};",
    "let c = take_map() == while true {};",
    "let b = ();\nb -= { let x = while true {}; };",
  ])("is unsupported, as rustc then adds an error of its own: %j", (source) => {
    expect(judge(source).kind).toBe("unsupported");
  });

  it("is judged when the left side is a number", () => {
    expect(messages("let c = 1 + while true {};")).toEqual(["cannot add `()` to `{integer}`"]);
  });
});

describe("the name of a command's type where a value goes (F5)", () => {
  // To rustc the stand-in for Map is a value of its own, so none of these is E0423.
  it.each([
    "Map",
    "let a = Map;",
    "walk(Map);",
    "Map = 1;",
    "Map.clone();",
    "fn copied() -> Map { Map }",
    "Map();",
    "Crate(1);",
  ])("is unsupported: %j", (source) => {
    expect(judge(source).kind).toBe("unsupported");
  });
});

describe("a variable that would hold a part of a list, or a str (F6)", () => {
  it.each([
    "let x;\ntail(&x);\nfn tail(q: &[u32]) {}",
    "let x;\nsend(&x);",
    "let x;\nsend(&x);\nx = 1;",
    "let x;\nlet y = x;\nsend(&y);",
    "fn f(q: &str) {}\nlet x;\nf(&x);",
    "let v = Vec::new();\nsend(&v[0]);",
    "let v = None;\nif let Some(y) = v { send(&y); }",
    "let mut v = Vec::new();\nfor y in &v { send(y); }",
    "send(&Vec::new()[0]);",
  ])("is unsupported, as rustc cannot tell how big it is: %j", (source) => {
    expect(judge(source).kind).toBe("unsupported");
  });
});

describe("an error after a - that only later turned out to be before a u32 (F7)", () => {
  const start = "let a: u32 = (-0) * 2;\n";
  const neg = "the trait bound `u32: Neg` is not satisfied";

  it.each(["while a {}", "if a {}", "let c: bool = a;", "nothing();", "let c = -a;"])(
    "is unsupported when rustc may not have said the first yet: %j",
    (line) => {
      expect(judge(start + line).kind).toBe("unsupported");
    },
  );

  it("is judged when a call comes first, which makes rustc say it", () => {
    expect(messages(start + "walk(true);")).toEqual([neg, "mismatched types"]);
    expect(messages(start + "walk(1);\nwhile a {}")).toEqual([neg, "mismatched types"]);
  });

  it("is judged when it is the only error", () => {
    expect(messages(start + "walk(a);")).toEqual([neg]);
  });
});

describe("as after a value that already has an error (F8)", () => {
  it.each([
    ["*0 as u32", "type `{integer}` cannot be dereferenced"],
    ["let x: bool = nothing as u32;", "cannot find value `nothing` in this scope"],
    ["let x = *0 as u8 as i32;\nlet y: bool = x;", "type `{integer}` cannot be dereferenced"],
  ])("says no more about it: %j", (source, message) => {
    expect(messages(source)).toEqual([message]);
  });
});

describe("a sum whose right side has an error (F9)", () => {
  const gone = "cannot find value `nothing` in this scope";

  it.each([
    "let x: u32 = true % nothing;",
    "let x: bool = () % nothing;",
    "let x = [true] % nothing;\nwalk(x);",
    "let x = &true + nothing;\nlet y: u32 = x;",
    "take_map() % nothing",
  ])("is still the kind of its left side: %j", (source) => {
    expect(messages(source)).toEqual([gone, "mismatched types"]);
  });

  it("goes on to report a sum made with it", () => {
    expect(messages("true % nothing % 1;")).toEqual([
      gone,
      "cannot calculate the remainder of `bool` divided by `{integer}`",
    ]);
  });

  it("leaves a String that is taken from as a String", () => {
    expect(messages("let x: String = String::new() - nothing;")).toEqual([gone]);
  });

  it("would keep a str in a variable, from text in quotes", () => {
    expect(messages('let x = "a" + nothing;')).toEqual([
      gone,
      "the size for values of type `str` cannot be known at compilation time",
    ]);
  });
});

describe("a mistake inside the right side of a sum (F10)", () => {
  it.each([
    'String::from("") + if 0 { "" } else {}',
    'String::from("") + if true { "" } else { 1 }',
    "let mut part = [0];\npart += { while 0 {} nothing };",
    "let mut crew = ();\ncrew -= if 0 { while 0 {} 0 } else {};",
  ])("is unsupported where rustc says more, or in other words: %j", (source) => {
    expect(judge(source).kind).toBe("unsupported");
  });

  it("is still judged when both parts of the if are text", () => {
    expect(judge('let s = String::from("a") + if true { "b" } else { "c" };').kind).toBe("trace");
  });
});

describe("a name taken out of a value with a mistake in it (F11)", () => {
  const gone = "cannot find value `found` in this scope";

  it.each([
    "&got",
    "walk(&got);",
    "board(&got);",
    "tie(&got);",
    "let x = &got;\nwalk(x);",
    "(got, 1)",
    "[got]",
    "Some(got)",
  ])("is unsupported when it is made a part of something: %j", (inside) => {
    expect(judge(`if let Some(got) = found { ${inside} }`).kind).toBe("unsupported");
  });

  it.each(["got", "walk(got);", "scan(&got);"])("is judged when used as it is: %j", (inside) => {
    expect(messages(`if let Some(got) = found { ${inside} }`)).toEqual([gone]);
  });
});

describe("a body that calls a function with a type that is not there (F12)", () => {
  it.each([
    "let ship;\nengine(ship);\nfn engine(s: Ship) {}",
    "let ship;\nengine(&ship);\nfn engine(s: &Ship) {}",
    "let tank: u32;\nwalk(tank);\nfill();\nfn fill() -> Ship {}",
  ])("is not looked at for its owner: %j", (source) => {
    expect(messages(source)).toEqual(["cannot find type `Ship` in this scope"]);
  });
});

describe("a method on a number whose kind is not settled (F13)", () => {
  const words = "can't call method `len` on ambiguous numeric type `{integer}`";

  it.each(["let a = 1;\na.len();", "walk(0.len());", "for i in 0..3 { i.len(); }"])(
    "is rustc's E0689 when a trait has the name: %j",
    (source) => {
      expect(messages(source)).toEqual([words]);
    },
  );

  it("is E0599 when none has it, or when the kind is written", () => {
    expect(messages("let a = 1;\na.push(2);")).toEqual([
      "no method named `push` found for type `{integer}` in the current scope",
    ]);
    expect(messages("let a: u32 = 1;\na.len();")).toEqual([
      "no method named `len` found for type `u32` in the current scope",
    ]);
  });

  it("is unsupported for a name that we have not asked rustc about", () => {
    expect(judge("let a = 1;\na.lenght();").kind).toBe("unsupported");
  });
});

describe("shapes that rustc reads in another way (F14)", () => {
  it.each(["None {}", "let x = None {};", "let mut\nfound = None;"])(
    "are unsupported: %j",
    (source) => {
      expect(judge(source).kind).toBe("unsupported");
    },
  );
});
