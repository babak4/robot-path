// Drop, clone, * and parts of lists: maps, which can be cloned, a rope that is an array,
// slices of it, and references to numbers that are read and changed with a *.
import { replace } from "./changes.mjs";
import { condition } from "./control.mjs";
import { braces, NAMES } from "./writer.mjs";

const ROPE = "[u32; 6]";
const SLICES = ["&[u32]", "&mut [u32]"];
const NUMBER_REFS = ["&u32", "&mut u32"];

const mutWord = (mutable) => (mutable ? "mut " : "");
const isMut = ({ type }) => type.startsWith("&mut ");
const of = (g, ...types) => g.find(({ type }) => types.includes(type));
const list = (g) => of(g, ROPE, ROPE, ...SLICES);
const ranges = ["..", "..2", "1..", "2..4", "3..", "1..=2", "..=3", "2..2", "0..1"];

function declare(g, type, value, mutable = g.chance(0.5)) {
  const name = g.pick(["rope", "part", "map", ...NAMES]);
  g.declare(name, type, { mutable });
  return `let ${mutWord(mutable)}${name} = ${value};`;
}

function newRope(g) {
  const value = g.pick(["take_rope()", "[1, 2, 3, 4, 5, 6]", "[7; 6]"]);
  return declare(g, ROPE, value, g.chance(0.7));
}

const newMap = (g) => declare(g, "Map", "take_map()", g.chance(0.6));

function newNumber(g) {
  return declare(g, "u32", `${g.int(9)}u32`, g.chance(0.7));
}

const index = (g) => {
  const at = g.random();
  if (at < 0.85) return String(g.int(2));
  const variable = of(g, "usize")?.name;
  return variable ?? "1 + 1";
};

// & or &mut, mostly one that the list allows.
const lending = (g, target) => {
  const can = target.mutable || isMut(target);
  return `&${(can ? g.chance(0.5) : g.chance(0.08)) ? "mut " : ""}`;
};

// A part of a list, held in a variable.
function cut(g) {
  const target = list(g);
  if (!target) return newRope(g);
  const and = lending(g, target);
  return declare(g, `${and}[u32]`, `${and}${target.name}[${g.pick(ranges)}]`, g.chance(0.15));
}

// One item of a list, or a number, held by reference.
function point(g) {
  const target = g.chance(0.5) ? list(g) : of(g, "u32");
  if (!target) return newNumber(g);
  const part = target.type === "u32" ? target.name : `${target.name}[${index(g)}]`;
  const and = lending(g, target);
  return declare(g, `${and}u32`, `${and}${part}`, g.chance(0.15));
}

function useList(g) {
  const target = list(g);
  if (!target) return newRope(g);
  const { name, type } = target;
  const lent = type === ROPE ? `&${name}` : name;
  const changes = target.mutable || isMut(target) || g.chance(0.08);
  const ways = [
    () => `tie(${lent});`,
    () => `tie(&${name}[${g.pick(ranges)}]);`,
    () => `walk(${name}[${index(g)}]);`,
    () => declare(g, "usize", `${name}.len()`),
    () => `for v in ${lent} ${braces([g.pick(["walk(*v);", "let w = *v + 1;", "tune(v + 1);"])])}`,
    () => `for v in &${name}[${g.pick(ranges)}] { walk(*v); }`,
  ];
  if (changes) {
    const lentMut = type === ROPE ? `&mut ${name}` : name;
    ways.push(
      () => `mark(${lentMut});`,
      () => `mark(&mut ${name}[${g.pick(ranges)}]);`,
      () => `${name}[${index(g)}] = ${g.int(9)};`,
      () => `${name}[${index(g)}] += ${name}[${index(g)}];`,
      () => `for v in ${lentMut} { *v ${g.pick(["+=", "=", "*="])} ${g.int(4)}; }`,
      () => `for v in &mut ${name}[${g.pick(ranges)}] { *v += 1; }`,
    );
  }
  if (g.parts?.has("total")) ways.push(() => `walk(total(${lent}));`);
  if (g.parts?.has("fill") && changes) {
    ways.push(() => `fill(&mut ${name}[${g.pick(ranges)}], 2);`);
  }
  if (g.parts?.has("tail")) {
    ways.push(() => declare(g, "&[u32]", `tail(${lent})`));
    ways.push(() => `tie(tail(${lent}));`);
  }
  return g.pick(ways)();
}

function useNumber(g) {
  const target = of(g, ...NUMBER_REFS);
  if (!target) return point(g);
  const { name } = target;
  const other = of(g, "u32", "u32", ...NUMBER_REFS) ?? target;
  const value = other.type === "u32" ? other.name : `*${other.name}`;
  const ways = [
    () => `walk(*${name});`,
    () => `walk(*${name} + ${value});`,
    () => declare(g, "u32", `*${name}`),
    () => `if *${name} ${g.pick(["==", ">", "<="])} ${value} ${braces([`walk(${value});`])}`,
    () => `match *${name} { 1 => walk(1), 2 | 3 => {}, _ => walk(*${name}) }`,
  ];
  if (!isMut(target)) ways.push(() => `walk(${name} + ${value});`);
  if (isMut(target) || g.chance(0.08)) {
    ways.push(
      () => `*${name} = ${value};`,
      () => `*${name} += ${g.int(5)};`,
      () => `*${name} %= ${1 + g.int(5)};`,
      () => declare(g, "&mut u32", `&mut *${name}`),
      () => declare(g, "&u32", `&*${name}`),
    );
    if (g.parts?.has("bumped")) ways.push(() => `bumped(${name});`);
  }
  return g.pick(ways)();
}

function useMap(g) {
  const target = of(g, "Map", "Map", "&Map");
  if (!target) return newMap(g);
  const { name, type } = target;
  const lent = type === "Map" ? `&${name}` : name;
  const ways = [
    () => `read(${lent});`,
    () => declare(g, "Map", `${name}.clone()`),
    () => `pack(${name}.clone());`,
    () => `read(&${name}.clone());`,
  ];
  if (type === "Map") {
    ways.push(
      () => `pack(${name});`,
      () => declare(g, "Map", name),
      () => declare(g, "&Map", `&${name}`),
    );
    if (target.mutable || g.chance(0.08)) {
      ways.push(
        () => `draw_route(&mut ${name});`,
        () => `${name} = take_map();`,
      );
    }
  }
  if (g.parts?.has("copied")) ways.push(() => declare(g, "Map", `copied(${lent})`));
  return g.pick(ways)();
}

// Something let go of, by drop or by the end of its curly brackets.
function letGo(g, depth) {
  const target = g.find(({ type }) => type !== "()" && g.chance(type === "Map" ? 1 : 0.4));
  const made = (name, value) => `let ${name} = ${value};`;
  const inside = () => {
    const lines = [made("one", g.pick(["take_map()", "pick_up()"]))];
    if (g.chance(0.6)) lines.push(made("two", g.pick(["take_map()", "pick_up()", "&take_map()"])));
    if (g.chance(0.3)) lines.push("drop(one);");
    if (g.chance(0.3)) lines.push("let three = one;");
    if (g.chance(0.3)) lines.push("scan(&pick_up());");
    return lines;
  };
  const ways = [
    () => braces(inside()),
    () => `for i in 0..2 ${braces([...inside(), `if ${condition(g, depth)} { continue; }`])}`,
    () => `if ${condition(g, depth)} ${braces(inside())}`,
    () => "drop(take_map());",
    () => "read(&take_map());",
  ];
  if (g.parts?.has("lose")) {
    ways.push(
      () => "lose(take_map(), pick_up(), true);",
      () => "lose(take_map(), pick_up(), false);",
    );
  }
  if (target) {
    ways.push(
      () => `drop(${target.name});`,
      () => `drop(${target.name});`,
      () => `if ${condition(g, depth)} { drop(${target.name}); }`,
    );
  }
  return g.pick(ways)();
}

const HELPERS = {
  total: "fn total(q: &[u32]) -> u32 { let mut sum = 0; for v in q { sum += *v % 9; } sum }",
  fill: "fn fill(q: &mut [u32], n: u32) { for i in 0..q.len() { q[i] = n; } }",
  tail: "fn tail(q: &[u32]) -> &[u32] { &q[q.len() / 2..] }",
  bumped: "fn bumped(q: &mut u32) { *q += 1; }",
  copied: "fn copied(q: &Map) -> Map { q.clone() }",
  lose: "fn lose(p: Map, q: Crate, b: bool) { let r = pick_up(); if b { return; } pack(p); }",
};

export const parts = {
  literals: ["Map"],
  literal: () => "take_map()",
  items(g) {
    g.parts = new Set();
    const items = [];
    for (const [name, text] of Object.entries(HELPERS)) {
      if (!g.chance(0.3)) continue;
      g.parts.add(name);
      if (g.chance(0.3)) items.push(text);
      else g.fixed.push(text);
    }
    return items;
  },
  statements(g, depth) {
    // One way among the others, so that the older features are still written as often.
    const ways = [newRope, newMap, newNumber, cut, cut, point, point, letGo, letGo];
    ways.push(useList, useList, useList, useList, useNumber, useNumber, useNumber, useMap, useMap);
    const one = () => g.pick(ways)(g, depth);
    return [one, one, one];
  },
  changes: [
    // A * lost, or one too many.
    replace(
      (token, at, all) =>
        token === "*" && /[(=\s]$/.test(all[at - 1] ?? " ") && all[at + 1] !== " ",
      () => "",
    ),
    replace(
      (token, at, all) =>
        /^[a-z]/.test(token) && all[at - 1] === "(" && /^[),]$/.test(all[at + 1] ?? ""),
      (g, token) => `*${token}`,
    ),
    // A & lost before a part.
    replace(
      (token, at, all) => token === "&" && all[at + 1] !== "mut" && all[at + 2] === "[",
      () => "",
    ),
  ],
};
