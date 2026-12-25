import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { PLAYGROUND_URL } from "../steps/levels";
import { copyText } from "./copyText";
import { useDismiss } from "./useDismiss";

// program: the player's program for the Rust Playground, or null if a gap is still empty.
type Props = { program: () => string | null };

// Copies the player's program, with stand-ins for the robot's commands, so that the real
// compiler can judge it.
export function RealThing({ program }: Props) {
  const [shown, setShown] = useState<{ text: string; copied: boolean } | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!shown) return;
    if (shown.copied) link.current?.focus();
    else text.current?.select();
  }, [shown]);
  const holder = useDismiss<HTMLDivElement>(shown !== null, () => setShown(null));
  const close = () => {
    setShown(null);
    opener.current?.focus();
  };
  const open = async () => {
    const made = program();
    if (made !== null) setShown({ text: made, copied: await copyText(made) });
  };
  return (
    <div class="popover" ref={holder}>
      <button
        type="button"
        class="button"
        ref={opener}
        aria-expanded={shown !== null}
        onClick={() => (shown ? close() : void open())}
      >
        See the real thing
      </button>
      {shown && (
        <div
          class="card above-controls"
          role="dialog"
          aria-label="See the real thing"
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          <p>
            {shown.copied ? (
              <strong>Copied. Paste it into the Rust Playground.</strong>
            ) : (
              <strong>Your browser did not let the game copy. Copy this yourself.</strong>
            )}
          </p>
          {!shown.copied && (
            <textarea readOnly rows={6} value={shown.text} ref={text} aria-label="Your program" />
          )}
          <p>
            It is your program for the real Rust compiler. The robot’s commands only print what they
            were asked to do.
          </p>
          <div class="hint-choices">
            <a href={PLAYGROUND_URL} target="_blank" rel="noreferrer" ref={link}>
              Open the Rust Playground
            </a>
            <button type="button" class="button button-small" onClick={close}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
