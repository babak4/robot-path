import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { MapView } from "../render/MapView";
import { commandTypes, resultsOf, run as judgeSource, wrapForPlayground } from "../lang";
import { levelOf } from "../progress";
import type { CodeStep, Step } from "../steps";
import { startWorld } from "../world";
import { CodeInput } from "./CodeInput";
import { emptyPart } from "./emptyGap";
import { Messages } from "./Messages";
import { HintButton } from "./Hint";
import { HintCard } from "./HintCard";
import { Holdings } from "./Holdings";
import { RealThing } from "./RealThing";
import { playSound, soundFor, wakeSound } from "./sounds";
import { Tick } from "./Tick";
import { usePlayback } from "./usePlayback";

type Props = {
  step: CodeStep;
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
  finishesLevel: boolean; // for the sound of success
  onSeeLevel?: (() => void) | null; // after the level's last step, once it is settled
};

// Ownership is taught from level 4 on, by the items that the commands give.
const showsHoldings = (id: string, { commands }: CodeStep["puzzle"]) =>
  levelOf(id) >= 4 && commandTypes(commands).length > 0;

// Give this a key of the step's id, so that a new step starts fresh.
export function StepScreen(props: Props) {
  const { step, next, onNext, status, hintBought, hintOffered, onHint, onSolved, summary } = props;
  const { remix, onRemix, onSeeLevel, finishesLevel } = props;
  const puzzle = (remix && step.remix) || step.puzzle;
  const { showing, attempt, shown, sliding, run, nextLine, reset } = usePlayback(
    puzzle,
    step.needs,
  );
  const source = useRef(puzzle.starter);
  const [hintAtStart] = useState(hintBought);
  // A gap or slot left empty stops Run and Next line, and the focus goes to it.
  const [empty, setEmpty] = useState<string | null>(null);
  const ready = () => {
    const gaps = [...document.querySelectorAll<HTMLInputElement>("[data-gap]")];
    const values = gaps.length > 0 ? gaps.map((input) => input.value) : undefined;
    const found = emptyPart(puzzle, source.current, values);
    setEmpty(found?.message ?? null);
    if (!found) return true;
    reset();
    document.querySelector<HTMLElement>(found.selector)?.focus();
    return false;
  };
  const runSource = () => {
    wakeSound();
    if (ready()) run(source.current);
  };
  const runNextLine = () => {
    wakeSound();
    if (ready()) nextLine(source.current);
  };
  // One sound for each thing that comes on screen, before a success changes the progress.
  useEffect(() => {
    const sound = soundFor({ attempt, shown }, puzzle.map.robot, finishesLevel);
    if (sound) playSound(sound);
  }, [attempt, shown]);
  // The program for the real compiler, with what the world gives when it runs from the start.
  const realThing = () => {
    if (!ready()) return null;
    const { commands, cloneable, map } = puzzle;
    const result = judgeSource(source.current, commands, {
      host: startWorld(map).host,
      ...(cloneable ? { cloneable } : {}),
    });
    return wrapForPlayground(source.current, commands, resultsOf(result), cloneable);
  };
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
          <h1 tabIndex={-1}>{step.subject}</h1>
          <a href={step.docsUrl} target="_blank" rel="noreferrer">
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{status}</div>
      </header>
      <main class="body">
        <section class="map" aria-label="Map">
          <div class="picture">
            <MapView
              map={puzzle.map}
              robot={showing.robot}
              sliding={sliding}
              reached={reached}
              crates={showing.crates}
              holdings={showing.holdings}
              scanning={showing.scanning}
              launched={showing.launched}
            />
            {showsHoldings(step.id, puzzle) && (
              <Holdings holdings={showing.holdings} map={puzzle.map} />
            )}
          </div>
          <p class={reached ? "done" : undefined}>
            {reached && (
              <>
                <Tick />
                Done:{" "}
              </>
            )}
            {step.goalText}
          </p>
          {showing.said && (
            <p class="said" data-testid="said">
              {showing.said}
            </p>
          )}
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
                  step lost.{puzzle.note && ` ${puzzle.note}`}
                </p>
              </div>
            )}
            {hintBought && !remix && <HintCard text={step.hint} fresh={!hintAtStart} />}
            <CodeInput
              step={step}
              puzzle={puzzle}
              attempt={attempt}
              marks={{
                line: showing.line,
                errors: showing.diagnostics.map((diagnostic) => diagnostic.span),
                unsupported: showing.unsupported?.span ?? null,
              }}
              onChange={(text) => {
                source.current = text;
                setEmpty(null);
                reset();
              }}
              onRun={runSource}
            />
            {empty && (
              <p class="card empty-gap" role="alert">
                {empty}
              </p>
            )}
            <Messages
              showing={showing}
              solution={puzzle.solution}
              success={step.successText}
              summary={summary}
              onRemix={onRemix}
              seeLevel={
                onSeeLevel ? { level: Number(step.id.split(".")[0]), open: onSeeLevel } : null
              }
              next={next}
              onNext={onNext}
            />
          </div>
          <div class="controls">
            <button type="button" class="button button-run" onClick={runSource}>
              Run
            </button>
            <button type="button" class="button" onClick={runNextLine}>
              Next line
            </button>
            <HintButton offered={hintOffered && !remix} onBuy={onHint} />
            <RealThing program={realThing} />
          </div>
        </section>
      </main>
    </div>
  );
}
