// Programs where the game once did other than rustc's own program. What each one does here
// was seen by building it with the pinned rustc.
import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "./index";

// Each command, with a number for each item that it was given.
function did(source: string): string[] {
  const result = run(source, commands, { cloneable });
  if (result.kind !== "trace") throw new Error(`expected a trace, got ${JSON.stringify(result)}`);
  return result.events.flatMap(({ command, args }) =>
    command === null
      ? []
      : [
          [command, ...args.map((arg) => (typeof arg === "object" && "id" in arg ? arg.id : arg))]
            .map(String)
            .join(" "),
        ],
  );
}

// The numbers of the walks, which each test of a condition gives when it holds.
const walks = (source: string) => did(source).map((line) => Number(line.replace("walk ", "")));

describe("== and < on an Option or a Vec", () => {
  it.each([
    ["let x = Some(3); if x == Some(3) { walk(1); } if x != Some(3) { walk(2); }", [1]],
    ["let x = Some(3); if x == Some(4) { walk(1); } if x != None { walk(2); }", [2]],
    [
      "let mut a = Vec::new(); a.push(1); let mut b = Vec::new(); b.push(1);\n" +
        "if a == b { walk(1); } if a != b { walk(2); } b.push(2); if a == b { walk(3); }",
      [1],
    ],
    [
      "let mut v = Vec::new(); v.push(3);\n" +
        "if v.first() == Some(&3) { walk(1); } if v.get(0) == Some(&4) { walk(2); }",
      [1],
    ],
    [
      "let mut v = Vec::new(); v.push(3);\n" +
        "if v.pop() == None { walk(1); } if v.pop() == None { walk(2); }",
      [2],
    ],
    [
      "let x = Some(3); let y = Some(4);\n" +
        "if x < y { walk(1); } if x > y { walk(2); } if x <= y { walk(3); } if x >= y { walk(4); }",
      [1, 3],
    ],
    [
      "let x: Option<u32> = None;\n" +
        "if x < Some(0) { walk(1); } if x == None { walk(2); } if Some(0) > x { walk(3); }",
      [1, 2, 3],
    ],
    [
      "let x = Some(Some(1)); if x == Some(Some(1)) { walk(1); } if x > Some(None) { walk(2); }",
      [1, 2],
    ],
    [
      'let x = Some(String::from("a")); if x == Some(String::from("a")) { walk(1); }\n' +
        'if x < Some(String::from("b")) { walk(2); }',
      [1, 2],
    ],
    // Rust orders text by its bytes, which is not how JavaScript orders it.
    [
      'if Some("\u{e000}") < Some("\u{10000}") { walk(1); } if Some("ab") < Some("b") { walk(2); }\n' +
        'if Some("a") < Some("ab") { walk(3); }',
      [1, 2, 3],
    ],
    [
      "let mut a = Vec::new(); a.push(1); a.push(2); let mut b = Vec::new(); b.push(1); b.push(3);\n" +
        "let x = Some(a); let y = Some(b); if x < y { walk(1); } if x >= y { walk(2); }",
      [1],
    ],
    [
      "let mut a = Vec::new(); a.push(1); let mut b = Vec::new(); b.push(1); b.push(0);\n" +
        "if Some(a) < Some(b) { walk(1); }",
      [1],
    ],
    [
      "let mut a = Vec::new(); a.push(Some(1)); let mut b = Vec::new(); b.push(Some(1));\n" +
        "if a == b { walk(1); }",
      [1],
    ],
    // A () in a Some is something, and not None.
    ["let x = Some(walk(3)); if x.is_some() { walk(1); } if x == None { walk(2); }", [3, 1]],
    ["let mut v = Vec::new(); v.push(walk(3)); if v.pop().is_some() { walk(1); }", [3, 1]],
  ])("is as in rustc: %j", (source, expected) => {
    expect(walks(source)).toEqual(expected);
  });
});

describe("a for over a Vec that it takes", () => {
  const three =
    "let mut v = Vec::new(); v.push(take_map()); v.push(take_map()); v.push(take_map());\n";
  const made = ["take_map", "take_map", "take_map"];

  it("drops each item at the end of its pass", () => {
    const source = `${three}for m in v { read(&m); } walk(1);`;
    expect(did(source)).toEqual([
      ...made,
      "read 1",
      "drop 1",
      "read 2",
      "drop 2",
      "read 3",
      "drop 3",
      "walk 1",
    ]);
  });

  it("does the same with no name for the item", () => {
    expect(did(`${three}for _ in v { walk(2); } walk(1);`)).toEqual([
      ...made,
      "walk 2",
      "drop 1",
      "walk 2",
      "drop 2",
      "walk 2",
      "drop 3",
      "walk 1",
    ]);
  });

  it("drops the item and then the rest at a break", () => {
    const source = `${three}for m in v { let n = take_map(); break; } walk(1);`;
    expect(did(source)).toEqual([
      ...made,
      "take_map",
      "drop 4",
      "drop 1",
      "drop 2",
      "drop 3",
      "walk 1",
    ]);
  });

  it("goes on after a continue", () => {
    const source = `${three}for m in v { let n = take_map(); continue; } walk(1);`;
    expect(did(source)).toEqual([
      ...made,
      "take_map",
      "drop 4",
      "drop 1",
      "take_map",
      "drop 5",
      "drop 2",
      "take_map",
      "drop 6",
      "drop 3",
      "walk 1",
    ]);
  });

  it("drops the item, the rest and then the function's own at a return", () => {
    const source =
      "fn f(v: Vec<Map>) { let keep = take_map(); for m in v { let n = take_map(); return; } }\n" +
      `${three}f(v); walk(1);`;
    expect(did(source)).toEqual([
      ...made,
      "take_map",
      "take_map",
      "drop 5",
      "drop 1",
      "drop 2",
      "drop 3",
      "drop 4",
      "walk 1",
    ]);
  });

  it("drops only what the loop still has", () => {
    const source = `${three}for m in v { pack(m); break; } walk(1);`;
    expect(did(source)).toEqual([...made, "pack 1", "drop 2", "drop 3", "walk 1"]);
  });
});

describe("values with no name that end with their line", () => {
  it.each([
    ["take_map().clone(); walk(1);", ["take_map", "drop 2", "drop 1", "walk 1"]],
    ["let _ = take_map().clone(); walk(1);", ["take_map", "drop 2", "drop 1", "walk 1"]],
    ["take_map().clone().clone(); walk(1);", ["take_map", "drop 3", "drop 2", "drop 1", "walk 1"]],
    [
      "fn make(m: &Map) -> Map { take_map() }\nmake(&take_map()); walk(1);",
      ["take_map", "take_map", "drop 2", "drop 1", "walk 1"],
    ],
    ["Some(take_map().clone()); walk(1);", ["take_map", "drop 2", "drop 1", "walk 1"]],
    // The value of curly brackets is made after what was used inside them has gone.
    ["{ take_map().clone() }; walk(1);", ["take_map", "drop 1", "drop 2", "walk 1"]],
  ])("go in rustc's order: %j", (source, expected) => {
    expect(did(source)).toEqual(expected);
  });
});

describe("a & before a name that is a reference already", () => {
  it.each([
    [
      "let crew = crew_list(); for name in &crew { board(&name); } walk(1);",
      ["crew_list", "walk 1"],
    ],
    [
      "fn inspect(map: &Map) { read(map); }\nfn look(tool: &Map) { inspect(&tool); }\n" +
        "let m = take_map(); look(&m);",
      ["take_map", "read 1"],
    ],
    ["let m = take_map(); let r = &m; read(&r);", ["take_map", "read 1"]],
    ["let mut m = take_map(); let r = &mut m; read(&r);", ["take_map", "read 1"]],
    ['let text = "food"; send(&text);', ["send food"]],
    [
      "struct Log {}\nimpl Log { fn read_it(&self, map: &Map) { read(map); } }\n" +
        "let m = take_map(); let r = &m; let log = Log {}; log.read_it(&r);",
      ["take_map", "read 1"],
    ],
  ])("can be given where one & is wanted: %j", (source, expected) => {
    expect(did(source)).toEqual(expected);
  });

  it("can give a list to a function that takes a part of one", () => {
    const source =
      "fn board_all(crew: &[String]) { for name in crew { board(name); } walk(crew.len() as u32); }\n" +
      'let mut crew = crew_list(); crew.push(String::from("Ada")); board_all(&crew);\n' +
      "let all = &crew; board_all(&all);";
    expect(did(source)).toEqual(["crew_list", "board Ada", "walk 1", "board Ada", "walk 1"]);
  });

  it.each([
    // What comes back could keep the reference, which is not followed.
    "fn pick(map: &Map) -> &Map { map }\nlet m = take_map(); let r = &m; read(pick(&r));",
    "let n = 1; let r = &n; walk(&r);",
    "let m = take_map(); let r = &m; let q = &r;",
  ])("is still refused elsewhere: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a name of a type in a refusal", () => {
  it.each([
    ["struct S { inner: S }", "an S with another S in it"],
    ["struct Engine { inner: Engine }", "an Engine with another Engine in it"],
    ["struct Ship { inner: Ship }", "a Ship with another Ship in it"],
    ["struct Unit { inner: Unit }", "a Unit with another Unit in it"],
  ])("has the right word before it: %s", (source, what) => {
    expect(run(source, commands)).toMatchObject({ kind: "unsupported", what });
  });
});

describe("a name that every JavaScript object has", () => {
  const names = ["toString", "constructor", "valueOf", "__proto__", "hasOwnProperty"];

  it.each(names)("is a name like any other: %s", (name) => {
    expect(did(`let ${name} = 1; walk(${name});`)).toEqual(["walk 1"]);
  });

  it.each(names)("is not a method that is there: %s", (name) => {
    for (const value of ["Vec::new()", "String::new()", "Some(1)"]) {
      const source = `let mut x = ${value}; x.${name}();`;
      const result = run(source, commands);
      expect(JSON.stringify(result)).not.toMatch(/function|native code|\[object/);
    }
  });
});

describe("== on an Option whose kind a later side settles", () => {
  it.each([
    "let x = None; let y = Some(take_map()); if x == y { walk(1); }",
    "let x = None; if x == None { walk(1); } let y: Option<Map> = x;",
  ])("is refused when it turns out to hold an item: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a mistake that touches a parameter with a lifetime not declared", () => {
  it.each([
    "fn dial(t: &'a Tank) { t.level }\nstruct Tank {}",
    "fn f(t: &'a u32) { let x: bool = *t; }",
    "struct T {}\nfn f(t: &'a T) { let x: bool = t; }",
    "fn f(t: &'a u32) { let y = *t; let x: bool = y; }",
  ])("is refused, as rustc keeps quiet about some of these: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

// What rustc calls each type, which the player can read.
describe("the type that a message names", () => {
  const T = "struct T { level: u32 }\n";
  it.each([
    [`${T}fn f<'a>(t: &'a T) { t.size; }`, "no field `size` on type `&'a T`"],
    [`${T}fn f<'a>(t: &'a mut T) { t.go(); }`, "mutable reference `&'a mut T`"],
    [`${T}fn f<'a>(t: &'a T) { t.level(); }`, "reference `&'a T`"],
    ["fn f<'a>(t: &'a u32) { t += 1; }", "cannot be applied to type `&'a u32`"],
    ["fn f<'a>(t: Option<&'a u32>) { t.level; }", "on type `Option<&'a u32>`"],
    ["struct T {}\nfn f(t: &T) { t.level; }", "on type `&T`"],
    // After a field rustc could read a call of it, but no macro or struct.
    ["a.b {}", "expected one of `(`, `.`, `::`, `;`, `?`, `}`, or an operator, found `{`"],
    ["let q = a.b 1;", "`::`, `;`, `?`, `else`, or an operator, found `1`"],
    ["if let Some = 0 {}", "let bindings cannot shadow tuple variants"],
    ["match 0 { Some => {} }", "match bindings cannot shadow tuple variants"],
    // A new name for it loses the lifetime's name.
    ["struct T {}\nfn f<'a>(t: &'a T) { let x = t; x.level; }", "on type `&T`"],
  ])("is rustc's: %j", (source, words) => {
    const result = run(source, commands, { cloneable });
    if (result.kind !== "error") throw new Error(JSON.stringify(result));
    expect(result.diagnostics[0]?.message).toContain(words);
  });
});

describe("a type that has the name of a value", () => {
  it.each([
    "fn lose(p: p) {}",
    "let p = 1; let q: p = 2;",
    "fn f() {} let q: f = 2;",
    "fn f(a: u32, b: walk) {}",
    "fn f(p: Option<p>) {}",
    "for i in 0..2 {} let q: i = 2;",
  ])("is refused, as rustc words this another way: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });

  it.each(["let q: p = 2;", "let p = 1; let q: &mut tanks = p;"])(
    "is still not found when no value has the name: %j",
    (source) => {
      expect(run(source, commands, { cloneable })).toMatchObject({
        diagnostics: [{ code: "E0425" }],
      });
    },
  );
});

describe("a value that never arrives, put where nothing else tells the type", () => {
  it.each([
    "let n = Some(return);",
    "let mut v = Vec::new(); v.push(return);",
    "let n = Some(loop {});",
    "let mut v = Vec::new(); loop { v.push(continue); }",
  ])("is refused, and not called unknown: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a lifetime named with a keyword", () => {
  it.each(["fn f<'as>() {}", "fn f(a: &'fn u32) {}", "fn f<'self>() {}", "let x: &'as u32 = &1;"])(
    "is refused: %j",
    (source) => {
      expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
    },
  );
});

describe("part of a fn inside a struct", () => {
  it.each([
    "struct S{fn}",
    "struct S{fn f}",
    "struct S{fn f()}",
    "struct S{fn if(){}}",
    "struct S{a: u32, fn}",
    "struct S{fn f(0){}}",
    "struct S{fn f()0{}}",
    "struct S{fn f(x){}}",
    "struct S{fn f(x: ){}}",
    "struct S{fn f(){ 0 0 }}",
  ])("is refused, as rustc says something else first: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a loop over what gives no items, that lends one of them", () => {
  it.each([
    "for name in 0 { board(&name) }",
    "for name in 0 { let x = &name; board(x) }",
    "for name in true { tie(&name) }",
    "for name in crew { board(&name) }",
  ])("is refused, as rustc also asks for the size of each: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a part divided by 0, beside another mistake", () => {
  it("is refused, as rustc also says that it will stop the program", () => {
    const source = `struct S { a: u32 }
fn make() -> S { S { a: 0 } }
fn f() -> u32 {}
make().a %= 0;`;
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("where rustc says that only a method can take self", () => {
  it("comes after the other mistakes in what it reads", () => {
    const result = run("fn name(self) {}\nwalk(1) walk(2);", commands, { cloneable });
    if (result.kind !== "error") throw new Error(JSON.stringify(result));
    expect(result.diagnostics.map(({ span }) => span.line)).toEqual([2, 1]);
  });
});

describe("a second pattern named Some with no brackets", () => {
  it("is refused, as the first one may have made a variable of that name", () => {
    for (const inner of ["if let Some = 0 {}", "if let Some() = spare {}"]) {
      const source = `if let Some = 0 { ${inner} }`;
      expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
    }
  });
});

describe("mistakes of which rustc says more than we can tell", () => {
  it.each([
    "if let Some() = 0 {}",
    "match 0 { Some(a, b) => {} _ => {} }",
    "let mut got = 1; (got) = 0 0;",
    "struct S { a: u32 }\nS { a: 0 b, c: true };",
    "older(0);\nfn older(a: &'a u32, b: &'b u32) {}",
  ])("are refused: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("an item read before rustc can tell its type", () => {
  it.each([
    "let crew = Vec::new(); let view = crew[0];",
    "let crew = Vec::new();\nlet view = &crew[0];",
  ])("is refused, as rustc asks for the type in other words: %j", (source) => {
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a match on a match whose value was looked at in error", () => {
  it("is refused, as the inner one still has a kind that no pattern here fits", () => {
    const source = "match match nope { 0 => {} } { 0 => {} };";
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("two parts lent for changes without mut, beside a loop", () => {
  it("is refused, as the order of the blocks decides which one rustc names", () => {
    const source = `struct S { spare: Option<u32> }
let ship = S { spare: None };
if let Some(0) = ship.spare { for k in 0..0 { &mut ship; } }
if let Some(a) = &mut ship.spare {}`;
    expect(run(source, commands, { cloneable })).toMatchObject({ kind: "unsupported" });
  });
});

describe("a name that a pattern takes out of a value with a mistake in it", () => {
  const kind = (source: string) => run(source, commands, { cloneable }).kind;

  // rustc does not give such a name the mistake's type, so two uses of it can disagree. We do
  // not copy what it then says.
  it.each([
    "let x = nothing; if let Some(v) = x { let y: bool = v; let z: u32 = v; }",
    "if let Some(v) = nothing { board(v); walk(v); }",
    "let (a, b) = nothing; let y: bool = a; walk(b); let z: bool = b;",
    "let Some(v) = nothing; board(v); walk(v);",
    "let x = Some(nothing); match x { Some(v) => { let y: bool = v; walk(v); } None => {} }",
    "let x = (nothing, 1); let (a, b) = x; walk(a); let y: bool = a;",
  ])("is refused at its second use: %s", (source) => {
    expect(kind(source)).toBe("unsupported");
  });

  it.each([
    "let x = nothing; if let Some(v) = x { let y: bool = v; }",
    "match nothing { v => { let y: bool = v; walk(v); } }",
    "let x = nothing; let y: bool = x; walk(x);",
  ])("leaves the mistake to be said otherwise: %s", (source) => {
    expect(kind(source)).toBe("error");
  });
});
