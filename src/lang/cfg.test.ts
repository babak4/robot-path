import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { lower, type Block, type Graph, type Point } from "./cfg";
import { checkNames } from "./check";
import { lex } from "./lexer";
import { parse } from "./parser";
import { typecheck } from "./typecheck";

function graph(source: string): Graph {
  const { program } = parse(source, lex(source), commands);
  checkNames(program, commands);
  typecheck(program);
  return lower(program.body);
}

// The points of a graph with no branch, in the order that they happen.
function inOrder({ blocks }: Graph): Point[] {
  const points: Point[] = [];
  const seen = new Set<number>();
  for (let at: number | undefined = 0; at !== undefined && !seen.has(at);) {
    seen.add(at);
    points.push(...(blocks[at]?.points ?? []));
    at = blocks[at]?.next[0];
  }
  return points;
}

describe("the graph of a body", () => {
  it("has each thing done to a value, in rustc's order, with where it is written", () => {
    const source = "let mut c = pick_up();\nrepair(&mut c);\nlet d = c;\nscan(&d);";
    const written = inOrder(graph(source)).flatMap((point) => {
      const local =
        point.kind === "storageEnd"
          ? point.local
          : "from" in point && !Array.isArray(point.from)
            ? point.from
            : "to" in point
              ? point.to
              : null;
      // What happens to values with no name is left out.
      return local?.name
        ? [[point.kind, local.name, source.slice(point.span.start, point.span.end)]]
        : [];
    });
    expect(written).toEqual([
      ["assign", "c", "pick_up()"],
      ["borrow", "c", "&mut c"],
      ["move", "c", "c"],
      ["borrow", "d", "&d"],
      ["storageEnd", "d", source],
      ["storageEnd", "c", source],
    ]);
  });

  // The names of the variables that are forgotten where this text is, in order.
  function forgotten(source: string, at: string): string[] {
    return graph(source)
      .blocks.flatMap(({ points }) => points)
      .flatMap((point) =>
        point.kind === "storageEnd" && source.slice(point.span.start, point.span.end) === at
          ? [point.local.name ?? ""]
          : [],
      );
  }

  // The block that is left by the storageEnd points at this text.
  function leftAt(source: string, at: string): { block: Block; blocks: Block[] } {
    const { blocks } = graph(source);
    const block = blocks.find(({ points }) =>
      points.some(
        (point) =>
          point.kind === "storageEnd" && source.slice(point.span.start, point.span.end) === at,
      ),
    );
    if (!block) throw new Error(`Nothing is forgotten at ${at}.`);
    return { block, blocks };
  }

  const forgetsAt = (blocks: Block[], next: number[], name: string) =>
    next.some((at) =>
      blocks[at]?.points.some((point) => point.kind === "storageEnd" && point.local.name === name),
    );

  it("forgets the variables inside the loop, the latest first, on a break", () => {
    const source = "let o = 1;\nloop {\n  let a = 2;\n  { let b = 3; break; }\n}";
    expect(forgotten(source, "break")).toEqual(["b", "a"]);
  });

  it("forgets the variables inside the loop on a continue, and goes back to its start", () => {
    const source = "let o = 1;\nwhile o < 2 {\n  let a = 2;\n  if a > 1 { continue; }\n}";
    expect(forgotten(source, "continue")).toEqual(["a"]);
    const { block, blocks } = leftAt(source, "continue");
    // The start of a loop is where the block that enters it jumps to.
    const [head] = block.next;
    expect(blocks.filter(({ next }) => next.includes(head ?? -1)).length).toBeGreaterThan(1);
    expect(forgetsAt(blocks, block.next, "o")).toBe(false);
  });

  it("forgets every variable on a return, and leads to where the result is used", () => {
    const source = "let o = 1;\nloop {\n  let a = 2;\n  return;\n}";
    expect(forgotten(source, "return")).toEqual(["a", "o"]);
    const { block, blocks } = leftAt(source, "return");
    const [exit] = block.next;
    expect(blocks[exit ?? -1]?.points.map(({ kind }) => kind)).toEqual(["use"]);
  });

  it("forgets a for variable each time round", () => {
    const source = "for i in 0..2 { walk(1); }";
    expect(forgotten(source, "{ walk(1); }")).toEqual(["i"]);
  });

  // What the last point of each block that ends in a call or a check is made for.
  const calledAfter = (source: string) =>
    graph(source)
      .blocks.filter(({ called }) => called)
      .map(({ points }) => points.at(-1)?.kind ?? "nothing");

  it("marks the blocks that end in a call or a check", () => {
    expect(calledAfter("walk(1);")).toEqual(["use"]);
    expect(calledAfter("turn_left();")).toEqual(["nothing"]);
    // A sum and a negation are checked.
    expect(calledAfter("let a = 1;\nlet b = a + 1;")).toEqual(["use"]);
    expect(calledAfter("let a = 1;\nlet b = -a;")).toEqual(["use"]);
    expect(calledAfter("let a = -1;\nif a < 1 {}")).toEqual([]);
  });

  it("marks the head of a loop, but not a plain jump", () => {
    const { blocks } = graph("loop { break; }");
    const [first] = blocks;
    const head = blocks[first?.next[0] ?? -1];
    expect([first?.called ?? false, head?.called ?? false]).toEqual([false, true]);
  });

  it("branches on a condition, with the part for false first", () => {
    const { blocks } = graph("let c = pick_up();\nif 1 > 0 { give(c); }");
    const fork = blocks.find((block) => block.points.some((point) => point.kind === "branch"));
    const [whenFalse, whenTrue] = fork?.next ?? [];
    const moves = (at = -1) => blocks[at]?.points.some((point) => point.kind === "move");
    expect([moves(whenFalse), moves(whenTrue)]).toEqual([false, true]);
  });
});
