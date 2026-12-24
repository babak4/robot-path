import { useEffect, useState } from "preact/hooks";
import { browserStore, load, save, type Progress } from "../progress";

// The player's progress, loaded once and saved after every change. kept is false when
// the browser would not store it, so the screen can suggest a save code instead.
export function useProgress() {
  const [progress, setProgress] = useState<Progress>(() => load(browserStore()));
  const [kept, setKept] = useState(true);
  useEffect(() => setKept(save(browserStore(), progress)), [progress]);
  return { progress, setProgress, kept };
}
