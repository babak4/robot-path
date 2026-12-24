import { useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  canBuyHint,
  isBlocked,
  isOpen,
  isScored,
  levelCells,
  levelOf,
  recordOf,
  replayWinsCell,
  solve,
  useHint,
  type Progress,
} from "../progress";
import { nextStep, steps } from "../steps";
import {
  ENDING,
  endsLevel,
  isFinished,
  levelPlace,
  nextLevelStart,
  placeLevel,
  whereToStart,
  winBackSteps,
} from "./levelEnd";
import { EndingScreen } from "./EndingScreen";
import { LevelScreen } from "./LevelScreen";
import { levelSummary } from "./levelSummary";
import { SaveCode } from "./SaveCode";
import { StepScreen } from "./StepScreen";
import { stepLabel } from "./stepLabel";
import { TerminalScreen } from "./TerminalScreen";
import { useProgress } from "./useProgress";

const ids = steps.map((step) => step.id);

// The open steps, each settled level's screen just after its last open step.
function places(progress: Progress): { value: string; label: string }[] {
  const open = ids.filter((id) => isOpen(progress, id, ids));
  const found = open.flatMap((id, index) => {
    const step = { value: id, label: `Step ${id}${recordOf(progress, id).solved ? ", done" : ""}` };
    const level = levelOf(id);
    const last = levelOf(open[index + 1] ?? "") !== level;
    if (!last || !progress.levels[level]) return [step];
    return [step, { value: levelPlace(level), label: `How level ${level} went` }];
  });
  return isFinished(progress, ids) ? [...found, { value: ENDING, label: "The ending" }] : found;
}

export function App() {
  const { progress, setProgress, kept } = useProgress();
  // A step id, or a level screen such as "level-1".
  const [place, setPlace] = useState(() => whereToStart(progress, ids) ?? "");
  // The step whose changed puzzle is being played, to win a cell back.
  const [remixOf, setRemixOf] = useState<string | null>(null);
  // Each screen draws the list of steps anew. Someone going through it with the arrow keys
  // keeps the focus on it.
  const list = useRef<HTMLSelectElement>(null);
  const fromList = useRef(false);
  useLayoutEffect(() => {
    if (fromList.current) list.current?.focus();
    fromList.current = false;
  }, [place]);
  const goTo = (id: string | undefined, { remix = false } = {}) => {
    setRemixOf(remix && id ? id : null);
    setPlace(id ?? "");
  };

  const shownLevel = placeLevel(place);
  const settledShown = shownLevel === null ? undefined : progress.levels[shownLevel];
  const step = steps.find((candidate) => candidate.id === place);
  const level = shownLevel ?? (place === ENDING ? 7 : levelOf(step?.id ?? ""));

  const status = (
    <>
      <span>{step ? stepLabel(step.id) : `Level ${level}`}</span>
      {isScored(level) && (
        <span class="cells" data-testid="cells">
          {settledShown?.earned ?? levelCells(progress, ids, level)} of 12 cells
          {progress.bonus > 0 && `, ${progress.bonus} bonus`}
        </span>
      )}
      <label class="goto">
        <span class="visually-hidden">Go to step</span>
        <select
          ref={list}
          value={place}
          onChange={(event) => {
            fromList.current = true;
            goTo(event.currentTarget.value);
          }}
        >
          {places(progress).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <SaveCode
        progress={progress}
        kept={kept}
        onRestore={(restored) => {
          setProgress(restored);
          goTo(whereToStart(restored, ids));
        }}
      />
    </>
  );

  if (settledShown) {
    return (
      <LevelScreen
        key={place}
        level={level}
        settled={settledShown}
        status={status}
        nextStart={nextLevelStart(level, ids)}
        winBack={winBackSteps(progress, steps, level)}
        onStart={(id) => goTo(id)}
        onReplay={(id) => goTo(id, { remix: true })}
      />
    );
  }
  if (place === ENDING) return <EndingScreen status={status} />;
  if (!step) return null;
  if (step.mode === "terminal") {
    return (
      <TerminalScreen
        key={step.id}
        step={step}
        next={nextStep(step.id)}
        onNext={goTo}
        onEnding={() => goTo(ENDING)}
        status={status}
        onSolved={() => setProgress((now) => solve(now, step.id, ids))}
      />
    );
  }
  const record = recordOf(progress, step.id);
  const settled = progress.levels[level];
  const remix = remixOf === step.id;
  const canWinBack = step.remix !== null && replayWinsCell(record, isBlocked(progress, level));
  // The level screen follows the level's last step, and a replay that won a cell back.
  const seeLevel = settled && (remix || endsLevel(step.id, ids));

  return (
    <StepScreen
      key={`${step.id}${remix ? " remix" : ""}`}
      step={step}
      next={nextStep(step.id)}
      onNext={goTo}
      status={status}
      hintBought={record.hintUsed}
      hintOffered={canBuyHint(progress, step.id)}
      onHint={() => setProgress((now) => useHint(now, step.id))}
      onSolved={() => setProgress((now) => solve(now, step.id, ids, { remix }))}
      summary={settled ? levelSummary(level, settled) : null}
      remix={remix}
      onRemix={canWinBack && !remix ? () => setRemixOf(step.id) : null}
      onSeeLevel={seeLevel ? () => goTo(levelPlace(level)) : null}
    />
  );
}
