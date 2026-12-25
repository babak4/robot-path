import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { CELLS_PER_STEP, levelOf, STEPS_PER_LEVEL, type Settlement } from "../progress";
import type { Step } from "../steps";
import { levelInfo, PLAYGROUND_URL } from "../steps/levels";
import { levelSummary } from "./levelSummary";

type Props = {
  level: number;
  settled: Settlement;
  status: ComponentChildren; // the header's right-hand end
  nextStart: string | null; // the first step of the next level in the game, if any
  winBack: Step[]; // while the level is blocked: the steps that can win a cell back
  onStart: (id: string) => void;
  onReplay: (id: string) => void; // plays that step's changed puzzle
};

const TOTAL = STEPS_PER_LEVEL * CELLS_PER_STEP;

// Shown once a level is settled: what it came to, the crew log, the new ability and the
// Playground exercise. Then on to the next level, or back to win a cell.
export function LevelScreen(props: Props) {
  const { level, settled, status, nextStart, winBack, onStart, onReplay } = props;
  const info = levelInfo(level);
  const [answerShown, setAnswerShown] = useState(false);
  // The button that shows the answer goes, so the focus moves on to it.
  const answer = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (answerShown) answer.current?.focus();
  }, [answerShown]);
  if (!info) return null;
  const exercise = info.exercise;

  return (
    <div class="screen level-screen">
      <header class="header">
        <div class="subject">
          <h1 tabIndex={-1}>
            Level {level}: {info.title}
          </h1>
          <a href={info.docsUrl} target="_blank" rel="noreferrer">
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{status}</div>
      </header>
      <main class="level-body">
        <section class="card" aria-label="Cells">
          <h2>
            {settled.earned} of {TOTAL} cells
          </h2>
          <p class="level-cells" aria-hidden="true">
            {Array.from({ length: TOTAL }, (_, index) => (
              <span key={index} class={index < settled.earned ? "cell full" : "cell"} />
            ))}
          </p>
          <p class="summary">{levelSummary(level, settled)}</p>
        </section>
        <section class="card" aria-label="Crew log">
          <h2>Crew log found</h2>
          <blockquote class="log">{info.log}</blockquote>
        </section>
        <section class="card" aria-label="New ability">
          <h2>New ability: {info.ability}</h2>
          <p>
            The {info.repaired.toLowerCase()} {info.plural ? "are" : "is"} repaired.
          </p>
        </section>
        {exercise && (
          <section class="card" aria-label="Exercise">
            <h2>Try it in the Rust Playground</h2>
            <p>{exercise.task}</p>
            <p>
              <a href={PLAYGROUND_URL} target="_blank" rel="noreferrer">
                Open the Rust Playground
              </a>
            </p>
            {answerShown ? (
              <>
                <h3 tabIndex={-1} ref={answer}>
                  One answer
                </h3>
                <pre>{exercise.answer}</pre>
                <h3>It prints</h3>
                <pre>{exercise.prints}</pre>
              </>
            ) : (
              <button type="button" class="button" onClick={() => setAnswerShown(true)}>
                Show one answer
              </button>
            )}
          </section>
        )}
        {settled.passed ? (
          nextStart ? (
            <button type="button" class="button button-run" onClick={() => onStart(nextStart)}>
              Start level {levelOf(nextStart)}
            </button>
          ) : (
            <p class="card">Level {level + 1} is not built yet.</p>
          )
        ) : (
          <section class="card" aria-label="Win a cell back">
            <h2>Win a cell back</h2>
            <p>
              Each of these steps used the hint. Solve its changed puzzle with no hint, and it earns
              its second cell.
            </p>
            {winBack.length > 0 ? (
              <ul class="win-back">
                {winBack.map((step) => (
                  <li key={step.id}>
                    <button type="button" class="button" onClick={() => onReplay(step.id)}>
                      Replay step {step.id}: {step.subject}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No step built so far can win a cell back.</p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
