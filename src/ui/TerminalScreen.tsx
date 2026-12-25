import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Step, TerminalStep } from "../steps";
import { enter, isDone, placeOf, saveFile, startTerminal } from "../terminal";
import { Checklists } from "./Checklists";
import { FileForm } from "./FileForm";
import { HintCard } from "./HintCard";
import { playSound, wakeSound } from "./sounds";
import { Terminal } from "./Terminal";
import { Tick } from "./Tick";
import { Words } from "./Words";

type Props = {
  step: TerminalStep;
  next: Step | null;
  onNext: (id: string) => void;
  onEnding: () => void; // after the last step of the game
  status: ComponentChildren; // the header's right-hand end
  onSolved: () => void;
  finishesLevel: boolean; // for the sound of success
};

// A step of level 0 or 7. Give this a key of the step's id, so that a new step starts fresh.
export function TerminalScreen(props: Props) {
  const { step, next, onNext, onEnding, status, onSolved, finishesLevel } = props;
  const { puzzle } = step;
  const [state, setState] = useState(startTerminal);
  const [hintShown, setHintShown] = useState(false);
  const done = isDone(state, puzzle);
  const task = puzzle.tasks[state.done];
  const file = puzzle.files.find(({ path }) => path === task?.edit);
  const { dir, shows } = placeOf(state, puzzle);

  const solved = useRef(onSolved);
  solved.current = onSolved;
  const success = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!done) return;
    playSound(finishesLevel ? "level" : "success");
    solved.current();
    success.current?.scrollIntoView({ block: "nearest" });
  }, [done]);

  return (
    <div class="screen">
      <header class="header">
        <div class="subject">
          <h1 tabIndex={-1}>{step.subject}</h1>
          <a href={step.docsUrl} target="_blank" rel="noreferrer">
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{status}</div>
      </header>
      <main class="body">
        <section class="terminal-side" aria-label="Practice terminal">
          <Terminal
            state={state}
            dir={dir}
            describedBy="terminal-task"
            onEnter={(typed) => {
              wakeSound();
              setState((now) => enter(now, typed, puzzle));
            }}
          />
          <p class={done ? "done" : undefined}>
            {done && (
              <>
                <Tick />
                Done:{" "}
              </>
            )}
            {step.goalText}
          </p>
        </section>
        <section class="code" aria-label="Task">
          <div class="code-content">
            <div class="card briefing">
              <p>{step.briefing}</p>
              <p class="python-note">
                <strong>Coming from Python</strong> {step.pythonNote}
              </p>
            </div>
            {/* The region is always there, so that each new task is read out. */}
            <div role="status" class="messages" ref={success}>
              {task ? (
                <div class="card task" id="terminal-task">
                  <h2>
                    Task {state.done + 1} of {puzzle.tasks.length}
                  </h2>
                  <p>
                    <Words text={task.ask} />
                  </p>
                </div>
              ) : (
                <div class="card message-success" id="terminal-task">
                  <h2>
                    <Tick />
                    Step complete
                  </h2>
                  <p>{step.successText}</p>
                  {next ? (
                    <button type="button" class="button" onClick={() => onNext(next.id)}>
                      Next step
                    </button>
                  ) : (
                    <button type="button" class="button" onClick={onEnding}>
                      Hear the replies
                    </button>
                  )}
                </div>
              )}
            </div>
            {hintShown && <HintCard text={step.hint} fresh />}
            {file ? (
              <FileForm
                key={file.path}
                file={file}
                onSave={(values) => {
                  const saved = saveFile(state, values, puzzle);
                  setState(saved.state);
                  if (!saved.problem) document.getElementById("terminal-input")?.focus();
                  return saved.problem;
                }}
              />
            ) : (
              shows &&
              !done && (
                <section class="card file" aria-label={shows.path}>
                  <h2>{shows.path}</h2>
                  <pre>{shows.text}</pre>
                </section>
              )
            )}
            {done && puzzle.checklist && (
              <Checklists heading="Now on your own computer" checklist={puzzle.checklist} />
            )}
          </div>
          {!hintShown && !done && (
            <div class="controls">
              <button type="button" class="button" onClick={() => setHintShown(true)}>
                Hint (free)
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
