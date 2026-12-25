import { describe, expect, it } from "vitest";
import { command } from "./commands";
import { resultsOf, wrapForPlayground } from "./playground";
import { run } from "./run";

const walk = command("fn walk(tiles: u32)");
const rockAhead = command("fn rock_ahead() -> bool");

describe("wrapForPlayground", () => {
  it("puts the player's program last, as the body of main", () => {
    const program = wrapForPlayground("walk(2);\nwalk(1);", [walk], {});
    const lines = program.split("\n");
    const main = lines.indexOf("fn main() {");
    expect(lines.slice(main, main + 4)).toEqual(["fn main() {", "walk(2);", "walk(1);", "}"]);
    expect(program.indexOf("fn walk(tiles: u32)")).toBeLessThan(program.indexOf("fn main()"));
    expect(program.endsWith("walk(1);\n}\n")).toBe(true);
  });
  it("prints each call with what it was given", () => {
    expect(wrapForPlayground("", [walk], {})).toContain('println!("walk({tiles:?})");');
    const label = command("fn label(item: &Crate, holder: &str)");
    expect(wrapForPlayground("", [label], {})).toContain(
      'println!("label({item:?}, {holder:?})");',
    );
  });
  it("gives back what the world gave, in order, with the last one repeating", () => {
    const program = wrapForPlayground("", [rockAhead], {
      rock_ahead: [false, false, false, true, false, false],
    });
    expect(program).toContain("0..=2 => false,\n        3 => true,\n        _ => false,");
  });
  it("gives the default when the command was never called", () => {
    expect(wrapForPlayground("", [rockAhead], {})).toContain("let result = false;");
    const find = command("fn find_part(name: &str) -> Option<Part>");
    expect(wrapForPlayground("", [find], {})).toContain("let result = None;");
    const pickUp = command("fn pick_up() -> Crate");
    expect(wrapForPlayground("", [pickUp], {})).toContain("let result = Crate(1);");
  });
  it("writes every kind of value as Rust", () => {
    const one = (rust: string, value: Parameters<typeof wrapForPlayground>[2][string][number]) => {
      const signature = command(rust);
      return /let result = (.*);/.exec(
        wrapForPlayground("", [signature], { [signature.name]: [value] }),
      )?.[1];
    };
    expect(one("fn a() -> i32", -4)).toBe("-4");
    expect(one("fn a() -> String", 'say "hi" \\ {x}\n')).toBe(
      'String::from("say \\"hi\\" \\\\ {x}\\n")',
    );
    expect(one("fn a() -> (i32, i32)", { list: [4, -3] })).toBe("(4, -3)");
    expect(one("fn a() -> [u32; 3]", { list: [1, 2, 3] })).toBe("[1, 2, 3]");
    expect(one("fn a() -> Vec<String>", { list: ["Ada"] })).toBe('vec![String::from("Ada")]');
    expect(one("fn a() -> Option<Part>", { option: { type: "Part", id: 2 } })).toBe(
      "Some(Part(2))",
    );
    expect(one("fn a() -> Option<Part>", { option: null })).toBe("None");
  });
  it("makes only the cloneable types cloneable", () => {
    const commands = [command("fn take_map() -> Map"), command("fn take_battery() -> Battery")];
    const program = wrapForPlayground("", commands, {}, ["Map"]);
    expect(program).toContain("#[derive(Clone, Debug)]\nstruct Map(u32);");
    expect(program).toContain("#[derive(Debug)]\nstruct Battery(u32);");
  });
});

describe("resultsOf", () => {
  it("lists what each command gave back in the run", () => {
    const answers = [false, true];
    const result = run("while !rock_ahead() {\n  walk(1);\n}", [walk, rockAhead], {
      host: ({ command: name }) => (name === "rock_ahead" ? (answers.shift() ?? null) : null),
    });
    expect(resultsOf(result)).toEqual({ rock_ahead: [false, true] });
  });
  it("is empty for a program that cannot run", () => {
    expect(resultsOf(run("walk(;", [walk]))).toEqual({});
  });
});
