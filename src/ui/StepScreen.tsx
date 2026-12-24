import { useRef } from "preact/hooks";
import { MapView } from "../render/MapView";
import type { Step } from "../steps";
import { Editor } from "./Editor";
import { Messages } from "./Messages";
import { stepLabel } from "./stepLabel";
import { Tick } from "./Tick";
import { usePlayback } from "./usePlayback";

type Props = { step: Step; next: Step | null; onNext: (id: string) => void };

// Give this a key of the step's id, so that a new step starts fresh.
export function StepScreen({ step, next, onNext }: Props) {
  const { puzzle } = step;
  const { showing, attempt, sliding, run, nextLine, reset } = usePlayback(puzzle);
  const source = useRef(puzzle.starter);
  const runSource = () => run(source.current);
  const reached = showing.outcome?.reached === true;

  return (
    <div class="screen">
      <header class="header">
        <div class="subject">
          <h1>{step.subject}</h1>
          <a href={step.docsUrl} target="_blank" rel="noreferrer">
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{stepLabel(step.id)}</div>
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
          </div>
        </section>
      </main>
    </div>
  );
}
