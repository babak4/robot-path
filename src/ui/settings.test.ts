import { describe, expect, it } from "vitest";
import { defaultSettings, loadSettings, saveSettings, SETTINGS_KEY } from "./settings";

function storeWith(text: string | null) {
  const kept = new Map<string, string>(text === null ? [] : [[SETTINGS_KEY, text]]);
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

describe("settings", () => {
  it("start with no sound and text at 100%", () => {
    expect(loadSettings(storeWith(null))).toEqual({ sound: false, textSize: 100 });
    expect(loadSettings(null)).toEqual(defaultSettings);
  });
  it("come back as they were saved", () => {
    const store = storeWith(null);
    saveSettings(store, { sound: true, textSize: 150 });
    expect(loadSettings(store)).toEqual({ sound: true, textSize: 150 });
  });
  it.each(["{", "null", "7", '{"sound":"yes","textSize":900}'])(
    "ignore what is damaged: %s",
    (text) => {
      expect(loadSettings(storeWith(text))).toEqual(defaultSettings);
    },
  );
  it("do not fail when the browser keeps nothing", () => {
    const full = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadSettings(full)).toEqual(defaultSettings);
    expect(() => saveSettings(full, defaultSettings)).not.toThrow();
  });
});
