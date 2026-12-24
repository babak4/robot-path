// Writes random programs in the language of the game, for fuzz.mjs to compare with rustc.
// Most are well formed and come to an end. More than half are then broken with one small
// change, or a few. The same random numbers always give the same program.
//
// Each feature has its own file, and writer.mjs holds what they all write with. To add a
// feature, add an entry to FEATURE_SETS with any of:
//   types                     kinds of value it brings, such as "Crate"
//   literal(g, type)          a value of one of its types, with nothing inside it
//   values(g, type, depth)    ways to write a bigger value, as a list of functions
//   statements(g, depth)      ways to write a statement, as a list of functions. List one
//                             twice to have it written more often.
//   items(g)                  fn items for the top level of the program
//   changes                   ways to break a program: (g, tokens) => new tokens, or null
//   program(g)                a whole program of its own, which nothing then changes
// g is the Writer. It keeps the variables in sight (declare, find, scoped), and
// writes values, statements and blocks of every feature that was asked for. A feature
// has to be in FEATURES for the fuzzer to use it without being asked. One with a program
// of its own stays out of it, and is used alone. So does one marked askedFor, which is
// used only with --features.

import { borrows } from "./borrows.mjs";
import { CHANGES, pairs, relaid, tokens } from "./changes.mjs";
import { control } from "./control.mjs";
import { functions } from "./functions.mjs";
import { givenBack } from "./given-back.mjs";
import { moves } from "./moves.mjs";
import { parts } from "./parts.mjs";
import { patterns } from "./patterns.mjs";
import { structs } from "./structs.mjs";
import { traps } from "./traps.mjs";
import { typed } from "./typed.mjs";
import { values } from "./values.mjs";
import { Writer } from "./writer.mjs";

export { tokens };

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

export const FEATURE_SETS = {
  values,
  control,
  functions,
  traps,
  moves,
  borrows,
  givenBack,
  patterns,
  typed,
  parts,
  structs,
};
export const FEATURES = Object.keys(FEATURE_SETS).filter(
  (name) => !FEATURE_SETS[name].program && !FEATURE_SETS[name].askedFor,
);

export function generate(random, features) {
  const chosen = features.map((name) => {
    if (!Object.hasOwn(FEATURE_SETS, name)) throw new Error(`There is no feature called ${name}.`);
    return FEATURE_SETS[name];
  });
  const g = new Writer(random, chosen);
  const own = chosen.find((feature) => feature.program);
  if (own && chosen.length > 1)
    throw new Error("A feature with a program of its own is used alone.");
  if (own) return own.program(g);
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
  return [relaid(g, list).join(""), ...g.fixed].join("\n");
}
