import { useEffect, useRef } from "preact/hooks";

// The hint, once it is open. fresh: it was opened just now, by a button that has gone, so the
// focus comes here.
export function HintCard({ text, fresh }: { text: string; fresh: boolean }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (fresh) card.current?.focus();
  }, []);
  return (
    <div class="card hint" role="note" aria-label="Hint" tabIndex={-1} ref={card}>
      <p>
        <strong>Hint</strong> {text}
      </p>
    </div>
  );
}
