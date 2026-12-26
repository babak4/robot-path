import { braces, bracketed } from "./writer.mjs";

// match on numbers and on true or false, with |, ranges, names and _.

function pattern(g, type) {
  if (type === "bool") return g.pick(["true", "false"]);
  const number = () => (type === "i32" && g.chance(0.2) ? `-${g.int(5)}` : String(g.int(6)));
  const ways = [
    number,
    number,
    () => {
      const low = g.int(4);
      return `${low}..=${low + g.int(4)}`;
    },
    () => `${number()} | ${number()}`,
  ];
  return g.pick(ways)();
}

// What an arm gives. A block needs no comma after it.
function arm(g, depth, type) {
  if (g.chance(0.35)) return g.block(depth + 1, type);
  return `${bracketed(g.value(type, depth + 1))},`;
}

function match(g, depth, type) {
  const on = g.pick(["u32", "i32", "bool"]);
  const scrutinee = bracketed(g.value(on, depth + 1));
  const lines = [];
  for (let left = 1 + g.int(3); left > 0; left--) {
    lines.push(`${pattern(g, on)} => ${arm(g, depth, type)}`);
  }
  // Most matches end with an arm that takes every other value.
  if (g.chance(0.85)) {
    if (g.chance(0.6)) lines.push(`_ => ${arm(g, depth, type)}`);
    else {
      const name = `m${++g.made}`;
      lines.push(
        g.scoped(() => {
          g.declare(name, on);
          return `${name} => ${arm(g, depth, type)}`;
        }),
      );
    }
  }
  return `match ${scrutinee} ${braces(lines)}`;
}

// Now and then only, so that the other features still have room. It is used only when
// asked for, as it changes every program the others write.
export const patterns = {
  askedFor: true,
  // Other features write a match of their own only when this one is asked for.
  matches: true,
  values(g, type, depth) {
    if (depth > 2 || !["u32", "i32", "bool", "()"].includes(type) || !g.chance(0.2)) return [];
    return [() => match(g, depth, type)];
  },
  statements(g, depth) {
    if (depth > 2 || !g.chance(0.5)) return [];
    return [() => match(g, depth, "()")];
  },
};
