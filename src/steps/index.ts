import { step0 } from "./step-0";
import { step11 } from "./step-1-1";
import { step12 } from "./step-1-2";
import { step13 } from "./step-1-3";
import { step14 } from "./step-1-4";
import { step15 } from "./step-1-5";
import { step16 } from "./step-1-6";
import { step21 } from "./step-2-1";
import { step22 } from "./step-2-2";
import { step23 } from "./step-2-3";
import { step24 } from "./step-2-4";
import { step25 } from "./step-2-5";
import { step26 } from "./step-2-6";
import { step31 } from "./step-3-1";
import { step32 } from "./step-3-2";
import { step33 } from "./step-3-3";
import { step34 } from "./step-3-4";
import { step35 } from "./step-3-5";
import { step36 } from "./step-3-6";
import { step41 } from "./step-4-1";
import { step42 } from "./step-4-2";
import { step43 } from "./step-4-3";
import { step44 } from "./step-4-4";
import { step45 } from "./step-4-5";
import { step46 } from "./step-4-6";
import { step51 } from "./step-5-1";
import { step52 } from "./step-5-2";
import { step53 } from "./step-5-3";
import { step54 } from "./step-5-4";
import { step55 } from "./step-5-5";
import { step56 } from "./step-5-6";
import { step61 } from "./step-6-1";
import { step62 } from "./step-6-2";
import { step63 } from "./step-6-3";
import { step64 } from "./step-6-4";
import { step65 } from "./step-6-5";
import { step66 } from "./step-6-6";
import { step71 } from "./step-7-1";
import { step72 } from "./step-7-2";
import { step73 } from "./step-7-3";
import { step74 } from "./step-7-4";
import type { CodeStep, Step } from "./types";

export type { CodeStep, Puzzle, Step, TerminalStep } from "./types";

export const steps: Step[] = [
  step0,
  step11,
  step12,
  step13,
  step14,
  step15,
  step16,
  step21,
  step22,
  step23,
  step24,
  step25,
  step26,
  step31,
  step32,
  step33,
  step34,
  step35,
  step36,
  step41,
  step42,
  step43,
  step44,
  step45,
  step46,
  step51,
  step52,
  step53,
  step54,
  step55,
  step56,
  step61,
  step62,
  step63,
  step64,
  step65,
  step66,
  step71,
  step72,
  step73,
  step74,
];

// The steps with a Rust program: all but those of levels 0 and 7.
export const codeSteps = steps.filter((step): step is CodeStep => step.mode !== "terminal");

export function nextStep(id: string): Step | null {
  const index = steps.findIndex((step) => step.id === id);
  return index < 0 ? null : (steps[index + 1] ?? null);
}
