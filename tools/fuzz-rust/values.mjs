import { assignment, COMPARISONS, NAMES, notZero, NUMBERS } from "./writer.mjs";

// Plain values, variables and Ferro's commands.

function number(g, type) {
  const size = g.random();
  if (size < 0.75) return String(g.int(10));
  if (size < 0.92) return g.pick(["10", "12", "100"]);
  if (size < 0.98) return g.pick(["1000", "65536", "1_000", `5${type}`]);
  if (size < 0.995) return g.pick(["100000", "2147483647"]);
  return type === "u32" ? "4294967295" : "-2147483648";
}

// The sums are written so that few of them can overflow or divide by zero: rustc and
// the interpreter both stop there, and then there is nothing to compare.
function sums(g, type, depth) {
  const one = () => g.operand(type, depth + 1);
  const sign = (text) => (g.chance(0.04) ? `\n${text}` : text);
  const ways = [
    () => `${one()} ${sign("+")} ${one()}`,
    () => `${one()} ${sign("+")} ${one()}`,
    () => `(${one()} % 10) ${sign("*")} (${one()} % 10)`,
    () => `${one()} ${g.pick(["/", "%"])} ${notZero(g)}`,
    () => `(${g.value(type, depth + 1)})`,
    // Any sum at all, now and then.
    () => (g.chance(0.3) ? `${one()} ${g.pick(["-", "*", "/", "%"])} ${one()}` : one()),
    () => `!${one()} % 10`,
  ];
  if (type === "u32") ways.push(() => `${one()} % 10 + 10 - ${one()} % 10`);
  else
    ways.push(
      () => `${one()} - ${one()}`,
      () => `-${one()}`,
    );
  return ways;
}

// Values that are (), for where one is wanted or slips in.
function nothing(g, depth) {
  const ways = [() => `walk(${g.value("u32", depth + 1)})`, () => "turn_left()"];
  const variable = g.find((candidate) => candidate.mutable && !candidate.locked);
  if (variable) ways.push(() => assignment(g, variable, depth).slice(0, -1));
  return ways;
}

function truths(g, depth) {
  const compare = () => {
    const type = g.pick(["u32", "u32", "i32", "i32", "bool"]);
    const one = () => g.operand(type, depth + 1);
    return `${one()} ${g.pick(COMPARISONS)}${g.chance(0.04) ? "\n" : " "}${one()}`;
  };
  const one = () => g.operand("bool", depth + 1);
  return [
    compare,
    compare,
    compare,
    () => `${one()} ${g.pick(["&&", "||"])} ${one()}`,
    () => `!${one()}`,
  ];
}

function declaration(g, depth) {
  const type = g.pick(g.types);
  const old = g.find((variable) => !variable.locked);
  const name = old && g.chance(0.2) ? old.name : g.pick(NAMES);
  const mutable = g.chance(0.5);
  const value = g.value(type, depth);
  g.declare(name, type, { mutable });
  const annotation = g.chance(0.4) ? `: ${type}` : "";
  return `let ${mutable ? "mut " : ""}${name}${annotation} = ${value};`;
}

export const values = {
  types: ["u32", "i32", "bool"],
  literal: (g, type) => (type === "bool" ? g.pick(["true", "false"]) : number(g, type)),
  values(g, type, depth) {
    if (type === "bool") return truths(g, depth);
    if (NUMBERS.includes(type)) return sums(g, type, depth);
    return type === "()" ? nothing(g, depth) : [];
  },
  statements(g, depth) {
    const declare = () => declaration(g, depth);
    const walk = () => `walk(${g.value("u32", depth)});`;
    const turn = () => g.pick(["turn_left();", "turn_right();"]);
    const ways = [declare, declare, declare, walk, walk, turn];
    const variable = g.find((candidate) => candidate.mutable && !candidate.locked);
    if (variable) {
      const assign = () => assignment(g, variable, depth);
      ways.push(assign, assign, assign);
    }
    return ways;
  },
};
