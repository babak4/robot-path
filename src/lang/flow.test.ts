import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { FEATURES, generate, seeded } from "../../tools/fuzz-rust/generate.mjs";
import { lower } from "./cfg";
import { checkNames } from "./check";
import { Flow } from "./flow";
import { lex, Unsupported } from "./lexer";
import { parse } from "./parser";
import { typecheck } from "./typecheck";

// The graphs of every body of a program. One that we do not judge, or with a mistake in
// its names, has none.
function flows(source: string): Flow[] {
  try {
    return bodies(source);
  } catch (error) {
    if (error instanceof Unsupported) return [];
    throw error;
  }
}

function bodies(source: string): Flow[] {
  const { program } = parse(source, lex(source), commands);
  if (checkNames(program, commands).length > 0 || program.dropped.length > 0) return [];
  typecheck(program);
  const functions = program.functions.map(
    ({ body, params }) =>
      new Flow(
        lower(
          body,
          params.map(({ variable }) => variable),
        ),
      ),
  );
  return [new Flow(lower(program.body)), ...functions];
}

// Flow.leads, worked out the slow and plain way: walk everywhere that can be walked.
function search(flow: Flow, from: number, to: number, onward: boolean): boolean {
  const seen = new Set<number>();
  const stack = [from];
  for (let block = stack.pop(); block !== undefined; block = stack.pop()) {
    for (const next of flow.next(block)) {
      if (onward && flow.blockDominates(next, block)) continue;
      if (next === to) return true;
      if (!seen.has(next)) stack.push(next);
      seen.add(next);
    }
  }
  return false;
}

// The pairs of blocks for which leads does not answer as the plain search does.
function wrong(source: string): string[] {
  return flows(source).flatMap((flow) =>
    flow.blocks.flatMap((from) =>
      flow.blocks.flatMap((to) =>
        [true, false]
          .filter((onward) => flow.leads(from, to, onward) !== search(flow, from, to, onward))
          .map((onward) => `${from} to ${to}${onward ? ", onward" : ""}`),
      ),
    ),
  );
}

describe("whether one block leads to another", () => {
  it.each([
    [
      "loops in loops, left and begun again in the middle",
      "let mut n = 0;\nwhile n < 9 { n += 1; loop { if n > 2 { break; } if n > 1 { continue; } for i in 0..n { if i > 0 { break; } } n += 1; } if n > 5 { continue; } walk(n); }\nwalk(n);",
    ],
    [
      "one loop after another",
      "for i in 0..2 { if i > 0 { walk(1); } else { turn_left(); } }\nif true { while true { break; } }\nloop { if true && false || true { return; } }",
    ],
    [
      "a loop that is never gone round, and code that cannot be reached",
      "loop { break; }\nloop { return; }\nwalk(1);",
    ],
    [
      "long runs inside and after an if, so that the dominator tree is deep",
      "if true {\n" +
        "if true { walk(1); } else { turn_left(); }\n".repeat(20) +
        "}\nloop {\n" +
        "if true && false { break; }\nwalk(1);\n".repeat(20) +
        "}\n" +
        "walk(1);\n".repeat(20),
    ],
  ])("is the same as a plain search says, for %s", (_, source) => {
    expect(wrong(source)).toEqual([]);
  });

  it("is the same as a plain search says, for made-up programs", () => {
    const sources = Array.from({ length: 300 }, (_, index) => generate(seeded(1, index), FEATURES));
    expect(sources.filter((source) => wrong(source).length > 0)).toEqual([]);
    // Most of them must have a graph, or this shows nothing.
    expect(sources.filter((source) => flows(source).length > 0).length).toBeGreaterThan(200);
  });
});
