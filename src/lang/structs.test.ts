import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "./index";
import type { Host } from "./types";

// What rustc says of each program is in lang-corpus/. These are our own words, and what
// each program does.
const SHIP = `struct Ship { name: String, fuel: u32 }
impl Ship {
  fn new(fuel: u32) -> Ship { Ship { name: String::from("Wren"), fuel } }
  fn level(&self) -> u32 { self.fuel }
  fn refuel(&mut self, amount: u32) { self.fuel += amount; }
  fn launch(self) { start_engines(self.fuel); }
}
`;

function plain(source: string): string[] {
  const result = run(source, commands, { cloneable });
  if (result.kind !== "error") throw new Error(`expected an error, got ${JSON.stringify(result)}`);
  return result.diagnostics.map((one) => one.plain);
}

function calls(source: string, host?: Host): string[] {
  const result = run(source, commands, { cloneable, ...(host ? { host } : {}) });
  if (result.kind !== "trace") throw new Error(`expected a trace, got ${JSON.stringify(result)}`);
  return result.events.flatMap(({ command, args }) =>
    command ? [`${command}(${args.map((arg) => JSON.stringify(arg)).join(", ")})`] : [],
  );
}

describe("structs", () => {
  it("reads and writes fields", () => {
    const source = `${SHIP}let mut ship = Ship::new(3);\nship.fuel += 4;\nship.fuel = ship.fuel * 2;\nset_fuel(ship.fuel);`;
    expect(calls(source)).toEqual(["set_fuel(14)"]);
  });

  it("drops the fields in the order of the struct, whatever order they were given in", () => {
    const source =
      "struct Bay { a: Crate, b: Crate }\n{\n  let bay = Bay { b: pick_up(), a: pick_up() };\n}\nwalk(1);";
    expect(calls(source)).toEqual([
      "pick_up()",
      "pick_up()",
      'drop({"type":"Crate","id":2})',
      'drop({"type":"Crate","id":1})',
      "walk(1)",
    ]);
  });

  it.each([
    [
      "let s = Ship { fuel: 1 };",
      "a Ship needs a value for every field. This one has none for name.",
    ],
    [
      "let s = Ship { name: receive(), fule: 1, fuel: 2 };",
      "a Ship has no field called fule. Did you mean fuel?",
    ],
    [
      "let s = Ship::new(1);\nwalk(s.engines);",
      "a Ship has no field called engines. Its fields are name and fuel.",
    ],
    [
      "let s = Ship::new(1);\ns.fuel = 2;",
      "s was made without mut, so nothing in it can change on line 9. Write let mut s on line 8.",
    ],
    ["let s = Ship(2);", /made with curly brackets and the name of each field/],
  ])("says %s in plain words", (source, words) => {
    const [first] = plain(SHIP + source);
    if (typeof words === "string") expect(first).toBe(words);
    else expect(first).toMatch(words);
  });
});

describe("methods", () => {
  it("takes self by &, by &mut and by value", () => {
    const source = `${SHIP}let mut ship = Ship::new(40);\nship.refuel(50);\nshow_fuel(ship.level());\nship.launch();`;
    expect(calls(source)).toEqual(["show_fuel(90)", "start_engines(90)"]);
  });

  it.each([
    [
      "let s = Ship::new(1);\ns.refule(2);",
      "a Ship has no method called refule. Did you mean refuel?",
    ],
    ["let s = Ship::new(1);\nwalk(s.level);", /level is a method, so it needs brackets after it/],
    ["let s = Ship::new(1);\nwalk(s.fuel());", /fuel is a field of Ship, not a method/],
    ["let s = Ship::new(1);\ns.new(2);", /Write Ship::new\(\.\.\.\)/],
    ["let s = Ship::new(1);\ns.launch();\nwalk(s.level());", /s moved into launch on line 9/],
    ["impl Ship { fn go(&self) { walk(fuel); } }", /write self\.fuel/],
    ["impl Ship { fn go(&self) { self.fuel = 1; } }", /Write &mut self in its brackets/],
    ["impl Ship { fn go(&self) -> String { self.name } }", /Lend it with &self\.name/],
  ])("says %s in plain words", (source, words) => {
    const [first] = plain(SHIP + source);
    if (typeof words === "string") expect(first).toBe(words);
    else expect(first).toMatch(words);
  });
});

describe("Vec", () => {
  const crew: Host = ({ command }) => (command === "crew_list" ? { list: ["Ada", "Grace"] } : null);

  it("goes through the items by &, by &mut and by value", () => {
    const source = `let mut v = Vec::new();\nv.push(1);\nv.push(2);\nfor n in &mut v { *n += 1; }\nfor n in &v { walk(*n); }\nfor n in v { set_fuel(n); }`;
    expect(calls(source)).toEqual(["walk(2)", "walk(3)", "set_fuel(2)", "set_fuel(3)"]);
  });

  it("pushes, pops, counts and looks", () => {
    const source = `let mut v = crew_list();\nv.push(receive());\nv.pop();\ncount_crew(v.len());\nif let Some(name) = v.get(1) { board(name); }\nif v.get(2).is_none() { walk(1); }\nboard(&v[0]);`;
    expect(calls(source, crew)).toEqual([
      "crew_list()",
      "receive()",
      "count_crew(2)",
      'board("Grace")',
      "walk(1)",
      'board("Ada")',
    ]);
  });

  it("stops the program at an index past the end", () => {
    const result = run("let v = crew_list();\nboard(&v[2]);", commands, { host: crew });
    expect(result).toMatchObject({
      kind: "trace",
      stopped: "panic",
      why: "there is no index 2 in a list of 2",
    });
  });

  it.each([
    ["for n in v {}\ncount_crew(v.len());", /the for loop took v on line 2.*Write &v in the for/],
    ["let n = v[0];", /an index can only look at one on line 2. Lend the item with & before it/],
    ["v.push(receive());", /Write let mut v on line 1/],
    ["let i: u32 = 0;\nboard(&v[i]);", /like this: v\[i as usize\]/],
    ["board(&v[-1]);", /The last item is v\[v\.len\(\) - 1\]/],
    ["v.add(receive());", /Did you mean push\?/],
    ["count_crew(len(v));", /Write list\.len\(\)/],
  ])("says %s in plain words", (source, words) => {
    expect(plain(`let v = crew_list();\n${source}`)[0]).toMatch(words);
  });

  it("asks for the type when nothing says it", () => {
    expect(plain("let v = Vec::new();")[0]).toMatch(/like this: let v: Vec<u32> = /);
  });

  it("gives advice for vec![]", () => {
    expect(run("let v = vec![1, 2];", commands)).toMatchObject({
      kind: "unsupported",
      advice: expect.stringContaining("Vec::new()"),
    });
  });
});

describe("Option", () => {
  it("takes the value out with match, if let and unwrap", () => {
    const source = `let a = Some(3);\nmatch a { Some(n) => walk(n), None => use_spare() }\nif let Some(n) = a { set_fuel(n); } else { use_spare(); }\nlet b: Option<u32> = None;\nmatch b { Some(n) => walk(n), None => use_spare() }\nadd_fuel(a.unwrap());`;
    expect(calls(source)).toEqual(["walk(3)", "set_fuel(3)", "use_spare()", "add_fuel(3)"]);
  });

  it("goes round a while let", () => {
    const source = `let mut v = Vec::new();\nv.push(1);\nv.push(2);\nwhile let Some(n) = v.pop() { walk(n); }\ncount_crew(v.len());`;
    expect(calls(source)).toEqual(["walk(2)", "walk(1)", "count_crew(0)"]);
  });

  it("stops the program at an unwrap of None", () => {
    const result = run('fit(find_part("coil").unwrap());', commands);
    expect(result).toMatchObject({ stopped: "panic", why: ".unwrap() found no value" });
  });

  it.each([
    ["match found { Some(p) => fit(p) }", /found can also be None.*Add an arm for None/],
    ["fit(found);", /found may be None/],
    ["fit(found.unwrap());\nfit(found.unwrap());", /\.unwrap\(\) took found on line 2/],
    ["match found { Som(p) => fit(p), None => {} }", /matched with Some\(name\) and None/],
    ["let Some(p) = found;", /Use if let Some\(p\)/],
  ])("says %s in plain words", (source, words) => {
    expect(plain(`let found = find_part("coil");\n${source}`)[0]).toMatch(words);
  });
});

describe("lifetimes", () => {
  it("lets the result borrow from each reference with its lifetime", () => {
    const longer =
      "fn longer<'a>(a: &'a str, b: &'a str) -> &'a str {\n  if a.len() > b.len() { a } else { b }\n}\n";
    expect(calls(`${longer}broadcast(longer("ab", "abc"));`)).toEqual(['broadcast("abc")']);
    expect(
      plain(
        `${longer}let a = receive();\nlet b = receive();\nlet c = longer(&a, &b);\ndrop(b);\nbroadcast(c);`,
      )[0],
    ).toMatch(/c is still looking at b/);
  });

  it("says where to name a lifetime", () => {
    expect(plain("fn f(a: &'a str) -> &'a str { a }")[0]).toMatch(/Write fn f<'a>/);
    expect(plain("fn f(a: &str, b: &str) -> &str { a }")[0]).toMatch(/Name a lifetime, such as 'a/);
  });

  it("does not judge a result with another lifetime than it says", () => {
    const source = "fn f<'a>(a: &'a str, b: &str) -> &'a str { b }";
    expect(run(source, commands).kind).toBe("unsupported");
  });
});

describe("a minus where no number can be below 0", () => {
  it("names the type, or the last item of a list", () => {
    expect(plain("walk(-1);")[0]).toMatch(/a u32 cannot be below 0/);
    expect(plain("let a = -1;\nwalk(a);")[0]).toMatch(/a u32 cannot be below 0/);
  });
});

describe("a dot after something that is not there", () => {
  it("says that a command stands alone", () => {
    expect(plain("ferro.walk(2);")[0]).toMatch(
      /A command is called by its name alone.*walk\(\.\.\.\)/,
    );
  });
});
