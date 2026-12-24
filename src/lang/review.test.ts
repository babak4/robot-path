import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "./index";

function events(source: string) {
  const result = run(source, commands, { cloneable });
  if (result.kind !== "trace") throw new Error(`expected a trace, got ${JSON.stringify(result)}`);
  return result.events.filter(({ command }) => command !== null);
}

// Each command with the numbers of the items that it was given.
const order = (source: string) =>
  events(source).map(({ command, args }) =>
    [command, ...args.map((arg) => (typeof arg === "object" && "id" in arg ? arg.id : arg))].join(
      " ",
    ),
  );

// Who has what at the last event.
const last = (source: string) =>
  events(source)
    .at(-1)
    ?.holdings.map(({ item, owner, borrowedBy }) => [
      item.id,
      owner,
      borrowedBy.map((b) => b.name),
    ]);

describe("text that keeps growing", () => {
  it.each(["s.push_str(&t);", "s = s + &t;"])("is refused, and does not crash: %s", (line) => {
    const source = `let mut s = String::from("ab");\nfor i in 0..60 {\n  let t = s.clone();\n  ${line}\n}`;
    expect(run(source, commands)).toMatchObject({ kind: "unsupported", span: { line: 4 } });
  });
});

describe("clone on a reference to something that cannot be cloned", () => {
  it("gives a second reference to the same item", () => {
    const source = "let a = pick_up();\nlet r = &a;\nlet q = r.clone();\nscan(q);\nscan(r);";
    expect(order(source)).toEqual(["pick_up", "scan 1", "scan 1"]);
  });
});

describe("a reference to a reference", () => {
  it.each(["let a = 1;\nlet r = &a;\nlet q = &r;", "fn f(a: &&u32) {}", "fn f(a: & &u32) {}"])(
    "says to leave out an &: %j",
    (source) => {
      expect(run(source, commands)).toMatchObject({
        kind: "unsupported",
        what: "a reference to a reference",
        advice: "One & is enough. Leave out the other.",
      });
    },
  );
});

describe("who holds an item that is put somewhere through a reference", () => {
  it("is the variable that was lent to a function", () => {
    const source =
      "fn swap(c: &mut Crate) { *c = pick_up(); }\nlet mut a = pick_up();\nswap(&mut a);\nscan(&a);";
    expect(last(source)).toEqual([[2, "a", ["scan"]]]);
  });

  it("is still borrowed by the reference", () => {
    const source = "let mut a = pick_up();\nlet r = &mut a;\n*r = pick_up();\nscan(r);";
    expect(last(source)).toEqual([[2, "a", ["r"]]]);
  });

  it("shows a value that only a reference keeps", () => {
    const [[id, , borrowers] = []] = last("let r = &pick_up();\nscan(r);") ?? [];
    expect([id, borrowers]).toEqual([1, ["r"]]);
  });
});

describe("when a value with no name is dropped", () => {
  it("goes before the other side of || starts", () => {
    const heavy = "fn heavy(c: &Crate) -> bool { scan(c); false }\n";
    const expected = ["pick_up", "scan 1", "drop 1", "pick_up", "scan 2", "drop 2"];
    expect(order(`${heavy}if heavy(&pick_up()) || heavy(&pick_up()) {}`)).toEqual(expected);
    expect(order(`${heavy}let b = heavy(&pick_up()) || heavy(&pick_up());`)).toEqual(expected);
  });

  it("goes when a later value leaves the call", () => {
    const source =
      "fn two(c: Crate, n: u32) {}\nloop { two(pick_up(), if true { break; } else { 3 }); }\nwalk(1);";
    expect(order(source)).toEqual(["pick_up", "drop 1", "walk 1"]);
  });
});

describe("a list changed inside a for over it", () => {
  it("says that the loop holds it", () => {
    const result = run("let mut knots = [1, 2];\nfor k in &knots { knots[0] = *k; }", commands);
    if (result.kind !== "error") throw new Error("expected an error");
    expect(result.diagnostics[0]?.plain).toBe(
      "the for loop is still going through knots. So knots cannot be changed on line 2.",
    );
  });
});
