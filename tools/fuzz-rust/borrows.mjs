// References: lent, held in variables, lent on, passed to functions of the player's own
// and given back by them. Most references are to the same few variables, so that loans
// cross each other, branches and loops.
import { lines } from "./changes.mjs";
import { condition } from "./control.mjs";
import { braces, NAMES, NUMBERS } from "./writer.mjs";

const REFERENCES = ["&Crate", "&mut Crate", "&u32", "&mut u32", "&i32", "&mut i32"];

const pointee = (type) => type.replace(/^&(mut )?/, "");
const isMutRef = (type) => type.startsWith("&mut ");
const isRef = (variable) => variable.type.startsWith("&");
const isCrate = (variable) => variable.type === "Crate";
const isLendable = (variable) => isCrate(variable) || NUMBERS.includes(variable.type);

// Mostly the one that was declared first, so that loans of it meet.
function favourite(g, test) {
  const seen = new Map(g.variables.map((variable) => [variable.name, variable]));
  const found = [...seen.values()].filter(test);
  if (found.length === 0) return undefined;
  return g.chance(0.5) ? found[0] : g.pick(found);
}

const reference = (g, type) => g.find((v) => v.type === type)?.name;
const anyReference = (g) => favourite(g, isRef);
const crateReference = (g) => favourite(g, (v) => isRef(v) && pointee(v.type) === "Crate")?.name;
const changing = (g) => favourite(g, (v) => v.type === "&mut Crate")?.name;

// A & of a variable, for a value of the type, or nothing when none will do.
function borrowing(g, type) {
  const wanted = pointee(type);
  const target = favourite(g, (v) => v.type === wanted);
  if (!target) return undefined;
  if (!isMutRef(type)) return g.chance(0.1) ? `&mut ${target.name}` : `&${target.name}`;
  // Only a mut variable can be lent out for changes, and one in ten is written without.
  if (!target.mutable && !g.chance(0.1)) return undefined;
  return `&mut ${target.name}`;
}

function declare(g, type, mutable) {
  const name = g.pick(NAMES);
  g.declare(name, type, { mutable });
  return name;
}

const mutWord = (mutable) => (mutable ? "mut " : "");

function newNumber(g) {
  const type = g.pick(["u32", "u32", "i32"]);
  const mutable = g.chance(0.6);
  const value = g.int(9);
  const name = declare(g, type, mutable);
  return `let ${mutWord(mutable)}${name}: ${type} = ${value};`;
}

function newCrate(g) {
  const mutable = g.chance(0.8);
  const name = declare(g, "Crate", mutable);
  return `let ${mutWord(mutable)}${name} = pick_up();`;
}

// A new variable that holds a reference.
function lend(g) {
  const target = favourite(g, isLendable);
  if (!target) return newCrate(g);
  const changes = target.mutable && g.chance(0.45);
  const value = `&${changes ? "mut " : ""}${target.name}`;
  // Now and then a type that asks for less than the & gives.
  const shared = changes && g.chance(0.1);
  const type = `&${changes && !shared ? "mut " : ""}${target.type}`;
  const annotation = shared || g.chance(0.15) ? `: ${type}` : "";
  const mutable = g.chance(0.4);
  const name = declare(g, type, mutable);
  return `let ${mutWord(mutable)}${name}${annotation} = ${value};`;
}

// The lines in a loop of one of the kinds that the player may write. rustc numbers and walks
// each kind in its own way.
function looped(g, depth, inside) {
  const test = () => condition(g, depth);
  return g.pick([
    () => [`for i in 0..2 ${braces(inside)}`],
    () => [`for i in 0..2 ${braces(inside)}`],
    () => [`while ${test()} ${braces(inside)}`],
    () => ["let mut n = 0;", `while n < 2 ${braces([...inside, "n += 1;"])}`],
    () => [`loop ${braces([...inside, "break;"])}`],
    () => [`loop ${braces([...inside, `if ${test()} { break; }`])}`],
  ])();
}

// A variable that gets its reference later, in one branch or another, or in a loop.
function lendLater(g, depth) {
  const type = g.pick(["&Crate", "&mut Crate", "&u32"]);
  const value = borrowing(g, type);
  const other = borrowing(g, type);
  if (!value || !other) return lend(g);
  const test = () => condition(g, depth);
  // Not the name of what is borrowed, as the new variable would hide it.
  const taken = [value, other].map((text) => text.replace(/^&(mut )?/, ""));
  const name = g.pick(NAMES.filter((candidate) => !taken.includes(candidate)));
  const shapes = [
    () => [`${name} = ${value};`],
    () => [
      `if ${test()} ${braces([`${name} = ${value};`])} else ${braces([`${name} = ${other};`])}`,
    ],
    () => [`if ${test()} ${braces([`${name} = ${value};`])} else ${braces([g.jump(depth)])}`],
    () => looped(g, depth, [`${name} = ${value};`]),
    () => [`${name} = ${value};`, ...looped(g, depth, [`${name} = ${other};`])],
    () => looped(g, depth, [`${name} = if ${test()} { ${value} } else { ${name} };`]),
  ];
  // To a value made anew each time round.
  if (type !== "&u32") {
    const local = g.pick(NAMES.filter((candidate) => candidate !== name));
    const lent = isMutRef(type) ? `&mut ${local}` : `&${local}`;
    const made = `let ${g.chance(0.8) ? "mut " : ""}${local} = pick_up();`;
    shapes.push(() => looped(g, depth, [made, `${name} = ${lent};`]));
    // A reference made in the loop, used though it may have been given no value.
    const [unset, held] = NAMES.filter((candidate) => candidate !== name && candidate !== local);
    const [through] = (isMutRef(type) ? ["view", "keepm"] : ["keep"]).filter((fn) =>
      g.keepers.has(fn),
    );
    const wild = () => {
      const perhaps = [`let mut ${unset};`, `if ${test()} { ${unset} = ${lent}; }`];
      // Used where it is, or handed out of its curly brackets by a function.
      const used = through
        ? `${g.pick(NAMES)} = ${braces([...perhaps, `${through}(${unset})`])};`
        : [...perhaps, `scan(${unset});`].join("\n");
      const kept = through && g.chance(0.7) ? [`let s;`, used.replace(/^\w+/, "s")] : [used];
      return looped(g, depth, [`let ${held}; ${held} = &${local};`, ...kept]);
    };
    // Mostly refused or wrong for more than one reason, so it is written less often.
    if (g.chance(0.25)) shapes.push(wild);
  }
  const after = g.pick(shapes)();
  const mutable = g.chance(0.3);
  g.declare(name, type, { mutable });
  return [`let ${mutWord(mutable)}${name}: ${type};`, ...after].join("\n");
}

// A reference that is given to another variable.
function handOn(g) {
  const from = anyReference(g);
  if (!from) return lend(g);
  const { name: source, type } = from;
  const shared = `&${pointee(type)}`;
  const ways = [
    () => [type, `${source}`, ""],
    () => [type, `${source}`, `: ${type}`],
    () => [shared, `${source}`, `: ${shared}`],
    () => [type, `{ ${source} }`, ""],
  ];
  if (type === "&Crate" && g.keepers.has("keep")) ways.push(() => [type, `keep(${source})`, ""]);
  if (type === "&mut Crate" && g.keepers.has("keepm")) {
    ways.push(() => [type, `keepm(${source})`, ""]);
    ways.push(() => [type, `keepm(${source})`, ""]);
  }
  if (type === "&mut Crate" && g.keepers.has("view")) {
    ways.push(() => ["&Crate", `view(${source})`, ""]);
  }
  if (type === "&u32" && g.keepers.has("same")) ways.push(() => [type, `same(${source})`, ""]);
  const [given, value, annotation] = g.pick(ways)();
  const mutable = g.chance(0.3);
  const name = declare(g, given, mutable);
  return `let ${mutWord(mutable)}${name}${annotation} = ${value};`;
}

// A new reference for a variable that already holds one.
function relend(g) {
  const holder = g.find((v) => isRef(v) && v.mutable);
  if (!holder) return handOn(g);
  const value = g.chance(0.7) ? borrowing(g, holder.type) : reference(g, holder.type);
  if (!value) return handOn(g);
  return `${holder.name} = ${value};`;
}

// A reference that holds on to a value made inside curly brackets.
function inner(g) {
  const holder = g.find((v) => (v.type === "&Crate" || v.type === "&mut Crate") && v.mutable);
  const name = g.pick(NAMES);
  const made = isMutRef(holder?.type ?? "&") ? `&mut ${name}` : `&${name}`;
  const start = `let ${isMutRef(holder?.type ?? "&") ? "mut " : ""}${name} = pick_up();`;
  // The block gives the reference itself only now and then, as that is always too soon.
  if (!holder || g.chance(0.1)) {
    const kept = g.pick(NAMES);
    const text = `let ${kept} = ${braces([start, made])};`;
    g.declare(kept, isMutRef(holder?.type ?? "&") ? "&mut Crate" : "&Crate");
    return text;
  }
  return braces([
    start,
    `${holder.name} = ${made};`,
    ...(g.chance(0.4) ? [`scan(${holder.name});`] : []),
  ]);
}

// Something done with a reference that is held.
function useReference(g) {
  const found = anyReference(g);
  if (!found) return lend(g);
  const { name, type } = found;
  if (pointee(type) !== "Crate") {
    const ways = [];
    if (g.keepers.has("show")) ways.push(() => `show(${name});`);
    if (g.keepers.has("bump") && isMutRef(type) && pointee(type) === "u32") {
      ways.push(() => `bump(${name});`);
    }
    if (g.keepers.has("grow") && type === "&mut u32") {
      ways.push(() => `grow(${name}, ${favourite(g, (v) => v.type === "u32")?.name ?? 1});`);
    }
    ways.push(() => `let w = ${name};`);
    return g.pick(ways)();
  }
  const crate = () => favourite(g, isCrate)?.name;
  const second = () => crateReference(g) ?? name;
  const ways = [() => `scan(${name});`, () => `scan(${name});`, () => `scan(${name});`];
  if (isMutRef(type))
    ways.push(
      () => `repair(${name});`,
      () => `repair(${name});`,
    );
  const call = (fn, args) => g.keepers.has(fn) && ways.push(() => `${fn}(${args()});`);
  call("look", () => name);
  call("see", () => `${second()}, ${changing(g) ?? name}`);
  if (crate()) call("hand", () => `${name}, ${crate()}`);
  if (isMutRef(type)) {
    call("mend", () => name);
    call("both", () => `${name}, ${changing(g)}`);
    if (g.keepers.has("peek")) {
      call("mn", () => `${name}, peek(${second()})`);
      call("mn", () => `${changing(g)}, peek(${second()})`);
      if (crate()) call("mn", () => `${name}, peek(&${crate()})`);
    }
    call("mn", () => `${name}, { repair(${second()}); 1 }`);
    call("mn", () => `${name}, 1`);
  }
  return g.pick(ways)();
}

// Something done to a variable itself, which may be lent.
function useValue(g) {
  const target = favourite(g, isLendable);
  if (!target) return newCrate(g);
  const { name, type, mutable } = target;
  const change = mutable || g.chance(0.1);
  if (type !== "Crate") {
    const ways = [() => `walk(${name});`, () => `let w = ${name};`];
    if (change && type === "u32")
      ways.push(
        () => `${name} += 1;`,
        () => `${name} += ${name};`,
      );
    if (change)
      ways.push(
        () => `${name} = ${g.int(9)};`,
        () => `${name} = ${name};`,
      );
    if (g.keepers.has("show")) ways.push(() => `show(&${name});`);
    if (g.keepers.has("bump") && change && type === "u32") ways.push(() => `bump(&mut ${name});`);
    return g.pick(ways)();
  }
  const ways = [() => `scan(&${name});`, () => `give(${name});`, () => `let w = ${name};`];
  if (change) {
    ways.push(
      () => `repair(&mut ${name});`,
      () => `repair(&mut ${name});`,
    );
    ways.push(
      () => `${name} = pick_up();`,
      () => `${name} = pick_up();`,
    );
    if (g.keepers.has("see")) ways.push(() => `see(&${name}, &mut ${name});`);
    if (g.keepers.has("both") && g.chance(0.3))
      ways.push(() => `both(&mut ${name}, &mut ${name});`);
    if (g.keepers.has("mn") && g.keepers.has("peek")) {
      ways.push(() => `mn(&mut ${name}, peek(&${name}));`);
    }
  }
  if (g.keepers.has("hand")) ways.push(() => `hand(&${name}, ${name});`);
  return g.pick(ways)();
}

// Something done to a variable, and then a reference used, which may have borrowed it.
function crossing(g) {
  return `${useValue(g)}\n${useReference(g)}`;
}

// The functions that other statements call, when they are in the program.
const HELPERS = {
  look: "fn look(a: &Crate) { scan(a); }",
  mend: "fn mend(a: &mut Crate) { let b: &mut Crate = a; repair(b); repair(a); }",
  keep: "fn keep(a: &Crate) -> &Crate { a }",
  keepm: "fn keepm(a: &mut Crate) -> &mut Crate { a }",
  view: "fn view(a: &mut Crate) -> &Crate { a }",
  same: "fn same(a: &u32) -> &u32 { a }",
  peek: "fn peek(a: &Crate) -> u32 { 1 }",
  see: "fn see(a: &Crate, b: &mut Crate) {}",
  both: "fn both(a: &mut Crate, b: &mut Crate) {}",
  hand: "fn hand(a: &Crate, b: Crate) {}",
  mn: "fn mn(a: &mut Crate, n: u32) {}",
  show: "fn show(a: &u32) {}",
  bump: "fn bump(a: &mut u32) {}",
  grow: "fn grow(a: &mut u32, n: u32) {}",
};

// The lines that end a body which gives back a reference.
function ending(g, result) {
  const value = () => {
    const local = borrowing(g, result);
    const held = reference(g, result);
    if (held && (!local || g.chance(0.7))) return held;
    return local ?? "loop {}";
  };
  const last = value();
  // Mostly not the same one as at the end, which the interpreter does not judge.
  const early = () => {
    const found = value();
    return found === last && g.chance(0.95) ? "p" : found;
  };
  const lines = [];
  if (g.chance(0.25)) lines.push(`if ${condition(g, 1)} ${braces([`return ${early()};`])}`);
  if (g.chance(0.2)) lines.push(`return ${last};`);
  else lines.push(last);
  return lines;
}

// The end of a body which lends a variable of its own inside a loop, to a reference that
// the function then gives back.
function pickedUp(g, depth, type) {
  const wanted = pointee(type);
  const [local, holder] = NAMES.filter((name) => name !== "p" && name !== "q");
  const mutable = g.chance(0.85);
  const made = wanted === "Crate" ? "pick_up()" : "1";
  const start = `let ${mutWord(mutable)}${local}: ${wanted} = ${made};`;
  const lent = isMutRef(type) ? `&mut ${local}` : `&${local}`;
  // Mostly mut with a value, and at times not mut or with none.
  const declared = g.pick([
    `let mut ${holder} = p;`,
    `let mut ${holder} = p;`,
    `let mut ${holder} = p;`,
    `let ${holder} = p;`,
    `let ${holder}: ${type};`,
  ]);
  g.declare(local, wanted, { mutable });
  g.declare(holder, type, { mutable: declared.startsWith("let mut") });
  const leave = (value) => `if ${condition(g, depth)} ${braces([`return ${value};`])}`;
  // A reference given back both here and at the end is one that the interpreter does not
  // judge, so the end is then mostly p.
  let early = false;
  const leaveHeld = () => {
    early = true;
    return leave(holder);
  };
  const touched =
    wanted === "Crate" && isMutRef(type) ? `repair(&mut ${local});` : `let w = &${local};`;
  const inside = [`${holder} = ${lent};`];
  if (g.chance(0.2)) inside.unshift(touched);
  if (g.chance(0.15)) inside.unshift(g.chance(0.5) ? leaveHeld() : leave("p"));
  if (g.chance(0.1)) inside.unshift(`if ${condition(g, depth)} { continue; }`);
  if (g.chance(0.2)) inside.push(leaveHeld());
  if (g.chance(0.2)) inside.push(...g.statements(1, 2));
  let body = inside;
  // Or a reference of the loop's own, given back from inside it.
  if (g.chance(0.2)) body = [`let s = ${lent};`, leave("s")];
  const lines = [start, declared];
  if (g.chance(0.15)) lines.push(touched);
  lines.push(...looped(g, depth, body));
  if (g.chance(0.15)) lines.push(`if ${condition(g, depth)} { ${touched} }`);
  if (g.chance(0.15)) lines.push(leaveHeld());
  lines.push(early && g.chance(0.95) ? "p" : g.pick([holder, holder, holder, "p"]));
  return lines;
}

// The end of a body which gives back references from several places: a parameter, and
// variables of its own, lent more than once and in loops. The conditions have a ! or an
// && in them, which rustc lays out in their own ways.
function scattered(g, type) {
  const wanted = pointee(type);
  const made = wanted === "Crate" ? "pick_up()" : "1";
  const [first, second, holder, kept] = ["a", "b", "x", "y"];
  for (const name of [first, second]) g.declare(name, wanted, { mutable: true });
  g.declare(holder, type, { mutable: true });
  const lent = () => `${isMutRef(type) ? "&mut " : "&"}${g.pick([first, first, second])}`;
  const tests = ["c", "d", "!c", "!c", "c && d", "!(c && d)", "!c || d", "!(1 > 2)"];
  const test = () => g.pick(tests);
  const lines = [first, second].map((name) => `let mut ${name}: ${wanted} = ${made};`);
  lines.push(`let mut ${holder} = ${g.chance(0.5) ? "p" : lent()};`);
  const names = [holder, holder, "p"];
  if (g.chance(0.3)) {
    g.declare(kept, type);
    lines.push(`let ${kept} = ${lent()};`);
    names.push(kept);
  }
  const held = () => g.pick(names);
  const give = () => `if ${test()} ${braces([`return ${held()};`])}`;
  const relend = () => `${holder} = ${lent()};`;
  // A reference of its own, given back from where it is made.
  const own = () => `let s = ${lent()};\nif ${test()} ${braces(["return s;"])}`;
  const inside = () => {
    return Array.from({ length: 1 + g.int(2) }, () => g.pick([give, relend, relend, own])());
  };
  const turns = () => {
    const inner = `while ${test()} ${braces([relend()])}`;
    return `loop ${braces([inner, `if ${test()} { break; }`])}`;
  };
  const piece = () =>
    g.pick([
      // p given back first, and then x under a !.
      () => `if d ${braces(["return p;"])}\nif !c ${braces([`return ${holder};`])}`,
      // One loan given back from a loop of its own, then another in loops of loops.
      () => `for i in 0..2 ${braces([own()])}\n${turns()}`,
      give,
      relend,
      own,
      () => `for i in 0..2 ${braces(inside())}`,
      () => `while ${test()} ${braces(inside())}`,
      turns,
      () => `if ${test()} ${braces(inside())}`,
      () => `if ${test()} ${braces(inside())} else ${braces(inside())}`,
    ])();
  lines.push(...Array.from({ length: 1 + g.int(4) }, piece));
  const end = held();
  lines.push(g.pick([end, end, `return ${end};`, `{ return ${end}; }`]));
  return lines;
}

// A function with a random body, which takes one reference and gives one back.
function finder(g, name, type) {
  g.variables = [];
  g.declare("p", type);
  const params = [{ name: "p", type }];
  if (g.chance(0.4)) {
    const other = g.pick(["u32", "Crate"]);
    g.declare("q", other);
    params.push({ name: "q", type: other });
  }
  g.result = type;
  // Mostly not judged, so it is written seldom.
  const several = g.chance(0.04);
  if (several) {
    for (const flag of ["c", "d"]) {
      g.declare(flag, "bool");
      params.push({ name: flag, type: "bool" });
    }
  }
  let body;
  if (several) body = braces(scattered(g, type));
  else if (g.chance(0.3)) body = braces([...g.statements(0, 2), ...pickedUp(g, 2, type)]);
  else body = braces([...g.statements(1, 3), ...ending(g, type)]);
  g.result = "()";
  g.functions.push({ name, params: params.map((param) => param.type), result: type });
  const list = params.map((p) => `${p.name}: ${p.type}`).join(", ");
  return `fn ${name}(${list}) -> ${type} ${body}`;
}

// A function that gives back a reference with nothing to say what it borrows from.
function lost(g) {
  const list = g.pick(["", "n: u32", "a: &Crate, b: &Crate", "a: &mut Crate, b: &u32"]);
  g.functions.push({ name: "lost", params: [], result: "()" });
  return `fn lost(${list}) -> &${g.pick(["Crate", "u32", "mut Crate"])} {\n  loop {}\n}`;
}

export const borrows = {
  literals: REFERENCES,
  literal(g, type) {
    return borrowing(g, type) ?? reference(g, type) ?? "loop {}";
  },
  items(g) {
    g.keepers = new Set();
    const items = [];
    for (const [name, text] of Object.entries(HELPERS)) {
      if (!g.chance(0.4)) continue;
      g.keepers.add(name);
      // Most go after all the changes, which would otherwise mostly break these.
      if (g.chance(0.2)) items.push(text);
      else g.fixed.push(text);
    }
    if (g.chance(0.2)) items.push(finder(g, "find", g.pick(["&Crate", "&mut Crate", "&u32"])));
    if (g.chance(0.05)) items.push(finder(g, "seek", g.pick(["&Crate", "&mut Crate", "&u32"])));
    if (g.chance(0.02)) items.push(lost(g));
    return items;
  },
  values(g, type) {
    if (REFERENCES.includes(type)) {
      const held = reference(g, type);
      const lent = borrowing(g, type);
      const ways = [];
      if (held) ways.push(() => held);
      if (lent) ways.push(() => lent);
      if (held && lent) ways.push(() => `if ${condition(g, 2)} { ${held} } else { ${lent} }`);
      return ways;
    }
    if (type !== "()" || !g.find(isRef)) return [];
    const use = () => useReference(g).replace(/;$/, "");
    return [use, use];
  },
  statements(g, depth) {
    const ways = [
      () => newCrate(g),
      () => newNumber(g),
      () => lend(g),
      () => lend(g),
      () => lendLater(g, depth),
    ];
    if (g.chance(0.4)) ways.push(() => inner(g));
    if (g.find(isLendable)) {
      const use = () => useValue(g);
      ways.push(
        () => lend(g),
        () => lend(g),
        use,
        use,
        use,
        use,
      );
    }
    if (g.find(isRef)) {
      const use = () => useReference(g);
      ways.push(
        use,
        use,
        use,
        use,
        use,
        () => handOn(g),
        () => handOn(g),
        () => relend(g),
        () => crossing(g),
        () => crossing(g),
        () => crossing(g),
      );
    }
    return ways;
  },
  changes: [
    // Something done to a variable where it was not done before.
    lines((g, all, at) => {
      const name = g.pick(NAMES);
      const found = [
        `scan(&${name});`,
        `repair(&mut ${name});`,
        `repair(${name});`,
        `scan(${name});`,
        `give(${name});`,
        `${name} = pick_up();`,
        `let held = &${name};`,
        "walk(0);",
      ];
      all.splice(at + 1, 0, g.pick(found));
    }),
  ],
};
