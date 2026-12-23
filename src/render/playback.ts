import type { Frame } from "../world";

// Frames that play together: one line of code. end is exclusive.
export type LineGroup = { line: number; start: number; end: number };

export function lineGroups(frames: Frame[]): LineGroup[] {
  const groups: LineGroup[] = [];
  frames.forEach(({ line }, index) => {
    const last = groups.at(-1);
    if (last?.line === line) last.end = index + 1;
    else groups.push({ line, start: index, end: index + 1 });
  });
  return groups;
}
