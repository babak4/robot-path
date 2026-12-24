import { useState } from "preact/hooks";
import { fromSaveCode, toSaveCode, type Progress } from "../progress";

type Props = { progress: Progress; kept: boolean; onRestore: (progress: Progress) => void };

// A backup of progress as text, because browser storage can be cleared.
export function SaveCode({ progress, kept, onRestore }: Props) {
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [note, setNote] = useState("");
  const code = toSaveCode(progress);
  return (
    <div class="save">
      <button
        type="button"
        class="button button-small"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Save code
      </button>
      {open && (
        <div class="card save-panel" role="group" aria-label="Save code">
          {!kept && (
            <p>This browser is not keeping your progress. Copy the save code to keep it.</p>
          )}
          <label>
            Your save code
            <textarea readOnly rows={3} value={code} />
          </label>
          <button
            type="button"
            class="button button-small"
            onClick={() => {
              navigator.clipboard?.writeText(code).then(
                () => setNote("Copied."),
                () => setNote("Select the code and copy it yourself."),
              );
            }}
          >
            Copy
          </button>
          <label>
            Paste a save code
            <textarea
              rows={3}
              value={pasted}
              onInput={(event) => setPasted(event.currentTarget.value)}
            />
          </label>
          <button
            type="button"
            class="button button-small"
            onClick={() => {
              const restored = fromSaveCode(pasted);
              if (!restored.ok) {
                setNote(restored.message);
                return;
              }
              onRestore(restored.progress);
              setPasted("");
              setNote("Your progress is back.");
            }}
          >
            Restore
          </button>
          <p role="status">{note}</p>
        </div>
      )}
    </div>
  );
}
