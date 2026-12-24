// What every feature writes programs with.

export const NAMES = ["a", "b", "n", "x", "y", "count", "total", "steps"];
export const NUMBERS = ["u32", "i32"];
export const COMPARISONS = ["==", "!=", "<", ">", "<=", ">="];

const indent = (text) => text.replace(/^/gm, "  ");
export const braces = (lines) => (lines.length === 0 ? "{}" : `{\n${indent(lines.join("\n"))}\n}`);
// A value that starts like a statement has to go in brackets in some places.
export const startsLikeStatement = (text) => /^(if\b|loop\b|match\b|\{)/.test(text);
export const bracketed = (text) => (startsLikeStatement(text) ? `(${text})` : text);

export const notZero = (g) => String(1 + g.int(9));

export function assignment(g, variable, depth) {
  const { name, type } = variable;
  const value = () => g.value(type, depth + 1);
  if (!NUMBERS.includes(type) || g.chance(0.35)) return `${name} = ${value()};`;
  const ways = [
    () => `${name} += ${value()};`,
    () => `${name} /= ${notZero(g)};`,
    () => `${name} %= ${notZero(g)};`,
    () => (g.chance(0.3) ? `${name} *= ${g.int(4)};` : `${name} += ${notZero(g)};`),
    // Never below zero for a u32.
    () => (type === "u32" ? `${name} -= ${name} % ${notZero(g)};` : `${name} -= ${value()};`),
  ];
  return g.pick(ways)();
}

export class Writer {
  variables = [];
  functions = [];
  loops = 0; // how many loops we are inside
  result = "()"; // what return has to give here
  made = 0; // for names that are used only once
  slip = 0; // how often a value of the wrong kind is written
  stray = false; // whether instructions are written where no run can reach them
  keepers = new Set(); // the helper functions of borrows.mjs that are in the program
  fixed = []; // fn items that are added after the changes, so that none breaks them

  constructor(random, features) {
    this.random = random;
    this.features = features;
    this.types = features.flatMap((feature) => feature.types ?? []);
  }

  int(n) {
    return Math.floor(this.random() * n);
  }

  pick(list) {
    return list[this.int(list.length)];
  }

  chance(p) {
    return this.random() < p;
  }

  // The ways that all the features have of writing something.
  ways(part, ...args) {
    return this.features.flatMap((feature) => feature[part]?.(this, ...args) ?? []);
  }

  declare(name, type, { mutable = false, locked = false } = {}) {
    this.variables.push({ name, type, mutable, locked });
  }

  // One of the variables in sight that passes the test.
  find(test) {
    const seen = new Map(this.variables.map((variable) => [variable.name, variable]));
    const found = [...seen.values()].filter(test);
    return found.length === 0 ? undefined : this.pick(found);
  }

  // Forgets the variables that write declares.
  scoped(write) {
    const before = this.variables.length;
    const text = write();
    this.variables.length = before;
    return text;
  }

  inLoop(write) {
    this.loops += 1;
    const text = write();
    this.loops -= 1;
    return text;
  }

  value(wanted, depth, mayslip = true) {
    const slips = mayslip && this.chance(this.slip);
    const type = slips ? this.pick([...this.types, "()"]) : wanted;
    if (depth < 3 && this.chance(0.55)) {
      const ways = this.ways("values", type, depth);
      if (ways.length > 0) return this.pick(ways)();
    }
    const variable = this.find((candidate) => candidate.type === type);
    if (variable && this.chance(0.7)) return variable.name;
    for (const feature of this.features) {
      // literals: types that a feature can write but that others do not make variables of.
      if (feature.types?.includes(type) || feature.literals?.includes(type)) {
        return feature.literal(this, type);
      }
    }
    return "()";
  }

  // A value with a sign next to it, usually in brackets when it has more than one part.
  operand(type, depth) {
    // rustc's words for a sum of the wrong kinds are not copied, so no slips here.
    const text = this.value(type, depth, false);
    if (/^\w+(\([\w, ]*\))?$/.test(text) && !/^(return|break|continue)$/.test(text)) return text;
    // A few sums are left bare, to compare which sign binds first.
    if (NUMBERS.includes(type) && !startsLikeStatement(text) && this.chance(0.15)) return text;
    return `(${text})`;
  }

  statement(depth) {
    return this.pick(this.ways("statements", depth))();
  }

  statements(depth, most) {
    const lines = [];
    for (let left = depth > 3 ? 0 : this.int(most + 1); left > 0; left--) {
      lines.push(this.statement(depth));
    }
    return lines;
  }

  // A jump out of where we are.
  jump(depth) {
    if (this.loops > 0 && this.chance(0.8)) return this.pick(["break;", "continue;"]);
    if (this.result === "()") return "return;";
    return `return ${this.value(this.result, depth + 1)};`;
  }

  // Now and then an instruction to write after a jump, where no run can reach it. Most of
  // them change a variable, as rustc knows more about one that is never changed.
  leftovers(depth) {
    return this.scoped(() => {
      if (!this.stray || !this.chance(0.5)) return [];
      const variable = this.find((candidate) => candidate.mutable && !candidate.locked);
      if (variable && this.chance(0.8)) return [assignment(this, variable, depth)];
      return [this.statement(depth + 1)];
    });
  }

  // A block in curly brackets that gives a value of the type.
  block(depth, type = "()") {
    return this.scoped(() => {
      const lines = this.statements(depth, depth > 1 ? 1 : 2);
      // A block of () that always jumps mostly leaves code after it out of reach.
      if ((this.stray || type !== "()") && this.chance(this.stray ? 0.05 : 0.02)) {
        lines.push(this.jump(depth), ...this.leftovers(depth));
      } else if (type !== "()") lines.push(this.value(type, depth));
      if (lines.length === 1 && !lines[0].includes("\n") && this.chance(0.5)) {
        return `{ ${lines[0]} }`;
      }
      return braces(lines);
    });
  }

  program() {
    const items = this.ways("items");
    this.variables = [];
    const lines = [this.statement(0)];
    for (let left = this.int(6); left > 0; left--) lines.push(this.statement(0));
    for (const item of items) lines.splice(this.int(lines.length + 1), 0, item);
    return lines.join("\n");
  }
}
