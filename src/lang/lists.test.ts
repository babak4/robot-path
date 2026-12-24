import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { run } from "./run";

const given = (source: string, options = {}) => {
  const result = run(source, commands, options);
  if (result.kind !== "trace") return result;
  return result.events.filter((event) => event.command !== null).map((event) => event.args);
};

describe("tuples and arrays", () => {
  it("takes a tuple apart and builds another", () => {
    const host = (event: { command: string | null }) =>
      event.command === "locate" ? { list: [4, 3] } : null;
    const source = "let (x, y) = locate();\nlet target = (x + 2, y - 1);\nsend_position(target);";
    expect(given(source, { host })).toEqual([[], [{ list: [6, 2] }]]);
  });
  it("reads an array by index, and its length", () => {
    const source = "let f = [88, 91, 97, 104];\nfor i in 0..f.len() {\n  tune(f[i]);\n}";
    expect(given(source)).toEqual([[88], [91], [97], [104]]);
    expect(given("let f = [7; 3];\nwalk(f.len() as u32 + f[2]);")).toEqual([[10]]);
  });
  it("goes through an array with for, and with an underscore", () => {
    expect(given("let f = [88, 91];\nfor v in f {\n  tune(v);\n}")).toEqual([[88], [91]]);
    expect(given("for _ in [5, 6, 7] {\n  turn_left();\n}")).toEqual([[], [], []]);
  });
  it("works out the value of let _, and keeps nothing", () => {
    expect(given("let _ = receive();\nwalk(1);")).toEqual([[], [1]]);
    expect(run("let s = String::new();\nlet _ = s;", commands).kind).toBe("unsupported");
    expect(run("let mut _ = 3;", commands).kind).toBe("unsupported");
  });
  it("writes by index", () => {
    expect(
      given(
        "let mut f = [0; 3];\nfor i in 0..3 {\n  f[i] = i as u32 * 2;\n}\nfor v in f {\n  tune(v);\n}",
      ),
    ).toEqual([[0], [2], [4]]);
    const result = run(
      "let mut f = [1, 2];\nlet mut i = 0;\nloop {\n  f[i] = 3;\n  i += 1;\n}",
      commands,
    );
    expect(result).toMatchObject({ kind: "trace", stopped: "panic" });
  });
  it("lets a parameter with mut change", () => {
    expect(given("fn far(mut n: u32) {\n  n += 1;\n  walk(n);\n}\nfar(2);")).toEqual([[3]]);
  });
  it("gives a command's tuple its default when nothing answers", () => {
    expect(given("let p = locate();\nsend_position(p);")).toEqual([[], [{ list: [0, 0] }]]);
  });
  it("stops with a panic at an index past the end, found while running", () => {
    const result = run(
      "let f = [1, 2];\nlet mut i = 0;\nwhile i < 5 {\n  tune(f[i]);\n  i += 1;\n}",
      commands,
    );
    expect(result).toMatchObject({ kind: "trace", stopped: "panic" });
    if (result.kind === "trace") expect(result.events.at(-1)?.span.line).toBe(4);
  });
  it("explains an index past the end with the array's own name", () => {
    const result = run("let frequencies = [88, 91, 97, 104];\ntune(frequencies[4]);", commands);
    expect(result).toMatchObject({
      kind: "error",
      diagnostics: [
        { code: "unconditional_panic", message: "this operation will panic at runtime" },
      ],
    });
    if (result.kind === "error") {
      expect(result.diagnostics[0]?.plain).toBe(
        "frequencies has 4 items, counted from 0, so the last is frequencies[3]. There is no frequencies[4].",
      );
    }
  });
  it("explains an index that is not a usize", () => {
    const result = run("let f = [88, 91];\nlet i: u32 = 1;\ntune(f[i]);", commands);
    expect(result).toMatchObject({
      kind: "error",
      diagnostics: [
        { code: "E0277", message: "the type `[{integer}]` cannot be indexed by `u32`" },
      ],
    });
    if (result.kind === "error") expect(result.diagnostics[0]?.plain).toMatch(/f\[i as usize\]/);
  });
  it("explains a let with too many names", () => {
    const result = run("let (x, y, z) = locate();", commands);
    if (result.kind !== "error") throw new Error("expected an error");
    expect(result.diagnostics[0]?.plain).toBe(
      "This value has 2 parts, but (x, y, z) takes 3. Give one name for each part.",
    );
  });
  it.each([
    "let a = [1, 2];\na[0] = 3;",
    "let mut a = [1, 2];\nlet r = &a;\na[0] = 3;",
    "let mut a = [1, 2];\na[0] += 3;",
    "let mut a = [1, 2];\na[a[0] as usize] = 3;",
    "let mut a: [u32; 2];\na = [1, 2];",
    "let t = (String::new(), 1);",
    "let f = [1, 2];\nlet i = 5;\ntune(f[i]);",
    "let t = ((1, 2), 3);",
    "let f = [0; 5000];",
    "let p = locate();\nlet z = p.2;",
  ])("%s is unsupported", (source) => {
    expect(run(source, commands).kind).toBe("unsupported");
  });
});
