import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { useDismiss } from "./useDismiss";

type Props = { offered: boolean; onBuy: () => void };

// The paid hint. It shows its price, and asks before taking the cell.
export function HintButton({ offered, onBuy }: Props) {
  const [asking, setAsking] = useState(false);
  const confirm = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (asking) confirm.current?.focus();
  }, [asking]);
  const holder = useDismiss<HTMLDivElement>(asking, () => setAsking(false));
  if (!offered) return null;
  const close = () => {
    setAsking(false);
    opener.current?.focus();
  };
  return (
    <div class="popover" ref={holder}>
      <button
        type="button"
        class="button"
        ref={opener}
        aria-expanded={asking}
        onClick={() => setAsking(true)}
      >
        Hint (1 cell)
      </button>
      {asking && (
        <div
          class="card above-controls"
          role="dialog"
          aria-label="Use the hint?"
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          <p>
            The hint costs 1 energy cell, so this step will pay 1 cell instead of 2. The
            documentation link stays free.
          </p>
          <div class="hint-choices">
            <button
              type="button"
              class="button button-run"
              ref={confirm}
              onClick={() => {
                setAsking(false);
                onBuy();
              }}
            >
              Use the hint
            </button>
            <button type="button" class="button" onClick={close}>
              Not now
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
