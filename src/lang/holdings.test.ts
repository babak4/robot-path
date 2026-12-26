import { describe, expect, it } from "vitest";
import { command, run } from "./index";

const commands = [
  command("fn pick_up() -> Crate"),
  command("fn scan(item: &Crate)"),
  command("fn give_to_drone(item: Crate)", "the drone"),
  command("fn take_lamp() -> Lamp"),
  command("fn read(lamp: &Lamp)"),
  command("fn charge(lamp: &mut Lamp)"),
  command("fn walk(tiles: u32)"),
];

// What each event says: its line, then "item: owner" and who borrows it.
function held(source: string) {
  const result = run(source, commands);
  if (result.kind !== "trace") throw new Error(`Not a program: ${JSON.stringify(result)}`);
  return result.events.map(({ span, holdings }) => {
    const items = holdings.map(({ item, owner, borrowedBy }) => {
      const by = borrowedBy.map(({ name, mutable }) => `${mutable ? "&mut" : "&"} ${name}`);
      return `${item.type} ${item.id}: ${[owner, ...by].join(", ")}`;
    });
    return `${span.line} ${items.join("; ")}`.trim();
  });
}

describe("who holds what", () => {
  it("gives 4.3's crate to crate_a, and then to the drone", () => {
    const source = "let crate_a = pick_up();\nscan(&crate_a);\nwalk(3);\ngive_to_drone(crate_a);";
    expect(held(source)).toEqual([
      "1 Crate 1: crate_a",
      "2 Crate 1: crate_a, & scan",
      "3 Crate 1: crate_a",
      "4 Crate 1: the drone",
    ]);
  });

  it("ends a borrow at its last use, so 5.4's reader lets go before charger starts", () => {
    const source =
      "let mut lamp = take_lamp();\nlet reader = &lamp;\nread(reader);\nlet charger = &mut lamp;\ncharge(charger);\nwalk(1);";
    expect(held(source)).toEqual([
      "1 Lamp 1: lamp",
      "2 Lamp 1: lamp, & reader",
      "3 Lamp 1: lamp, & reader",
      "4 Lamp 1: lamp, &mut charger",
      "5 Lamp 1: lamp, &mut charger",
      "6 Lamp 1: lamp",
    ]);
  });

  it("shows two & borrows together", () => {
    const source =
      "let lamp = take_lamp();\nlet first = &lamp;\nlet second = &lamp;\nread(first);\nread(second);";
    expect(held(source)).toEqual([
      "1 Lamp 1: lamp",
      "2 Lamp 1: lamp, & first",
      "3 Lamp 1: lamp, & first, & second",
      "4 Lamp 1: lamp, & first, & second",
      "5 Lamp 1: lamp, & second",
    ]);
  });

  it("follows an item from variable to variable", () => {
    expect(held("let bay_a = pick_up();\nlet bay_b = bay_a;")).toEqual([
      "1 Crate 1: bay_a",
      "2 Crate 1: bay_b",
    ]);
  });

  it("names the function of a variable that is not in the main program", () => {
    const source =
      "fn look(lamp: &Lamp) {\n  read(lamp);\n}\nfn pass(item: Lamp) -> Lamp {\n  walk(1);\n  item\n}\n" +
      "let lamp = take_lamp();\nlook(&lamp);\nlet lamp = pass(lamp);";
    expect(held(source)).toEqual([
      "8 Lamp 1: lamp",
      "9 Lamp 1: lamp, & lamp in look",
      "2 Lamp 1: lamp, & lamp in look",
      "10 Lamp 1: item in pass",
      "5 Lamp 1: item in pass",
      "6 Lamp 1: lamp",
    ]);
  });

  it("shows only the newest &mut when one is lent on", () => {
    const source =
      "fn top_up(lamp: &mut Lamp) {\n  charge(lamp);\n}\nlet mut lamp = take_lamp();\n" +
      "let helper = &mut lamp;\ntop_up(helper);\ncharge(helper);";
    expect(held(source).slice(1)).toEqual([
      "5 Lamp 1: lamp, &mut helper",
      "6 Lamp 1: lamp, &mut lamp in top_up",
      "2 Lamp 1: lamp, &mut lamp in top_up",
      "7 Lamp 1: lamp, &mut helper",
    ]);
  });

  it("keeps a borrow for as long as a loop uses it", () => {
    const source =
      "let lamp = take_lamp();\nlet reader = &lamp;\nfor i in 0..2 {\n  read(reader);\n}\nwalk(1);";
    const lines = held(source);
    expect(lines.filter((line) => line.startsWith("4"))).toEqual([
      "4 Lamp 1: lamp, & reader",
      "4 Lamp 1: lamp, & reader",
    ]);
    expect(lines.at(-1)).toBe("6 Lamp 1: lamp");
  });

  it("is still told when the run hits the tick limit", () => {
    expect(held("let lamp = take_lamp();\nwhile true {\n  read(&lamp);\n}").at(-2)).toContain(
      "Lamp 1: lamp",
    );
  });

  it.each([
    [
      "a function",
      "fn keep(all: &mut Vec<Lamp>, one: Lamp) { all.push(one); }\nlet mut all = Vec::new();\n" +
        "keep(&mut all, take_lamp());\nkeep(&mut all, take_lamp());",
      "all in keep",
    ],
    [
      "a method",
      "struct Shelf { all: Vec<Lamp> } impl Shelf { fn keep(&mut self, one: Lamp) { self.all.push(one); } }\n" +
        "let mut shelf = Shelf { all: Vec::new() };\nshelf.keep(take_lamp());\nshelf.keep(take_lamp());",
      "self in keep",
    ],
  ])("ends the borrow of %s when it has returned", (_, source, borrower) => {
    const lines = held(source);
    // The second lamp is taken before the call is made, so the first is not yet lent again.
    const taken = lines.filter((line) => line.startsWith("4 ")).at(0);
    expect(taken).not.toContain(borrower);
    // Inside the call, both are lent.
    expect(lines.at(-1)).toContain(`&mut ${borrower}`);
  });

  it("lends nothing after a call that did nothing", () => {
    const source = "fn leave(lamp: &Lamp) {}\nlet lamp = take_lamp();\nleave(&lamp);\nwalk(1);";
    expect(held(source).at(-1)).toBe("4 Lamp 1: lamp");
  });

  it("takes a dropped crate out of the table", () => {
    const source = "let crate_a = pick_up();\nwalk(1);\ndrop(crate_a);\nwalk(1);";
    expect(held(source)).toEqual(["1 Crate 1: crate_a", "2 Crate 1: crate_a", "3", "4"]);
  });

  it("takes a crate out of the table where its curly brackets end", () => {
    const source = "{\n  let crate_a = pick_up();\n  scan(&crate_a);\n}\nwalk(1);";
    expect(held(source)).toEqual(["2 Crate 1: crate_a", "3 Crate 1: crate_a, & scan", "4", "5"]);
  });
});
