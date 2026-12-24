import type { BlockNode, BlockPart, BlockTemplate } from "./types";

type LinePart = Exclude<BlockPart, { kind: "body" }>;
// A template is a run of lines, with a body between each two.
type Shape = { lines: LinePart[][]; bodies: string[] };

function shapeOf(template: BlockTemplate): Shape {
  const lines: LinePart[][] = [];
  const bodies: string[] = [];
  let line: LinePart[] = [];
  for (const part of template.parts) {
    if (part.kind === "body") {
      bodies.push(part.id);
      lines.push(line);
      line = [];
    } else line.push(part);
  }
  lines.push(line);
  return { lines, bodies };
}

function find(templates: BlockTemplate[], id: string): BlockTemplate {
  const template = templates.find((t) => t.id === id);
  if (!template) throw new Error(`No block template "${id}"`);
  return template;
}

function lineText(parts: LinePart[], node: BlockNode): string {
  return parts
    .map((part) => {
      if (part.kind === "text") return part.text;
      if (part.kind === "slot") return node.slots[part.id] ?? "";
      return (node.toggles[part.id] ?? true) ? part.text : "";
    })
    .join("");
}

export function toSource(nodes: BlockNode[], templates: BlockTemplate[]): string {
  const out: string[] = [];
  const write = (list: BlockNode[], depth: number) => {
    for (const node of list) {
      const shape = shapeOf(find(templates, node.template));
      shape.lines.forEach((parts, i) => {
        out.push("  ".repeat(depth) + lineText(parts, node));
        const body = shape.bodies[i];
        if (body !== undefined) write(node.bodies[body] ?? [], depth + 1);
      });
    }
  };
  write(nodes, 0);
  return out.join("\n");
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Reads one line by its parts. A slot takes as little as it can; a toggle is there or not.
function matchLine(parts: LinePart[], line: string) {
  const pattern = parts
    .map((part) => {
      if (part.kind === "text") return escape(part.text);
      if (part.kind === "slot") return "(.*?)";
      return `(${escape(part.text)})?`;
    })
    .join("");
  const found = new RegExp(`^${pattern}$`).exec(line);
  if (!found) return null;
  const slots: Record<string, string> = {};
  const toggles: Record<string, boolean> = {};
  parts
    .filter((part) => part.kind !== "text")
    .forEach((part, i) => {
      const value = found[i + 1];
      if (part.kind === "slot") slots[part.id] = value ?? "";
      else if (part.kind === "toggle") toggles[part.id] = value !== undefined;
    });
  return { slots, toggles };
}

// null: these blocks cannot make this source.
export function fromSource(source: string, templates: BlockTemplate[]): BlockNode[] | null {
  const lines: string[] = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const shapes = templates.map((template) => ({ template, shape: shapeOf(template) }));
  let key = 0;

  // Reads blocks from line `at` until a line that `stop` matches, or the end.
  // Gives the blocks and the line after them, or null.
  const readList = (at: number, stop: LinePart[] | null): [BlockNode[], number] | null => {
    const nodes: BlockNode[] = [];
    let i = at;
    while (i < lines.length) {
      if (stop && matchLine(stop, lines[i] ?? "")) return [nodes, i];
      const read = readNode(i);
      if (!read) return null;
      nodes.push(read[0]);
      i = read[1];
    }
    return stop ? null : [nodes, i];
  };

  const readNode = (at: number): [BlockNode, number] | null => {
    for (const { template, shape } of shapes) {
      const first = matchLine(shape.lines[0] ?? [], lines[at] ?? "");
      if (!first) continue;
      const node: BlockNode = {
        key: ++key,
        template: template.id,
        slots: { ...first.slots },
        toggles: { ...first.toggles },
        bodies: {},
      };
      let i = at + 1;
      let ok = true;
      for (let b = 0; b < shape.bodies.length && ok; b++) {
        const closer = shape.lines[b + 1] ?? [];
        const read = readList(i, closer);
        if (!read) {
          ok = false;
          break;
        }
        node.bodies[shape.bodies[b] ?? ""] = read[0];
        const closed = matchLine(closer, lines[read[1]] ?? "");
        Object.assign(node.slots, closed?.slots);
        Object.assign(node.toggles, closed?.toggles);
        i = read[1] + 1;
      }
      if (ok) return [node, i];
    }
    return null;
  };

  const read = readList(0, null);
  return read ? read[0] : null;
}
