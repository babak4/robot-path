import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cloneable, commands } from "../../lang-corpus/commands";
import { run } from "./index";

// npm run verify:rust checks the same expectations against the real rustc.
type Program = { name: string; source: string; expect: { code: string | null; line: number }[] };

const programs: Program[] = readdirSync("lang-corpus")
  .filter((file) => file.endsWith(".json"))
  .flatMap((file) => JSON.parse(readFileSync(join("lang-corpus", file), "utf8")));

describe("lang-corpus/", () => {
  it.each(programs)("$name", ({ source, expect: expected }) => {
    const result = run(source, commands, { cloneable });
    expect(result.kind).toBe(expected.length === 0 ? "trace" : "error");
    const errors =
      result.kind === "error"
        ? result.diagnostics.map((d) => ({ code: d.code, line: d.span.line }))
        : [];
    expect(errors).toEqual(expected);
  });
});
