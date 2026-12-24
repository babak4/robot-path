import { useState } from "preact/hooks";
import {
  canBuyHint,
  isOpen,
  isScored,
  levelCells,
  levelOf,
  recordOf,
  solve,
  useHint,
  type Progress,
} from "../progress";
import { nextStep, steps } from "../steps";
import { levelSummary } from "./levelSummary";
import { SaveCode } from "./SaveCode";
import { StepScreen } from "./StepScreen";
import { stepLabel } from "./stepLabel";
import { useProgress } from "./useProgress";

const ids = steps.map((step) => step.id);

// The first open step not yet solved, so a reload carries on where the player was.
function whereToStart(progress: Progress): string | undefined {
  return ids.find((id) => isOpen(progress, id, ids) && !recordOf(progress, id).solved) ?? ids[0];
}

export function App() {
  const { progress, setProgress, kept } = useProgress();
  const [stepId, setStepId] = useState(() => whereToStart(progress));
  const step = steps.find((candidate) => candidate.id === stepId);
  if (!step) return null;
  const level = levelOf(step.id);
  const record = recordOf(progress, step.id);
  const settled = progress.levels[level];
  const open = ids.filter((id) => isOpen(progress, id, ids));

  const status = (
    <>
      <span>{stepLabel(step.id)}</span>
      {isScored(level) && (
        <span class="cells" data-testid="cells">
          {levelCells(progress, ids, level)} of 12 cells
          {progress.bonus > 0 && `, ${progress.bonus} bonus`}
        </span>
      )}
      <label class="goto">
        <span class="visually-hidden">Go to step</span>
        <select value={step.id} onChange={(event) => setStepId(event.currentTarget.value)}>
          {open.map((id) => (
            <option key={id} value={id}>
              {`Step ${id}${recordOf(progress, id).solved ? ", done" : ""}`}
            </option>
          ))}
        </select>
      </label>
      <SaveCode
        progress={progress}
        kept={kept}
        onRestore={(restored) => {
          setProgress(restored);
          setStepId(whereToStart(restored));
        }}
      />
    </>
  );

  return (
    <StepScreen
      key={step.id}
      step={step}
      next={nextStep(step.id)}
      onNext={setStepId}
      status={status}
      hintBought={record.hintUsed}
      hintOffered={canBuyHint(progress, step.id)}
      onHint={() => setProgress((now) => useHint(now, step.id))}
      onSolved={() => setProgress((now) => solve(now, step.id, ids))}
      summary={settled ? levelSummary(level, settled) : null}
    />
  );
}
