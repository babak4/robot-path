import { condition } from "./control.mjs";
import { braces, NAMES } from "./writer.mjs";

// Functions of the player's own.

// Small numbers for a function that calls itself, so that it soon stops.
function argument(g, type, small, depth) {
  return small ? `${g.operand(type, depth + 1)} % 5` : g.value(type, depth + 1);
}

function call(g, { name, params, small }, depth) {
  return `${name}(${params.map((type) => argument(g, type, small, depth)).join(", ")})`;
}

function recursive(g, name) {
  g.functions.push({ name, params: ["u32"], result: "u32", small: true });
  const own = g.chance(0.5) ? "walk(n);\n  " : "";
  return `fn ${name}(n: u32) -> u32 {\n  if n == 0 {\n    return ${g.int(5)};\n  }\n  ${own}${name}(n - 1) + ${g.int(5)}\n}`;
}

// The lines of a body that gives a value of the type.
function ending(g, result) {
  if (result === "()") return g.chance(0.1) ? ["return;"] : [];
  if (g.chance(0.15)) return [`return ${g.value(result, 1)};`];
  const lines = [];
  if (g.chance(0.2)) {
    const early = braces([`return ${g.value(result, 2)};`]);
    lines.push(`if ${condition(g, 1)} ${early}`);
  }
  lines.push(g.value(result, 1));
  return lines;
}

function item(g, name) {
  if (g.chance(0.12)) return recursive(g, name);
  g.variables = [];
  const params = [];
  const names = NAMES.slice(g.int(NAMES.length - 2));
  for (let left = g.int(3); left > 0; left--) {
    const [name, type] = [names[params.length], g.pick(g.types)];
    params.push({ name, type });
    g.declare(name, type);
  }
  const result = g.chance(0.6) ? g.pick(g.types) : "()";
  g.result = result;
  const body = braces([...g.statements(1, 2), ...ending(g, result)]);
  g.result = "()";
  // Added after its body is written, so that functions do not call each other for ever.
  g.functions.push({ name, params: params.map(({ type }) => type), result });
  const list = params.map((param) => `${param.name}: ${param.type}`).join(", ");
  return `fn ${name}(${list})${result === "()" ? "" : ` -> ${result}`} ${body}`;
}

export const functions = {
  items(g) {
    const count = g.pick([0, 0, 1, 1, 2, 3]);
    return ["f", "g", "h"].slice(0, count).map((name) => item(g, name));
  },
  values(g, type, depth) {
    const fitting = g.functions.filter(({ result }) => result === type);
    if (fitting.length === 0) return [];
    const use = () => call(g, g.pick(fitting), depth);
    return [use, use];
  },
  statements(g, depth) {
    if (g.functions.length === 0) return [];
    const use = () => `${call(g, g.pick(g.functions), depth)};`;
    return [use, use];
  },
};
