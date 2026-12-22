import { step11 } from "./step-1-1";
import type { Step } from "./types";

export type { Puzzle, Step } from "./types";

export const steps: Step[] = [step11];

export function nextStep(id: string): Step | null {
  const index = steps.findIndex((step) => step.id === id);
  return index < 0 ? null : (steps[index + 1] ?? null);
}
