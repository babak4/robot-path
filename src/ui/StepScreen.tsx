import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { MapView } from "../render/MapView";
import type { Step } from "../steps";
import { Editor } from "./Editor";
import { Messages } from "./Messages";
import { HintButton } from "./Hint";
import { Tick } from "./Tick";
import { usePlayback } from "./usePlayback";

type Props = {
  step: Step;
  next: Step | null;
  onNext: (id: string) => void;
  status: ComponentChildren; // the header's right-hand end
  hintBought: boolean;
  hintOffered: boolean;
  onHint: () => void;
  onSolved: () => void;
  summary: string | null; // the level's result, once it is settled
  remix: boolean; // playing the changed puzzle, to win a cell back
  onRemix: (() => void) | null; // offered while that would win a cell back
};

// Give this a key of the step's id, so that a new step starts fresh.
export function StepScreen(props: Props) {
  const { step, next, onNext, status, hintBought, hintOffered, onHint, onSolved, summary } = props;
  const { remix, onRemix } = props;
  const puzzle = (remix && step.remix) || step.puzzle;
  const { showing, attempt, sliding, run, nextLine, reset } = usePlayback(puzzle);
  const source = useRef(puzzle.starter);
  const runSource = () => run(source.current);
  const reached = showing.outcome?.reached === true;
  const solved = useRef(onSolved);
  solved.current = onSolved;
  useEffect(() => {
    if (reached) solved.current();
  }, [reached]);

  return (
    <div class="screen">
      <header class="header">
        <div class="subject">
          <h1>{step.subject}</h1>
          <a href={step.docsUrl} target="_blank" rel="noreferrer">
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{status}</div>
      </header>
      <main class="body">
        <section class="map" aria-label="Map">
          <MapView
            map={puzzle.map}
            robot={showing.robot}
            sliding={sliding}
            reached={reached}
            crate={showing.crate}
            scanning={showing.scanning}
          />
          <p class={reached ? "done" : undefined}>
            {reached && (
              <>
                <Tick />
                Done:{" "}
              </>
            )}
            {step.goalText}
          </p>
        </section>
        <section class="code" aria-label="Code">
          <div class="code-content">
            <div class="card briefing">
              <p>{step.briefing}</p>
              <p class="python-note">
                <strong>Coming from Python</strong> {step.pythonNote}
              </p>
            </div>
            {remix && (
              <div class="card hint" role="note" aria-label="Changed puzzle">
                <p>
                  <strong>A changed puzzle.</strong> Solve it with no hint to win back the cell this
                  step lost.
                </p>
              </div>
            )}
            {hintBought && !remix && (
              <div class="card hint" role="note" aria-label="Hint">
                <p>
                  <strong>Hint</strong> {step.hint}
                </p>
              </div>
            )}
            <Editor
              starter={puzzle.starter}
              attempt={attempt}
              marks={{
                line: showing.line,
                errors: showing.diagnostics.map((diagnostic) => diagnostic.span),
                unsupported: showing.unsupported?.span ?? null,
              }}
              onChange={(text) => {
                source.current = text;
                reset();
              }}
              onRun={runSource}
            />
            <Messages
              showing={showing}
              solution={puzzle.solution}
              success={step.successText}
              summary={summary}
              onRemix={onRemix}
              next={next}
              onNext={onNext}
            />
          </div>
          <div class="controls">
            <button type="button" class="button button-run" onClick={runSource}>
              Run
            </button>
            <button type="button" class="button" onClick={() => nextLine(source.current)}>
              Next line
            </button>
            <HintButton offered={hintOffered && !remix} onBuy={onHint} />
          </div>
        </section>
      </main>
    </div>
  );
}
