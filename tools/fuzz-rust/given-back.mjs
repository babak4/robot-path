// Functions that give back a reference, most of them to a variable of their own, so that
// rustc says E0515. That is where src/lang/given-back.ts decides what we judge. Run it:
//
//   npm run fuzz:rust -- --features givenBack --seed 1 --count 5000
//
// It is not among the features used without --features. Most of these programs are
// refused, which would hide much of the rest, and fewer of them must not be written to
// make that share look better. It has a program of its own, so it is used alone.
import { braces } from "./writer.mjs";

// What a function that gives back a reference is written with.
function shape(g, types) {
  const type = g.pick(types);
  const changing = type.startsWith("&mut");
  const number = type.endsWith("u32");
  return {
    type,
    changing,
    wanted: number ? "u32" : "Crate",
    // Only a mut variable can be lent for changes, and a parameter cannot say that yet.
    owned: !type.startsWith("&mut") && g.chance(0.3),
    made: () => (number ? String(1 + g.int(9)) : "pick_up()"),
    amp: changing ? "&mut " : "&",
    test: () =>
      g.pick(
        ["c", "d", "!c", "!d", "c && d", "c || d", "!(c && d)", "!c || d"].concat([
          "1 > 2",
          "!(1 > 2)",
          "true",
          "false",
          "!is()",
          "!is() && c",
        ]),
      ),
  };
}

// A mistake about variables of its own, which nothing given back has to do with.
function apart(g) {
  return g.pick([
    "let mut m = pick_up();\nlet g = &mut m;\nlet h = &mut m;\nrepair(g);\nrepair(h);",
    "let mut m = pick_up();\nlet g = &m;\nrepair(&mut m);\nscan(g);",
    "let m = pick_up();\nlet g = &m;\ngive(m);\nscan(g);",
    "let mut m: u32 = 1;\nlet g = &m;\nm = 2;\nshow(g);",
    "let m = pick_up();\ngive(m);\nscan(&m);",
    "let m: u32 = 1;\nm = 2;",
    "let m: u32;\nwalk(m);",
    "let m = pick_up();\nrepair(&mut m);",
  ]);
}

// Returns, loops and curly brackets around a few variables that lend to one another.
function tangle(g, { changing, wanted, made, amp, test, owned }) {
  const locals = ["a", "b", "e"].slice(0, 1 + g.int(3));
  const lines = locals.map((name) => `let mut ${name} = ${made()};`);
  // At times a parameter that is the function's own is lent as they are.
  if (owned) locals.push("q");
  const refs = [];
  const lent = () => amp + g.pick(locals);
  for (let i = 0, count = 1 + g.int(3); i < count; i++) {
    const name = ["r", "s", "t"][i];
    const value = g.chance(0.5) ? "p" : refs.length && g.chance(0.4) ? g.pick(refs) : lent();
    lines.push(`let mut ${name} = ${value};`);
    refs.push(name);
  }
  const through = (value) => {
    if (g.chance(0.12)) return `view(${value})`;
    return !changing && g.chance(0.06) ? `&*${value}` : value;
  };
  const value = () => through(g.chance(0.15) ? "p" : g.chance(0.12) ? lent() : g.pick(refs));
  const valueExpr = () => {
    if (g.chance(0.1)) return `if ${test()} { ${value()} } else { ${value()} }`;
    return g.chance(0.08) ? `{ ${value()} }` : value();
  };
  let loops = 0;
  const block = (depth) => {
    const out = Array.from({ length: 1 + g.int(3) }, () => statement(depth));
    if (g.chance(0.15)) out.unshift(`let mut z = ${made()};\n${g.pick(refs)} = ${amp}z;`);
    return braces(out);
  };
  const statement = (depth) => {
    const kind = g.int(depth > 2 ? 5 : 10);
    if (kind === 0) return `${g.pick(refs)} = ${valueExpr()};`;
    if (kind === 1) return `${g.pick(refs)} = ${g.chance(0.5) ? lent() : g.pick(refs)};`;
    if (kind === 2) return `if ${test()} { return ${valueExpr()}; }`;
    if (kind === 3) {
      if (loops && g.chance(0.5)) return `if ${test()} { ${g.pick(["break", "continue"])}; }`;
      if (g.chance(0.4)) return "walk(1);";
      if (g.chance(0.3)) return `let n = ${g.pick(refs)};`;
      if (g.chance(0.3))
        return wanted === "u32" ? `show(${g.pick(refs)});` : `scan(${g.pick(refs)});`;
      if (changing && g.chance(0.3)) return `repair(${g.pick(refs)});`;
      if (wanted === "Crate" && g.chance(0.2)) return `let v: &Crate = ${g.pick(refs)};`;
      // Something done to a variable that may be lent.
      const name = g.pick(locals);
      if (g.chance(0.3)) {
        const taken = wanted === "u32" ? `walk(${name});` : `give(${name});`;
        return g.pick([
          taken,
          `${name} = ${made()};`,
          `let k = &mut ${name};`,
          `let k = &${name};`,
        ]);
      }
      return `${g.pick(refs)} = ${lent()};`;
    }
    if (kind === 4) return `{ if ${test()} { return ${value()}; } }`;
    if (kind === 5) {
      const otherwise = g.chance(0.4) ? ` else ${block(depth + 1)}` : "";
      return `if ${test()} ${block(depth + 1)}${otherwise}`;
    }
    if (kind === 6 || kind === 7) {
      loops++;
      const body = block(depth + 1);
      loops--;
      if (kind === 6) return g.pick(["for i in 0..2 ", "while c ", `while ${test()} `]) + body;
      const last = g.chance(0.8) ? `\n  if ${test()} { break; }` : "";
      return `loop ${body.slice(0, -2)}${last}\n}`;
    }
    if (kind === 8) return block(depth + 1);
    return `if ${test()} { return p; }`;
  };
  for (let i = 0, count = 1 + g.int(4); i < count; i++) lines.push(statement(1));
  const end = valueExpr();
  const chosen = () => `if c { ${value()} } else { ${value()} }`;
  lines.push(g.pick([end, end, `return ${end};`, `{ return ${end}; }`, `{ ${end} }`, chosen()]));
  return lines;
}

// The simple mistake: one reference to a variable of its own, perhaps after early returns.
function simple(g, { wanted, made, amp, test, owned }) {
  const early = () =>
    g.pick([
      `if ${test()} { return p; }`,
      `if ${test()} {\nwalk(1);\nreturn p;\n}`,
      `for i in 0..2 { if ${test()} { return p; } }`,
      `while ${test()} { return p; }`,
      `loop { if ${test()} { return p; }\nbreak; }`,
      `if ${test()} { walk(1); } else { return p; }`,
      `if ${test()} { return view(p); }`,
      `if ${test()} { return { p }; }`,
      `let q = p;\nif ${test()} { return q; }`,
    ]);
  const lent = owned && g.chance(0.5) ? "q" : "x";
  const x = `${amp}${lent}`;
  const lines = lent === "x" ? [`let mut x = ${made()};`] : [];
  for (let i = 0, count = g.int(3); i < count; i++) lines.push(early());
  const seen = wanted === "u32" ? "show(r);" : "scan(r);";
  lines.push(
    g.pick([
      x,
      `return ${x};`,
      `let r = ${x};\nr`,
      `let r = ${x};\nreturn r;`,
      `let r = ${x};\nwalk(1);\nr`,
      `let r = ${x};\n${seen}\nr`,
      `view(${x})`,
      `return view(${x});`,
      `let r = ${x};\nlet s = r;\ns`,
      `let r;\nr = ${x};\nr`,
      `if c { ${x} } else { p }`,
      `let r = ${x};\nif c { r } else { p }`,
      `let r = ${x};\nif c { return r; }\np`,
      `{ ${x} }`,
      `{ let r = ${x};\nr }`,
      `for i in 0..2 { if c { return ${x}; } }\np`,
      `loop { return ${x}; }`,
      `loop { return view(${x}); }`,
      `{ return ${x}; }`,
      `return { ${x} };`,
      `return if c { ${x} } else { p };`,
      `if d { return ${x}; }\np`,
      `let mut r = p;\nif c { r = ${x}; }\nr`,
      `let mut r = p;\nfor i in 0..2 { r = ${x}; }\nr`,
      `let mut r = p;\nwhile c { r = ${x}; }\nreturn r;`,
      `let t;\n{\nlet z = ${made()};\nt = ${amp}z;\n}\nt`,
      `let t;\n{\nlet z = ${made()};\nlet s = ${amp}z;\nt = s;\n}\nt`,
      `let mut t = p;\nlet u;\n{\nlet z = ${made()};\nt = ${amp}z;\nu = t;\n}\n${seen.replace("r", "u")}\nt`,
      `for i in 0..2 {\nlet z = ${made()};\nif c { return ${amp}z; }\n}\np`,
    ]),
  );
  return lines;
}

// A reference given back through one to three layers of curly brackets and ifs, written
// over one line or several, in a return or as the last value, beside other returns.
function layered(g, { made, amp, test }) {
  const lines = [`let mut x = ${made()};`];
  const x = `${amp}x`;
  const early = () =>
    g.pick([
      "return p;",
      "return view(p);",
      "return { p };",
      "return { { p } };",
      `let mut y = ${made()};\nreturn ${amp}y;`,
    ]);
  const perhaps = () => `if ${test()} {\n${early()}\n}`;
  let value = x;
  if (g.chance(0.2)) {
    lines.push(`let r = ${x};`);
    value = "r";
  }
  if (g.chance(0.1)) value = `view(${value})`;
  for (let left = 1 + g.int(3); left > 0; left--) {
    const open = g.chance(0.5) ? " " : "\n";
    const around = (inner) => `{${open}${inner}${open}}`;
    const before = g.chance(0.12) ? `${g.chance(0.8) ? perhaps() : "walk(1);"}\n` : "";
    const inner = before + value;
    value = g.pick([
      around(inner),
      around(inner),
      around(inner),
      `if ${test()} ${around(inner)} else ${around("p")}`,
      `if ${test()} ${around("p")} else ${around(inner)}`,
      `if ${test()} ${around("p")} else if ${test()} ${around(inner)} else ${around("p")}`,
    ]);
    if (g.chance(0.04)) value = `(${value})`;
  }
  for (let left = g.chance(0.4) ? 1 + g.int(2) : 0; left > 0; left--) lines.push(perhaps());
  const returned = `return ${value};`;
  const last = g.pick([
    returned,
    returned,
    value,
    value,
    `if ${test()} {\n${returned}\n}\np`,
    `if ${test()} { ${returned} }\n${perhaps()}\np`,
    `${returned}\np`,
    `loop {\n${returned}\n}`,
    `{\n${returned}\n}`,
  ]);
  lines.push(last);
  if (g.chance(0.1)) lines.push(perhaps());
  return lines;
}

// A function with a reference for a result, and what it calls.
function program(g) {
  const kind = g.int(20);
  // Only the first of these shapes is written for a &mut u32.
  const types = ["&Crate", "&u32", "&mut Crate"].concat(kind < 6 ? ["&mut u32"] : []);
  const chosen = shape(g, types);
  const { type, wanted, owned } = chosen;
  const write = kind < 6 ? layered : kind < 11 ? simple : tangle;
  const lines = write(g, chosen);
  // Beside it, another mistake: before, after the first line, or in the main program.
  const beside = g.chance(0.3) ? apart(g) : "";
  const inMain = beside !== "" && g.chance(0.3);
  if (beside !== "" && !inMain) lines.splice(g.int(lines.length), 0, beside);
  return [
    ...(inMain ? [beside] : []),
    `fn f(p: ${type}, ${owned ? `q: ${wanted}, ` : ""}c: bool, d: bool) -> ${type} ${braces(lines)}`,
    `fn view(a: ${type}) -> ${type} { a }`,
    "fn is() -> bool { true }",
    "fn show(a: &u32) {}",
  ].join("\n");
}

export const givenBack = { program };
