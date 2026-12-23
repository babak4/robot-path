// Crates, which move when they are given away, values that are made before they have
// one, and changes to values that were made without mut.
import { condition } from "./control.mjs";
import { replace } from "./changes.mjs";
import { assignment, braces, NAMES } from "./writer.mjs";

const isCrate = (variable) => variable.type === "Crate";
// A change asks for mut. One in eight goes to a value that was made without it.
const changeable = (g) => (variable) => !variable.locked && (variable.mutable || g.chance(0.1));

// Ways to do something with a crate that is in sight.
function uses(g) {
  const crate = () => g.find(isCrate)?.name;
  // Mostly a mut one, as only that can be lent out for changes.
  const fixable = () => (g.chance(0.85) && g.find((v) => isCrate(v) && v.mutable)?.name) || crate();
  const give = () => `give(${crate()})`;
  const scan = () => `scan(&${crate()})`;
  return [
    give,
    give,
    scan,
    scan,
    scan,
    () => `repair(&mut ${fixable()})`,
    () => `repair(&mut ${fixable()})`,
    () => `scan(&mut ${fixable()})`,
  ];
}

// An instruction that reads the value.
function reading(g, name, type) {
  if (type === "Crate") return g.pick([`give(${name});`, `scan(&${name});`, `let w = ${name};`]);
  if (type === "bool") return g.pick([`if ${name} {}`, `let w = !${name};`]);
  return g.pick([`walk(${name});`, `let w = ${name};`, `${name} += 1;`]);
}

// A let with no value, and most of the time something that gives it one, in one of the
// shapes that rustc tells apart.
function later(g, depth) {
  const type = g.pick(g.types);
  const name = g.pick(NAMES);
  const mutable = g.chance(0.25);
  const value = () => `${name} = ${g.value(type, depth + 1)};`;
  const test = () => condition(g, depth);
  const jump = () => g.jump(depth);
  const read = () => reading(g, name, type);
  const shapes = [
    () => [],
    () => [value()],
    () => [value()],
    () => [`if ${test()} ${braces([value()])} else ${braces([value()])}`],
    () => [`if ${test()} ${braces([value()])} else ${braces([value()])}`],
    () => [`if ${test()} ${braces([value()])} else ${braces([jump()])}`],
    () => [`if ${test()} ${braces([value()])}`],
    () => [`if ${test()} ${braces([])} else ${braces([value()])}`],
    () => [`if ${test()} ${braces([value().slice(0, -1)])}`],
    () => [`if ${test()} ${braces([`if ${test()} ${braces([value()])}`])}`],
    () => [`if ${test()} ${braces([read(), value()])}`],
    () => [`if ${test()} ${braces([read()])}`, value()],
    () => [read(), value()],
    () => [`loop ${braces([value(), "break;"])}`],
    () => [`loop ${braces([`if ${test()} ${braces([read(), value()])}`, "break;"])}`],
    () => [`while ${test()} ${braces([value(), "break;"])}`],
    () => [`for i${++g.made} in 0..2 ${braces([value()])}`],
  ];
  // Written before the variable is declared, as the value cannot use it.
  const after = g.pick(shapes)();
  g.declare(name, type, { mutable });
  // With no value and no type, rustc may not be able to tell the type.
  const annotation = after.length === 0 || g.chance(0.85) ? `: ${type}` : "";
  return [`let ${mutable ? "mut " : ""}${name}${annotation};`, ...after].join("\n");
}

function newCrate(g) {
  const name = g.pick(NAMES);
  const mutable = g.chance(0.5);
  g.declare(name, "Crate", { mutable });
  return `let ${mutable ? "mut " : ""}${name} = pick_up();`;
}

// A move of one variable into another.
function handOver(g) {
  const from = g.find(isCrate).name;
  const name = g.pick(NAMES);
  g.declare(name, "Crate", { mutable: g.chance(0.3) });
  return `let ${g.variables.at(-1).mutable ? "mut " : ""}${name} = ${from};`;
}

// Gives a crate away in a way that rustc accepts, unless a change spoils it.
function giveSafely(g) {
  const mine = g.find((v) => isCrate(v) && v.mutable && !v.locked)?.name;
  const name = g.pick(NAMES);
  const fresh = [`let ${name} = pick_up();`, `scan(&${name});`, `give(${name});`];
  return g.pick([braces(fresh), ...(mine ? [`give(${mine});\n${mine} = pick_up();`] : [])]);
}

export const moves = {
  types: ["Crate"],
  literal: () => "pick_up()",
  values(g, type) {
    if (type !== "()" || !g.find(isCrate)) return [];
    return uses(g);
  },
  statements(g, depth) {
    const ways = [() => newCrate(g), () => later(g, depth), () => giveSafely(g)];
    if (g.find(isCrate)) {
      const use = () => `${g.pick(uses(g))()};`;
      ways.push(
        use,
        use,
        use,
        use,
        use,
        () => handOver(g),
        () => `${g.find(isCrate).name};`,
      );
    } else {
      ways.push(
        () => newCrate(g),
        () => newCrate(g),
      );
    }
    const variable = g.find(changeable(g));
    if (variable) ways.push(() => assignment(g, variable, depth));
    return ways;
  },
  changes: [
    // A value lent in the wrong way, or not at all.
    replace(
      (token, index, list) => token === "&" && list[index + 1] !== "mut",
      () => "",
    ),
    (g, list) => {
      const text = list.join("");
      const places = [...text.matchAll(/&(mut )?(?!mut )(?=[a-z])/g)];
      if (places.length === 0) return null;
      const { 0: found, index } = g.pick(places);
      const other = found === "&" ? "&mut " : "&";
      return [text.slice(0, index), other, text.slice(index + found.length)];
    },
    // A let that has lost its value. Its name is used again, so that rustc may still be
    // able to tell its type.
    (g, list) => {
      const text = list.join("");
      const places = [...text.matchAll(/(let (?:mut )?(\w+))( = [^;{]*)(?=;)/g)].filter(
        ({ 0: found, 2: name, index }) =>
          new RegExp(`\\b${name}\\b`).test(text.slice(index + found.length)),
      );
      if (places.length === 0) return null;
      const { 0: found, 1: start, index } = g.pick(places);
      return [text.slice(0, index), start, text.slice(index + found.length)];
    },
    // A mut too many or too few.
    (g, list) => {
      const places = [...list.join("").matchAll(/let (mut )?/g)];
      if (places.length === 0) return null;
      const { 0: found, index } = g.pick(places);
      const text = list.join("");
      const other = found === "let " ? "let mut " : "let ";
      return [text.slice(0, index), other, text.slice(index + found.length)];
    },
  ],
};
