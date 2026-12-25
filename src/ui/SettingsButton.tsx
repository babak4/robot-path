import { useState } from "preact/hooks";
import { playSound } from "./sounds";
import { TEXT_SIZES, type Settings } from "./settings";
import { useDismiss } from "./useDismiss";

type Props = { settings: Settings; onChange: (settings: Settings) => void };

export function SettingsButton({ settings, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const holder = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  return (
    <div
      class="save"
      ref={holder}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        event.currentTarget.querySelector("button")?.focus();
      }}
    >
      <button
        type="button"
        class="button button-small"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Settings
      </button>
      {open && (
        <div class="card save-panel settings-panel" role="group" aria-label="Settings">
          <label>
            <input
              type="checkbox"
              checked={settings.sound}
              onChange={(event) => {
                onChange({ ...settings, sound: event.currentTarget.checked });
                playSound("turn"); // so that the player hears how loud it is
              }}
            />
            Sound effects
          </label>
          <fieldset>
            <legend>Text size</legend>
            {TEXT_SIZES.map((size) => (
              <label key={size}>
                <input
                  type="radio"
                  name="text-size"
                  checked={settings.textSize === size}
                  onChange={() => onChange({ ...settings, textSize: size })}
                />
                {size}%
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );
}
