import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { run } from "./run";

const sent = (source: string) => {
  const result = run(source, commands);
  if (result.kind !== "trace") return result;
  return result.events.filter((event) => event.command !== null).map((event) => event.args);
};

describe("text", () => {
  it("builds a String and sends it", () => {
    expect(
      sent('let mut sign = String::from("FERRO");\nsign.push_str("-7");\nsend(&sign);'),
    ).toEqual([["FERRO-7"]]);
    expect(sent('let a = String::from("WREN") + "-CREW";\nsend(&a);')).toEqual([["WREN-CREW"]]);
    expect(sent('send("say \\"hi\\"\\\\\\n");')).toEqual([['say "hi"\\\n']]);
  });
  it("counts length in bytes, as Rust does", () => {
    expect(sent('walk("é🤖".len() as u32);')).toEqual([[6]]);
  });
  it("trims the white space at both ends", () => {
    const result = run("let s = receive();\nsend(s.trim());", commands, {
      host: (event) => (event.command === "receive" ? "  97 \u3000" : null),
    });
    const args = result.kind === "trace" ? result.events.map((event) => event.args) : [];
    expect(args.at(-1)).toEqual(["97"]);
  });
  it("compares texts", () => {
    expect(sent('let a = String::from("A");\nif a == "A" {\n  walk(1);\n}')).toEqual([[1]]);
    expect(sent('let a = "A";\nif a != "A" {\n  walk(1);\n}')).toEqual([]);
  });
  it("explains two pieces of &str added, at the +", () => {
    const result = run('let sign = "FERRO" + "-7";\nsend(sign);', commands);
    expect(result).toMatchObject({
      kind: "error",
      diagnostics: [{ code: "E0369", message: "cannot add `&str` to `&str`", span: { start: 19 } }],
    });
    if (result.kind === "error") expect(result.diagnostics[0]?.plain).toMatch(/String::from/);
  });
  it.each([
    [
      'let mut sign: String = "FERRO";',
      "sign is declared as a String, but this is a &str. Make a String from it, like this: String::from(...).",
    ],
    [
      'let sign = String::from("F");\nsend(sign);',
      "send needs message to be a &str, but this is a String. Lend it with &, like this: &sign.",
    ],
    [
      "let s = receive();\nlet n: u32 = s.parse();",
      "n is declared as a u32, but this is a Result, which may hold a number or a problem. Add .unwrap() to get the number out.",
    ],
    [
      'let sign = String::from("F");\nsign.push_str("-7");',
      "sign was made without mut, so it cannot be lent out for changes on line 2. Write let mut sign on line 1.",
    ],
  ])("explains %j in plain words", (source, plain) => {
    const result = run(source, commands);
    if (result.kind !== "error") throw new Error("expected an error");
    expect(result.diagnostics[0]?.plain).toBe(plain);
  });
  it("gives the default empty text when nothing answers", () => {
    expect(sent("let s = receive();\nsend(&s);")).toEqual([[], [""]]);
  });
  it.each([
    "let t = receive().trim();\nsend(t);",
    'let n = "a".chars();',
    "let s = String::with_capacity(3);",
    'let s = "a" * 3;',
    'let t: &str = "a";\nlet u = t.clone();',
    'let s = String::from("a");\nlet r = &s;\nr.push_str("b");',
    'send("\\t");',
    'let mut s = String::new();\nlet r = &mut s;\nlet n = r.len();\nr.push_str("a");',
  ])("%s is unsupported", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });
});

describe("conversion", () => {
  const answering = (text: string) => ({
    host: (event: { command: string | null }) => (event.command === "receive" ? text : null),
  });
  const program = "let s = receive();\nlet n: u32 = s.trim().parse().unwrap();\nwalk(n);";
  it("parses a whole number from text", () => {
    const result = run(program, commands, answering("  97 "));
    expect(result).toMatchObject({ kind: "trace", stopped: "finished" });
    if (result.kind === "trace") expect(result.events.at(-1)?.args).toEqual([97]);
  });
  it.each(["", "9 7", "-1", "4294967296", "1.5", "+"])(
    "stops with a panic on %j, where Rust has no number",
    (text) => {
      const result = run(program, commands, answering(text));
      expect(result).toMatchObject({ kind: "trace", stopped: "panic" });
      if (result.kind === "trace") expect(result.events.at(-1)?.span.line).toBe(2);
    },
  );
  it("takes a sign for an i32", () => {
    const result = run('let n: i32 = "-4".parse().unwrap();\nset_offset(n);', commands);
    if (result.kind !== "trace") throw new Error("expected a trace");
    expect(result.events.at(-1)?.args).toEqual([-4]);
  });
  it.each([
    "let s = receive();\nlet n = s.parse().unwrap();",
    'let b: bool = "true".parse().unwrap();',
    // rustc may still ask for the type here, as the other error is in another body.
    "fn f() -> u32 {\n  true\n}\nlet s = receive();\nlet n = s.parse().unwrap();",
    "let n = 5.unwrap();",
  ])("%s is unsupported", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });
});

describe("advice where a Python programmer would try something else", () => {
  it.each([
    ['let s = "a" * 3;', /push_str in a for loop/],
    ["let f = [1, 2];\ntune(f[-1]);", /The last item is f\[f\.len\(\) - 1\]/],
    ["let x = 1.5;", /no f64/],
    ["let c = 'a';", /no char/],
    ["let f = [1, 2];\nlet n = f.iter();", /for loop over a range/],
    ['let s = String::from("a");\nlet n = s.chars();', /for loop over a range/],
    ["let t = ((1, 2), 3);", /only numbers and true or false/],
  ])("%s", (source, advice) => {
    const result = run(source, commands);
    expect(result.kind).toBe("unsupported");
    if (result.kind === "unsupported") expect(result.advice).toMatch(advice);
  });
});
