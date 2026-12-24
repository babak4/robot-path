import { describe, expect, it } from "vitest";
import { command } from "./commands";
import { run, type CommandSignature } from "./index";

const commands: CommandSignature[] = [
  command("fn walk(tiles: u32)"),
  command("fn turn_left()"),
  command("fn turn_right()"),
  command("fn next_beep() -> u32"),
];

function errors(source: string) {
  const result = run(source, commands);
  if (result.kind !== "error") throw new Error(`expected errors, got ${result.kind}`);
  return result.diagnostics;
}

function result(source: string) {
  const ran = run(source, commands);
  if (ran.kind !== "trace") throw new Error(`expected a trace, got ${ran.kind}`);
  return ran;
}

const STEP_3_5 = `for i in 0..4 {
  match next_beep() {
    1 => walk(2),
    2 => turn_left(),
    3 => turn_right(),
    _ => {}
  }
}`;

describe("match", () => {
  it("says, with the player's name, which numbers a match leaves out", () => {
    const [error] = errors(
      "let beeps: u32 = 2;\nmatch beeps {\n  1 => walk(2),\n  2 => turn_left(),\n}",
    );
    expect(error).toMatchObject({
      code: "E0004",
      message: "non-exhaustive patterns: `0_u32` and `3_u32..=u32::MAX` not covered",
      plain:
        "beeps can be other numbers too, and this match says nothing about them. Add _ => {} at the end.",
      span: { line: 2 },
    });
  });

  it("names a command by its call, and asks for a value when the match gives one", () => {
    const [error] = errors("let d = match next_beep() {\n  1 => 2,\n};\nwalk(d);");
    expect(error?.plain).toBe(
      "next_beep() can be other numbers too, and this match says nothing about them. " +
        "Add an arm with _ at the end, to give a value for every other number.",
    );
  });

  it("says which of true and false is left out", () => {
    const [error] = errors("let ready = true;\nmatch ready {\n  true => walk(1),\n}");
    expect(error?.message).toBe("non-exhaustive patterns: `false` not covered");
    expect(error?.plain).toBe(
      "ready can also be false, and this match says nothing about that. Add an arm for false.",
    );
  });

  it("gives at most three values, and counts the rest", () => {
    const source = "let n: u32 = 3;\nmatch n {\n  0 => {}\n  2 => {}\n  4 => {}\n  6 => {}\n}";
    expect(errors(source)[0]?.message).toBe(
      "non-exhaustive patterns: `1_u32`, `3_u32`, `5_u32` and 1 more not covered",
    );
  });

  it("explains a pattern of the wrong kind and arms that differ", () => {
    const [pattern] = errors("match next_beep() {\n  true => walk(2),\n  _ => {}\n}");
    expect(pattern?.plain).toBe(
      "next_beep() is a u32, so each pattern must be too. This one is true or false.",
    );
    const [arms] = errors("let b = true;\nlet d = match b {\n  true => 1,\n  false => false,\n};");
    expect(arms?.plain).toBe(
      "every arm of a match must give the same kind of value. The ones before give a whole number, and this one gives true or false.",
    );
  });

  it("runs the arm whose pattern takes the value", () => {
    const beeps = [1, 2, 1, 1];
    let at = 0;
    const host = (event: { command: string | null }) =>
      event.command === "next_beep" ? (beeps[at++] ?? 0) : null;
    const ran = run(STEP_3_5, commands, { host });
    if (ran.kind !== "trace") throw new Error(ran.kind);
    const moves = ran.events
      .map((event) => event.command)
      .filter((name) => name !== null && name !== "next_beep");
    expect(moves).toEqual(["walk", "turn_left", "walk", "walk"]);
  });

  it("binds a name, matches ranges and alternatives, and gives a value", () => {
    const ran = result(
      "for i in 0..5 {\n  let d = match i {\n    0 | 1 => 1,\n    2..=3 => 2,\n    n => n * 10,\n  };\n  walk(d);\n}",
    );
    const walks = ran.events.filter((event) => event.command === "walk");
    expect(walks.map((event) => event.args[0])).toEqual([1, 1, 2, 2, 40]);
  });

  it("gives text when every arm is text in quotes, and refuses other text", () => {
    const send = [...commands, command("fn send(message: &str)")];
    const ran = run(
      'let n = 2;\nlet word = match n {\n  1 => "one",\n  _ => "many",\n};\nsend(word);',
      send,
    );
    if (ran.kind !== "trace") throw new Error(`expected a trace, got ${ran.kind}`);
    expect(ran.events.find((event) => event.command === "send")?.args).toEqual(["many"]);
    const owned =
      'let s = String::from("a");\nlet n = 2;\nlet word = match n {\n  1 => s.trim(),\n  _ => "many",\n};\nsend(word);';
    expect(run(owned, send).kind).toBe("unsupported");
  });

  it("leaves guards unsupported", () => {
    const ran = run("let n: u32 = 1;\nmatch n {\n  m if m > 0 => walk(m),\n  _ => {}\n}", commands);
    expect(ran.kind).toBe("unsupported");
  });
});
