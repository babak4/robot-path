import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run, type CommandSignature } from "./index";

// npm run verify:rust checks the same expectations against the real rustc.
type Program = { name: string; source: string; expect: { code: string | null; line: number }[] };

const programs: Program[] = readdirSync("lang-corpus")
  .filter((file) => file.endsWith(".json"))
  .flatMap((file) => JSON.parse(readFileSync(join("lang-corpus", file), "utf8")));
const commands: CommandSignature[] = [
  { name: "walk", params: [{ name: "tiles", type: "u32" }] },
  { name: "turn_left", params: [] },
  { name: "turn_right", params: [] },
];

describe("lang-corpus/", () => {
  it.each(programs)("$name", ({ source, expect: expected }) => {
    const result = run(source, commands);
    expect(result.kind).toBe(expected.length === 0 ? "trace" : "error");
    const errors =
      result.kind === "error"
        ? result.diagnostics.map((d) => ({ code: d.code, line: d.span.line }))
        : [];
    expect(errors).toEqual(expected);
  });
});
