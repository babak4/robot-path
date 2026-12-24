// Changes to a program of blocks. Each gives a new program and leaves the old one alone.
import type { BlockNode, BlockTemplate } from "../blocks";

type Place = {
  list: BlockNode[];
  index: number;
  parent: BlockNode | null;
  parentPlace: Place | null;
};

function bodiesOf(node: BlockNode, templates: BlockTemplate[]): string[] {
  const template = templates.find((t) => t.id === node.template);
  return (template?.parts ?? []).flatMap((part) => (part.kind === "body" ? [part.id] : []));
}

function locate(
  list: BlockNode[],
  key: number,
  parent: BlockNode | null = null,
  parentPlace: Place | null = null,
): Place | null {
  for (let index = 0; index < list.length; index++) {
    const node = list[index];
    if (!node) continue;
    const here: Place = { list, index, parent, parentPlace };
    if (node.key === key) return here;
    for (const body of Object.values(node.bodies)) {
      const found = locate(body, key, node, here);
      if (found) return found;
    }
  }
  return null;
}

// Every block, in the order its first line is written.
export function flatten(nodes: BlockNode[]): BlockNode[] {
  return nodes.flatMap((node) => [node, ...Object.values(node.bodies).flatMap(flatten)]);
}

function nextKey(nodes: BlockNode[]): number {
  return Math.max(0, ...flatten(nodes).map((node) => node.key)) + 1;
}

export function newBlock(template: BlockTemplate, key: number): BlockNode {
  const node: BlockNode = { key, template: template.id, slots: {}, toggles: {}, bodies: {} };
  for (const part of template.parts) {
    if (part.kind === "slot") node.slots[part.id] = "";
    if (part.kind === "toggle") node.toggles[part.id] = true; // a toggle starts on
    if (part.kind === "body") node.bodies[part.id] = [];
  }
  return node;
}

// Adds after the chosen block, in the same list, or at the end when none is chosen.
export function add(
  nodes: BlockNode[],
  template: BlockTemplate,
  after: number | null,
): { nodes: BlockNode[]; key: number } {
  const copy = structuredClone(nodes);
  const key = nextKey(nodes);
  const block = newBlock(template, key);
  const place = after === null ? null : locate(copy, after);
  if (place) place.list.splice(place.index + 1, 0, block);
  else copy.push(block);
  return { nodes: copy, key };
}

// Takes a block, with all it holds and its key, and puts it after another block, or at
// the end when that block is not there (it was inside the one that moved).
export function moveAfter(nodes: BlockNode[], key: number, after: number | null): BlockNode[] {
  const copy = structuredClone(nodes);
  const from = locate(copy, key);
  const [node] = from ? from.list.splice(from.index, 1) : [];
  if (!node) return nodes;
  const to = after === null ? null : locate(copy, after);
  if (to) to.list.splice(to.index + 1, 0, node);
  else copy.push(node);
  return copy;
}

export function remove(nodes: BlockNode[], key: number): BlockNode[] {
  const copy = structuredClone(nodes);
  const place = locate(copy, key);
  place?.list.splice(place.index, 1);
  return copy;
}

export function change(
  nodes: BlockNode[],
  key: number,
  edit: (node: BlockNode) => void,
): BlockNode[] {
  const copy = structuredClone(nodes);
  const place = locate(copy, key);
  const node = place?.list[place.index];
  if (node) edit(node);
  return copy;
}

// One place up or down. A block goes into a body beside it, and out of the top or the
// bottom of the body it is in.
export function move(
  nodes: BlockNode[],
  key: number,
  direction: -1 | 1,
  templates: BlockTemplate[],
): BlockNode[] {
  const copy = structuredClone(nodes);
  const place = locate(copy, key);
  if (!place) return nodes;
  const { list, index, parentPlace } = place;
  const [node] = list.splice(index, 1);
  if (!node) return nodes;
  const neighbour = list[direction < 0 ? index - 1 : index];
  if (neighbour) {
    const bodies = bodiesOf(neighbour, templates);
    const body = direction < 0 ? bodies.at(-1) : bodies[0];
    const inner = body === undefined ? undefined : neighbour.bodies[body];
    if (inner) {
      if (direction < 0) inner.push(node);
      else inner.unshift(node);
    } else list.splice(direction < 0 ? index - 1 : index + 1, 0, node);
    return copy;
  }
  if (!parentPlace) return nodes; // already first or last
  parentPlace.list.splice(parentPlace.index + (direction < 0 ? 0 : 1), 0, node);
  return copy;
}

// The block that wrote each line of the source, from 1.
export function blockOfLine(nodes: BlockNode[], templates: BlockTemplate[]): number[] {
  const lines: number[] = [0];
  const write = (list: BlockNode[]) => {
    for (const node of list) {
      const template = templates.find((t) => t.id === node.template);
      lines.push(node.key);
      for (const part of template?.parts ?? []) {
        if (part.kind !== "body") continue;
        write(node.bodies[part.id] ?? []);
        lines.push(node.key); // the line that closes or carries on after the body
      }
    }
  };
  write(nodes);
  return lines;
}
