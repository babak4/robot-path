import { describe, expect, it } from "vitest";
import { emptyProgress, solve, useHint } from "./progress";
import { fromData, fromSaveCode, load, save, STORAGE_KEY, toSaveCode } from "./save";

const ids = ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"];
const played = ids.reduce((now, id) => solve(now, id, ids), useHint(emptyProgress(), "1.2"));

function memoryStore() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe("save codes", () => {
  it("restore exactly what they were made from", () => {
    const code = toSaveCode(played);
    expect(code).toMatch(/^RP1-[A-Za-z0-9_-]+-[0-9a-z]+$/);
    expect(fromSaveCode(code)).toEqual({ ok: true, progress: played });
    expect(fromSaveCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `)).toEqual({
      ok: true,
      progress: played,
    });
  });

  it("reject a code with a changed, missing or extra letter, with a clear message", () => {
    const code = toSaveCode(played);
    const changed = code.slice(0, 10) + (code[10] === "A" ? "B" : "A") + code.slice(11);
    for (const damaged of [changed, code.slice(0, -1), code.slice(1), `${code}x`, "hello"]) {
      const result = fromSaveCode(damaged);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toContain("damaged");
    }
    expect(fromSaveCode("")).toEqual({ ok: false, message: "Paste a save code first." });
  });

  it("reject progress from a newer version", () => {
    const result = fromData({ ...played, version: 2 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("newer version");
  });

  it("reject data with a wrong field", () => {
    expect(fromData({ ...played, bonus: -1 }).ok).toBe(false);
    expect(fromData({ ...played, steps: { "1.1": { solved: "yes" } } }).ok).toBe(false);
    expect(fromData({ ...played, levels: { 1: { passed: true } } }).ok).toBe(false);
    expect(fromData(null).ok).toBe(false);
  });
});

describe("saving in the browser", () => {
  it("keeps progress across a reload", () => {
    const store = memoryStore();
    expect(save(store, played)).toBe(true);
    expect(load(store)).toEqual(played);
  });

  it("starts afresh when storage is missing, blocked or damaged", () => {
    expect(load(null)).toEqual(emptyProgress());
    expect(save(null, played)).toBe(false);
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(load(blocked)).toEqual(emptyProgress());
    expect(save(blocked, played)).toBe(false);
    const store = memoryStore();
    store.items.set(STORAGE_KEY, "{not json");
    expect(load(store)).toEqual(emptyProgress());
  });
});
