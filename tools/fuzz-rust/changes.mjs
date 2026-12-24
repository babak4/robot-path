// Small changes that break a program, and other ways to lay one out.

const KEYWORDS = new Set(
  "as break continue else false fn for if in let loop mut return true while".split(" "),
);
const TYPES = ["u32", "i32", "bool", "Crate"];
const TOKEN = /\s+|[A-Za-z_]\w*|\d\w*|->|\.\.=|\.\.|&&|\|\||[=!<>+\-*/%]=|./g;

export const tokens = (source) => source.match(TOKEN) ?? [];

const isName = (token) =>
  /^[A-Za-z_]/.test(token) && !KEYWORDS.has(token) && !TYPES.includes(token);
const isNumber = (token) => /^\d/.test(token);

// The token before this one that is not a space.
const before = (list, index) => list.slice(0, index).findLast((token) => /\S/.test(token)) ?? "";

// Whether every bracket still has its partner. rustc's words for one that does not are
// not copied, so such a program would be a waste.
export function pairs(list) {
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
export const replace = (test, give) => (g, list) => {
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
    (token, index, list) =>
      sort.includes(token) &&
      !(token === "=" && inLet(list, index)) &&
      // The * of *r is no sum.
      !(token === "*" && /^\w/.test(list[index + 1] ?? "")),
    (g, old) => g.pick(sort.filter((other) => other !== old)),
  );

// A change to the lines.
export const lines = (edit) => (g, list) => {
  const all = list.join("").split("\n");
  edit(g, all, g.int(all.length));
  return tokens(all.join("\n"));
};

// The place of the "(" of a call or of a fn's parameters.
const openBracket = (g, list) =>
  place(g, list, (token, index) => token === "(" && isName(list[index - 1] ?? ""));

export const CHANGES = [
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

// Comments, and instructions that share a line, change where rustc finds things.
const COMMENTS = ["// Ferro waits.", "/* here */", "/* two\nlines */", "/* /* in */ one */"];

export function relaid(g, list) {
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
