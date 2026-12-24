import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md: src/lang and src/progress must not import from src/ui or src/render.
// The M1 plan adds that src/lang must not import from src/world, and that
// src/world must not import from src/ui or src/render either. The M4 plan adds
// that src/blocks must not import from src/ui, src/render or src/world.
// Matches the start of any import path: from "x", import "x" and import("x").
const importOf = String.raw`(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'\x60]`;
const importFrom = (folders: string) =>
  new RegExp(importOf + String.raw`[^"'\x60]*\/(${folders})(\/|["'\x60])`);
const library = new RegExp(importOf + "preact");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const rules = [
  { dir: "src/lang", banned: [importFrom("ui|render|world"), library] },
  { dir: "src/progress", banned: [importFrom("ui|render"), library] },
  { dir: "src/world", banned: [importFrom("ui|render")] },
  { dir: "src/blocks", banned: [importFrom("ui|render|world"), library] },
];

describe("module boundaries", () => {
  it.each(rules)("$dir only imports what it may", ({ dir, banned }) => {
    for (const file of sourceFiles(dir)) {
      const text = readFileSync(file, "utf8");
      for (const pattern of banned) expect(text, file).not.toMatch(pattern);
    }
  });
});
