import type { BlockNode, BlockTemplate } from "./types";

const semicolon = { kind: "toggle", id: "semi", text: ";", label: "semicolon" } as const;

// The three moves, as blocks.
export const moves: BlockTemplate[] = [
  {
    id: "walk",
    parts: [
      { kind: "text", text: "walk(" },
      { kind: "slot", id: "tiles", label: "tiles", width: 3, optional: true },
      { kind: "text", text: ")" },
      semicolon,
    ],
  },
  { id: "turn_left", parts: [{ kind: "text", text: "turn_left()" }, semicolon] },
  { id: "turn_right", parts: [{ kind: "text", text: "turn_right()" }, semicolon] },
];

// The first slot that must be filled before Run, and its block, counted down the
// program from 1. null when there is none.
export function emptySlot(
  nodes: BlockNode[],
  templates: BlockTemplate[],
): { block: number; slot: string } | null {
  let count = 0;
  const visit = (list: BlockNode[]): { block: number; slot: string } | null => {
    for (const node of list) {
      count++;
      const template = templates.find((t) => t.id === node.template);
      const here = count;
      for (const part of template?.parts ?? []) {
        if (part.kind === "slot" && !part.optional && (node.slots[part.id] ?? "").trim() === "")
          return { block: here, slot: part.id };
        if (part.kind === "body") {
          const inner = visit(node.bodies[part.id] ?? []);
          if (inner !== null) return inner;
        }
      }
    }
    return null;
  };
  return visit(nodes);
}
