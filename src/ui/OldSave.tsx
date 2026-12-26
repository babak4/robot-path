import { useEffect, useRef, useState } from "preact/hooks";
import { copyText } from "./copyText";

type Props = { text: string }; // the save that could not be read, as it was stored

// Said once as the page opens: the old progress is not lost, but the game cannot read it.
export function OldSave({ text }: Props) {
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState<boolean | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (copied === false) box.current?.select();
  }, [copied]);
  if (!open) return null;
  // Back to where the player begins: the terminal's prompt, or the heading.
  const close = () => {
    setOpen(false);
    (document.getElementById("terminal-input") ?? document.querySelector("h1"))?.focus();
  };
  return (
    <section class="card old-save" role="alert" aria-label="Old save">
      <p>
        <strong>The game could not read your saved progress,</strong> so it has started afresh. The
        old save may be damaged, or come from a newer version of the game. Copy it if you want to
        keep it.
      </p>
      {copied === false && (
        <textarea readOnly rows={3} value={text} aria-label="The old save" ref={box} />
      )}
      {copied !== null && (
        <p>{copied ? "Copied." : "Your browser did not let the game copy. Copy this yourself."}</p>
      )}
      <div class="hint-choices">
        <button
          type="button"
          class="button button-small"
          onClick={() => void copyText(text).then(setCopied)}
        >
          Copy the old save
        </button>
        <button type="button" class="button button-small" onClick={close}>
          Close
        </button>
      </div>
    </section>
  );
}
