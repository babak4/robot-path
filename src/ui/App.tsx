import { useState } from "preact/hooks";
import { nextStep, steps } from "../steps";
import { StepScreen } from "./StepScreen";

export function App() {
  const [stepId, setStepId] = useState(steps[0]?.id);
  const step = steps.find((candidate) => candidate.id === stepId);
  if (!step) return null;
  return <StepScreen key={step.id} step={step} next={nextStep(step.id)} onNext={setStepId} />;
}
