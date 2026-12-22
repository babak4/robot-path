import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md: src/lang and src/progress must not import from src/ui or src/render.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("module boundaries", () => {
  for (const dir of ["src/lang", "src/progress"]) {
    it(`${dir} does not import the interface or the map`, () => {
      for (const file of sourceFiles(dir)) {
        const text = readFileSync(file, "utf8");
        expect(text, file).not.toMatch(/from\s+["'][^"']*\/(ui|render)(\/|["'])/);
        expect(text, file).not.toMatch(/from\s+["']preact/);
      }
    });
  }
});
