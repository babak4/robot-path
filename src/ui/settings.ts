// Sound and text size. They are kept in the browser apart from progress, so a save code does
// not carry them and a damaged save does not lose them.
export const SETTINGS_KEY = "robot-path-settings";
export const TEXT_SIZES = [100, 125, 150] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export type Settings = { sound: boolean; textSize: TextSize };

export const defaultSettings: Settings = { sound: false, textSize: 100 };

type Store = Pick<Storage, "getItem" | "setItem">;

// Anything that is missing or damaged falls back to its default.
export function loadSettings(store: Store | null): Settings {
  try {
    const data: unknown = JSON.parse(store?.getItem(SETTINGS_KEY) ?? "null");
    if (typeof data !== "object" || data === null) return defaultSettings;
    const { sound, textSize } = data as Record<string, unknown>;
    return {
      sound: sound === true,
      textSize: TEXT_SIZES.find((size) => size === textSize) ?? defaultSettings.textSize,
    };
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(store: Store | null, settings: Settings): void {
  try {
    store?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The settings still hold until the page is closed.
  }
}
