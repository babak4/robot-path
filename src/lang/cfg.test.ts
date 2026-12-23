import { describe, expect, it } from "vitest";
import { commands } from "../../lang-corpus/commands";
import { lower, type Graph, type Point } from "./cfg";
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

  it("branches on a condition, with the part for false first", () => {
    const { blocks } = graph("let c = pick_up();\nif 1 > 0 { give(c); }");
    const fork = blocks.find((block) => block.points.some((point) => point.kind === "branch"));
    const [whenFalse, whenTrue] = fork?.next ?? [];
    const moves = (at = -1) => blocks[at]?.points.some((point) => point.kind === "move");
    expect([moves(whenFalse), moves(whenTrue)]).toEqual([false, true]);
  });
});
