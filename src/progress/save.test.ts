import { describe, expect, it } from "vitest";
import { emptyProgress, solve, useHint } from "./progress";
import {
  fromData,
  fromSaveCode,
  load,
  loadAtStart,
  save,
  STORAGE_KEY,
  toSaveCode,
  UNREADABLE_KEY,
} from "./save";

const ids = ["0", "1.1", "1.2", "1.3", "1.4", "1.5", "1.6"];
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

describe("a save from before level 0 was in the game", () => {
  const older = Object.fromEntries(Object.entries(played.steps).filter(([id]) => id !== "0"));

  it("counts step 0 as solved if 1.1 is", () => {
    const result = fromData({ ...played, steps: older });
    expect(result).toEqual({ ok: true, progress: played });
  });

  it("leaves step 0 to be played if 1.1 is not solved", () => {
    const hinted = useHint(emptyProgress(), "1.1");
    expect(fromData(hinted)).toEqual({ ok: true, progress: hinted });
    expect(fromData(emptyProgress())).toEqual({ ok: true, progress: emptyProgress() });
  });

  it("takes only the ids that steps have", () => {
    const record = { solved: true, hintUsed: false, wonBack: false };
    expect(fromData({ ...played, steps: { "0": record } }).ok).toBe(true);
    for (const id of ["1", "00", "0.", "10.1"])
      expect(fromData({ ...played, steps: { [id]: record } }).ok, id).toBe(false);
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

describe("loading as the game starts", () => {
  const unreadable = [
    ["damaged", "{not json"],
    ["from a newer version", JSON.stringify({ ...played, version: 2 })],
  ] as const;

  it("says progress is kept when the browser stores it, with or without a save", () => {
    const store = memoryStore();
    expect(loadAtStart(store)).toEqual({ progress: emptyProgress(), kept: true });
    save(store, played);
    expect(loadAtStart(store)).toEqual({ progress: played, kept: true });
    expect(load(store)).toEqual(played);
    expect(store.items.has(UNREADABLE_KEY)).toBe(false);
  });

  it.each(unreadable)("leaves text that is %s as it is, and copies it", (_, text) => {
    const store = memoryStore();
    store.items.set(STORAGE_KEY, text);
    expect(loadAtStart(store)).toEqual({
      progress: emptyProgress(),
      kept: true,
      unreadable: text,
    });
    expect(store.items.get(STORAGE_KEY)).toBe(text);
    expect(store.items.get(UNREADABLE_KEY)).toBe(text);
    save(store, played);
    expect(store.items.get(UNREADABLE_KEY)).toBe(text);
  });

  it.each(unreadable)("says nothing is kept when text %s cannot be copied", (_, text) => {
    const store = memoryStore();
    store.items.set(STORAGE_KEY, text);
    const full = {
      getItem: store.getItem,
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadAtStart(full)).toEqual({
      progress: emptyProgress(),
      kept: false,
      unreadable: text,
    });
    expect(store.items.get(STORAGE_KEY)).toBe(text);
  });

  it("says nothing is kept when storage is missing or blocked", () => {
    expect(loadAtStart(null)).toEqual({ progress: emptyProgress(), kept: false });
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadAtStart(full)).toEqual({ progress: emptyProgress(), kept: false });
  });

  it("writes nothing when what is stored cannot be looked at", () => {
    const store = memoryStore();
    const hidden = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: store.setItem,
    };
    expect(loadAtStart(hidden)).toEqual({ progress: emptyProgress(), kept: false });
    expect(store.items.size).toBe(0);
  });
});
