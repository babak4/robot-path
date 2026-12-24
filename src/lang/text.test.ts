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
  ])("%s is unsupported", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });
});
