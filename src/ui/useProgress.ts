import { useRef, useState } from "preact/hooks";
import { browserStore, loadAtStart, save, type Progress } from "../progress";

// The player's progress, loaded once. Each change is saved at once, before the screen
// updates, so that a hint just paid for survives an immediate reload. kept is false when
// the browser would not store it, so the screen can suggest a save code instead.
export function useProgress() {
  const [start] = useState(() => loadAtStart(browserStore()));
  const [progress, setProgress] = useState(start.progress);
  const latest = useRef(progress);
  const [kept, setKept] = useState(start.kept);
  const update = (change: Progress | ((now: Progress) => Progress)) => {
    const next = typeof change === "function" ? change(latest.current) : change;
    if (next === latest.current) return;
    latest.current = next;
    setKept(save(browserStore(), next));
    setProgress(next);
  };
  return { progress, setProgress: update, kept, unreadable: start.unreadable ?? null };
}
