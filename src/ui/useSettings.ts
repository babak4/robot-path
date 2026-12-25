import { useLayoutEffect, useState } from "preact/hooks";
import { browserStore } from "../progress";
import { loadSettings, saveSettings, type Settings } from "./settings";
import { switchSound } from "./sounds";

export function useSettings() {
  const [settings, setShown] = useState(() => {
    const loaded = loadSettings(browserStore());
    switchSound(loaded.sound);
    return loaded;
  });
  // Every size of text in style.css is multiplied by this.
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--text", String(settings.textSize / 100));
  }, [settings.textSize]);
  const setSettings = (next: Settings) => {
    switchSound(next.sound); // at once, so that the first sound can answer the click
    saveSettings(browserStore(), next);
    setShown(next);
  };
  return { settings, setSettings };
}
