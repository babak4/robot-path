import type { Span } from "../lang";

// What to underline for a span. rustc puts a missing ";" at a point between two
// characters, so an empty span takes in the character before it.
export function underlineRange(source: string, { start, end }: Span): { from: number; to: number } {
  if (end > start) return { from: start, to: end };
  const from = Math.max(start - 1, 0);
  return { from, to: Math.min(from + 1, source.length) };
}
