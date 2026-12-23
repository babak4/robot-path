// Writes random programs in the language of the game, for fuzz.mjs to compare with rustc.
// Most are well formed and come to an end. More than half are then broken with one small
// change, or a few. The same random numbers always give the same program.
//
// To add a feature, such as moves or borrows, add an entry to FEATURE_SETS with any of:
//   types                     kinds of value it brings, such as "Crate"
//   literal(g, type)          a value of one of its types, with nothing inside it
//   values(g, type, depth)    ways to write a bigger value, as a list of functions
//   statements(g, depth)      ways to write a statement, as a list of functions. List one
//                             twice to have it written more often.
//   items(g)                  fn items for the top level of the program
//   changes                   ways to break a program: (g, tokens) => new tokens, or null
// g is the Writer below. It keeps the variables in sight (declare, find, scoped), and
// writes values, statements and blocks of every feature that was asked for. A feature
// has to be in FEATURES for the fuzzer to use it.

const NAMES = ["a", "b", "n", "x", "y", "count", "total", "steps"];
const NUMBERS = ["u32", "i32"];
const COMPARISONS = ["==", "!=", "<", ">", "<=", ">="];

// A random number from 0 to 1, from a seed and the number of the program.
export function seeded(seed, index) {
  let state = (Math.imul(seed, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const indent = (text) => text.replace(/^/gm, "  ");
const braces = (lines) => (lines.length === 0 ? "{}" : `{\n${indent(lines.join("\n"))}\n}`);
// A value that starts like a statement has to go in brackets in some places.
const startsLikeStatement = (text) => /^(if\b|loop\b|\{)/.test(text);
const bracketed = (text) => (startsLikeStatement(text) ? `(${text})` : text);

class Writer {
  variables = [];
  functions = [];
  loops = 0; // how many loops we are inside
  result = "()"; // what return has to give here
  made = 0; // for names that are used only once
  slip = 0; // how often a value of the wrong kind is written
  stray = false; // whether instructions are written where no run can reach them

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
      if (feature.types?.includes(type)) return feature.literal(this, type);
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

// Plain values, variables and Ferro's commands.

function number(g, type) {
  const size = g.random();
  if (size < 0.75) return String(g.int(10));
  if (size < 0.92) return g.pick(["10", "12", "100"]);
  if (size < 0.98) return g.pick(["1000", "65536", "1_000", `5${type}`]);
  if (size < 0.995) return g.pick(["100000", "2147483647"]);
  return type === "u32" ? "4294967295" : "-2147483648";
}

const notZero = (g) => String(1 + g.int(9));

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

function assignment(g, variable, depth) {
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

const values = {
  types: ["u32", "i32", "bool"],
  literal: (g, type) => (type === "bool" ? g.pick(["true", "false"]) : number(g, type)),
  values(g, type, depth) {
    if (type === "bool") return truths(g, depth);
    return NUMBERS.includes(type) ? sums(g, type, depth) : nothing(g, depth);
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

// Blocks, ifs, loops and jumps.

const condition = (g, depth) => bracketed(g.value("bool", depth + 1));

function branches(g, depth, type, needsElse) {
  let text = `if ${condition(g, depth)} ${g.block(depth + 1, type)}`;
  while (g.chance(0.15)) {
    text += ` else if ${condition(g, depth)} ${g.block(depth + 1, type)}`;
  }
  if (needsElse || g.chance(0.4)) text += ` else ${g.block(depth + 1, type)}`;
  return text;
}

// A loop with a counter that only the loop itself changes, so that it comes to an end.
function counted(g, depth, endless) {
  const name = `k${++g.made}`;
  g.declare(name, "u32", { mutable: true, locked: true });
  const turns = 1 + g.int(3);
  const body = g.scoped(() => g.inLoop(() => g.statements(depth + 1, 2)));
  const start = `let mut ${name} = 0;\n`;
  // The counter goes up first, so that a continue cannot miss it.
  if (!endless) return `${start}while ${name} < ${turns} ${braces([`${name} += 1;`, ...body])}`;
  const leave = `if ${name} > ${turns} {\n  break;\n}`;
  return `${start}loop ${braces([`${name} += 1;`, leave, ...body])}`;
}

function range(g, depth) {
  const type = g.pick(NUMBERS);
  const end = (most) => {
    if (g.chance(0.6)) return String(g.int(most));
    return `${g.operand(type, depth + 2)} % ${most}`;
  };
  const [from, sign, to] = [end(3), g.pick(["..", "..="]), end(5)];
  const name = `i${++g.made}`;
  const body = g.scoped(() => {
    g.declare(name, type);
    return g.inLoop(() => g.block(depth + 1));
  });
  return `for ${name} in ${from}${sign}${to} ${body}`;
}

const control = {
  values(g, type, depth) {
    const choose = () => branches(g, depth, type, true);
    const ways = [choose, choose, () => g.block(depth + 1, type)];
    if (type === "()") {
      ways.push(() => `loop ${g.inLoop(() => braces([...g.statements(depth + 1, 1), "break;"]))}`);
      ways.push(
        () => range(g, depth),
        () => branches(g, depth, type, false),
      );
    }
    // Now and then a value that never arrives.
    if (g.chance(g.stray ? 0.1 : 0.005)) {
      const jump = () => g.jump(depth).slice(0, -1);
      ways.push(
        jump,
        () => `(${jump()})`,
        () => `loop ${g.inLoop(() => g.block(depth + 1))}`,
      );
    }
    return ways;
  },
  statements(g, depth) {
    const branch = () => branches(g, depth, "()", false);
    const jump = () => {
      // An endless loop leaves what follows it as much out of reach as a jump does.
      const jumping = [g.chance(0.04) ? "loop {}" : g.jump(depth), ...g.leftovers(depth)];
      if (!g.stray || g.chance(0.7)) return `if ${condition(g, depth)} ${braces(jumping)}`;
      return jumping.join("\n");
    };
    if (depth > 2) return g.loops > 0 ? [jump] : [];
    const loop = () => counted(g, depth, g.chance(0.4));
    const once = () => {
      const test = condition(g, depth);
      const body = g.inLoop(() => braces([...g.statements(depth + 1, 1), "break;"]));
      return `while ${test} ${body}`;
    };
    // Now and then a loop that may never end, up to the tick limit.
    const forever = () => {
      const head = g.chance(0.5) ? "loop" : `while ${condition(g, depth)}`;
      const text = `${head} ${g.inLoop(() => g.block(depth + 1))}`;
      // What follows an endless "loop" is out of reach, unless it stays behind an if.
      if (head !== "loop" || g.stray) return text;
      return `if ${condition(g, depth)} ${braces([text])}`;
    };
    const ways = [branch, branch, branch, loop, loop, () => range(g, depth), () => range(g, depth)];
    ways.push(once, () => g.block(depth + 1), jump);
    if (g.chance(0.15)) ways.push(forever);
    if (g.loops > 0) ways.push(jump, jump);
    return ways;
  },
};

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

const functions = {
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

// Traps for the check on fixed values. A function that nobody calls holds a variable that
// starts at 0, and sums that overflow or divide by zero only while rustc still knows that
// it is 0. rustc reads every function, so it then rejects the program. Loops, jumps and
// changes that no run can reach are what may mislead us about what rustc knows.
function trap(g) {
  const change = () => g.pick(["z = 1;", "z += 1;", "z = z + 1;"]);
  const test = () => g.pick(["c", "c", "c", "!c", "true", "false", "z > 0"]);
  const jump = (inLoop) => g.pick(inLoop ? ["break", "break", "continue", "return"] : ["return"]);
  const block = (depth, inLoop) => {
    const lines = [];
    for (let left = 1 + g.int(3); left > 0; left--) lines.push(part(depth + 1, inLoop));
    return braces(lines);
  };
  const part = (depth, inLoop) => {
    const plain = [
      change,
      () => g.pick(["walk(z - 1);", "walk(6 / z);"]),
      () => `${jump(inLoop)};`,
      () => `${g.chance(0.2) ? "loop {}" : `${jump(inLoop)};`}\n${change()}`,
    ];
    if (depth > 2 || g.chance(0.5)) return g.pick(plain)();
    const nested = [
      () => `if ${test()} ${block(depth, inLoop)}`,
      () => `if ${test()} ${block(depth, inLoop)} else ${block(depth, inLoop)}`,
      () => `loop ${block(depth, true)}`,
      () => `while ${test()} ${block(depth, true)}`,
      () => `for i in 0..3 ${block(depth, true)}`,
      // Jumps in the middle of an expression.
      () => `let a = (${jump(inLoop)}) ${g.pick(["||", "&&"])} { ${change()} true };`,
      () => `let a = ${test()} || { ${jump(inLoop)}; ${change()} true };`,
      () => `walk({ ${jump(inLoop)}; ${change()} 1 });`,
      () => `for i in 0..(${jump(inLoop)}) ${g.chance(0.5) ? "{}" : `{ ${change()} }`}`,
      () => `if (${jump(inLoop)}) { ${change()} }`,
      () => `z ${g.pick(["=", "+="])} { ${jump(inLoop)}; 1 };`,
    ];
    return g.pick(nested)();
  };
  const lines = ["let mut z: u32 = 0;"];
  for (let left = 1 + g.int(2); left > 0; left--) lines.push(part(0, false));
  if (g.chance(0.7)) lines.push("walk(z - 1);");
  return `fn trap(c: bool) ${braces(lines)}`;
}

const traps = {
  // Few of these, as the interpreter does not judge most of them.
  items: (g) => (g.chance(0.02) ? [trap(g)] : []),
};

// Small changes that break a program.

const KEYWORDS = new Set(
  "as break continue else false fn for if in let loop mut return true while".split(" "),
);
const TYPES = ["u32", "i32", "bool"];
const TOKEN = /\s+|[A-Za-z_]\w*|\d\w*|->|\.\.=|\.\.|&&|\|\||[=!<>+\-*/%]=|./g;

export const tokens = (source) => source.match(TOKEN) ?? [];

const isName = (token) =>
  /^[A-Za-z_]/.test(token) && !KEYWORDS.has(token) && !TYPES.includes(token);
const isNumber = (token) => /^\d/.test(token);

// The token before this one that is not a space.
const before = (list, index) => list.slice(0, index).findLast((token) => /\S/.test(token)) ?? "";

// Whether every bracket still has its partner. rustc's words for one that does not are
// not copied, so such a program would be a waste.
function pairs(list) {
  const open = [];
  for (const token of list) {
    if (token === "(" || token === "{") open.push(token === "(" ? ")" : "}");
    else if ((token === ")" || token === "}") && open.pop() !== token) return false;
  }
  return open.length === 0;
}

// The place of one of the tokens that pass the test, or -1.
function place(g, list, test) {
  const places = list.flatMap((token, index) => (test(token, index, list) ? [index] : []));
  return places.length === 0 ? -1 : g.pick(places);
}

// A change that swaps one token for what give returns.
const replace = (test, give) => (g, list) => {
  const at = place(g, list, test);
  return at < 0 ? null : list.with(at, give(g, list[at], list));
};

// Whether the token is on a line that declares a variable.
function inLet(list, index) {
  const start = list.slice(0, index).findLastIndex((token) => token.includes("\n"));
  return list.slice(start + 1, index).includes("let");
}

// A sign swapped for another of its own sort.
const sign = (sort) =>
  replace(
    (token, index, list) => sort.includes(token) && !(token === "=" && inLet(list, index)),
    (g, old) => g.pick(sort.filter((other) => other !== old)),
  );

// A change to the lines.
const lines = (edit) => (g, list) => {
  const all = list.join("").split("\n");
  edit(g, all, g.int(all.length));
  return tokens(all.join("\n"));
};

// The place of the "(" of a call or of a fn's parameters.
const openBracket = (g, list) =>
  place(g, list, (token, index) => token === "(" && isName(list[index - 1] ?? ""));

const CHANGES = [
  // A wrong name, where one is used.
  replace(
    (token, index, list) => isName(token) && !["let", "mut", "fn"].includes(before(list, index)),
    (g, name, list) =>
      g.pick([g.pick(list.filter(isName)), `${name}s`, name.slice(0, -1) || "z", "missing"]),
  ),
  // A wrong type.
  replace(
    (token) => TYPES.includes(token),
    (g, type) => g.pick([...TYPES, "()"].filter((other) => other !== type)),
  ),
  // A wrong value.
  replace(
    (token) => isNumber(token) || token === "true" || token === "false",
    (g) =>
      g.pick([
        "true",
        "()",
        "1",
        "0",
        "-1",
        "4294967296",
        "2147483648",
        "5u32",
        "3i32",
        "1_0",
        "b",
      ]),
  ),
  // A wrong sign.
  sign(["+", "-", "*", "/", "%", "==", "<", "&&"]),
  sign(["+=", "-=", "="]),
  sign(["..", "..="]),
  // One value too many.
  (g, list) => {
    const at = openBracket(g, list);
    if (at < 0) return null;
    const extra = g.pick(["1", "true", "x"]);
    return list.toSpliced(at + 1, 0, list[at + 1] === ")" ? extra : `${extra}, `);
  },
  // One value too few.
  (g, list) => {
    const at = openBracket(g, list);
    if (at < 0 || list[at + 1] === ")") return null;
    let end = at + 1;
    for (let deep = 0; end < list.length; end++) {
      if (deep === 0 && (list[end] === "," || list[end] === ")")) break;
      deep += Number(list[end] === "(") - Number(list[end] === ")");
    }
    return list.toSpliced(at + 1, end - at - (list[end] === "," ? 0 : 1));
  },
  // A forgotten ; or mut, or one of the words and signs that shape the program.
  replace(
    (token) => token === ";",
    () => "",
  ),
  replace(
    (token) => token === ";",
    () => "",
  ),
  replace(
    (token) => token === "mut",
    () => "",
  ),
  replace(
    (token) => ["else", "return"].includes(token),
    () => "",
  ),
  // A result that a fn does not say it gives.
  (g, list) => {
    const at = place(g, list, (token) => token === "->");
    if (at < 0) return null;
    const open = list.indexOf("{", at);
    return open < 0 ? null : list.toSpliced(at, open - at);
  },
  // A ; too many.
  (g, list) => {
    const at = place(g, list, (token) => token === "}" || token === "{" || token === ";");
    return at < 0 ? null : list.toSpliced(at + 1, 0, ";");
  },
  // A pair of round brackets lost.
  (g, list) => {
    const open = place(g, list, (token, index) => token === "(" && !isName(list[index - 1] ?? ""));
    if (open < 0) return null;
    let close = open + 1;
    for (let deep = 0; close < list.length && (deep > 0 || list[close] !== ")"); close++) {
      deep += Number(list[close] === "(") - Number(list[close] === ")");
    }
    return list.toSpliced(close, 1).toSpliced(open, 1);
  },
  // Two lines made into one, without the ; between them.
  (g, list) => {
    const at = place(g, list, (token, index) => token.includes("\n") && list[index - 1] === ";");
    return at < 0 ? null : list.toSpliced(at - 1, 2, " ");
  },
  // A ; after a last value.
  (g, list) => {
    const at = place(g, list, (token, index) => {
      const last = list[index - 1];
      return token.includes("\n") && !!last && ![";", "{", "}"].includes(last);
    });
    return at < 0 ? null : list.toSpliced(at, 0, ";");
  },
  // A sign before a value.
  replace(
    (token, index, list) =>
      (isNumber(token) || (isName(token) && list[index + 1] !== "(")) &&
      !["let", "mut", "fn", "for"].includes(before(list, index)),
    (g, token) => `${g.pick(["!", "!", "-"])}${token}`,
  ),
  // Swapped, repeated, lost and added lines.
  lines((g, all, at) => {
    const other = g.int(all.length);
    [all[at], all[other]] = [all[other], all[at]];
  }),
  lines((g, all, at) => all.splice(g.int(all.length + 1), 0, all[at])),
  lines((g, all, at) => all.splice(at, 1)),
  lines((g, all, at) => {
    // A return that always happens leaves the rest of its block out of reach.
    const leave = g.stray ? ["return;", "return 1;"] : [];
    all.splice(at, 0, g.pick([...leave, "x = 1;", "walk(x);"]));
  }),
];

// A return added behind an if, which leaves what follows it in reach.
control.changes = [
  lines((g, all, at) => all.splice(at, 0, g.pick(["if true { return; }", "if x { return 1; }"]))),
];

// Comments, and instructions that share a line, change where rustc finds things.
const COMMENTS = ["// Ferro waits.", "/* here */", "/* two\nlines */", "/* /* in */ one */"];

function relaid(g, list) {
  let changed = list;
  while (g.chance(0.12)) {
    const at = place(g, changed, (token) => /^\s/.test(token));
    if (at < 0) break;
    const comment = g.pick(COMMENTS);
    // A comment to the end of the line needs a new line after it.
    const text = comment.startsWith("//") ? ` ${comment}\n` : ` ${comment} `;
    const space = g.chance(0.5) ? " " : "\n";
    changed = changed.with(at, changed[at].includes("\n") ? `${text}${space}` : text);
  }
  return changed;
}

export const FEATURE_SETS = { values, control, functions, traps };
export const FEATURES = Object.keys(FEATURE_SETS);

export function generate(random, features) {
  const chosen = features.map((name) => {
    if (!Object.hasOwn(FEATURE_SETS, name)) throw new Error(`There is no feature called ${name}.`);
    return FEATURE_SETS[name];
  });
  const g = new Writer(random, chosen);
  g.stray = g.chance(0.1);
  // Most are broken: by one small change, by a few, or by wrong values here and there.
  const size = g.random();
  if (size >= 0.9) g.slip = 0.03;
  let changes = size < 0.4 || size >= 0.9 ? 0 : size < 0.8 ? 1 : 2 + g.int(2);
  const source = g.program();
  const ways = [...CHANGES, ...chosen.flatMap((feature) => feature.changes ?? [])];
  let list = tokens(source);
  // Some changes find nothing to work on, so try a few times.
  for (let tries = 0; changes > 0 && tries < 20; tries++) {
    const changed = g.pick(ways)(g, list);
    if (!changed || !pairs(changed)) continue;
    list = tokens(changed.join(""));
    changes -= 1;
  }
  return relaid(g, list).join("");
}
