import { useEffect, useRef } from "preact/hooks";
import type { Diagnostic } from "../lang";
import type { Step } from "../steps";
import type { Showing } from "./runState";
import { Tick } from "./Tick";

// rustc puts an error code in brackets, but not the name of a lint.
function rustLine({ code, message }: Diagnostic): string {
  return code && /^E\d+$/.test(code) ? `error[${code}]: ${message}` : `error: ${message}`;
}

type Props = {
  showing: Showing;
  solution: string;
  success: string; // what the player did, for the success card
  summary?: string | null; // the level's result, once it is settled
  onRemix?: (() => void) | null; // offered while a replay would win a cell back
  // After a level's last step, once the level is settled: opens the level screen.
  seeLevel?: { level: number; open: () => void } | null;
  next: Step | null;
  onNext: (id: string) => void;
};

function content(props: Props) {
  const { showing, solution, success, summary, onRemix, seeLevel, next, onNext } = props;
  const { diagnostics, unsupported, outcome } = showing;
  if (diagnostics.length > 0) {
    return (
      // It scrolls when the list is long, so the keyboard must be able to reach it.
      <div class="card message-error" role="group" aria-label="Errors" tabIndex={0}>
        {diagnostics.map((diagnostic) => (
          <div key={`${diagnostic.span.start}-${diagnostic.message}`}>
            <p class="rust-line">{rustLine(diagnostic)}</p>
            <p>
              <strong>In plain words:</strong> {diagnostic.plain}
            </p>
          </div>
        ))}
      </div>
    );
  }
  if (unsupported) {
    return (
      <div class="card message-unsupported">
        <h2>Ferro doesn’t know this yet</h2>
        <p>
          This step does not cover {unsupported.what}.{" "}
          {unsupported.advice ?? "Ferro cannot tell whether it is right."}
        </p>
      </div>
    );
  }
  if (!outcome) return null;
  if (!outcome.reached) {
    return (
      <div class="card message-missed">
        <h2>Not there yet</h2>
        <p>{outcome.message}</p>
      </div>
    );
  }
  return (
    <div class="card message-success">
      <h2>
        <Tick />
        Step complete
      </h2>
      <p>{success}</p>
      {summary && <p class="summary">{summary}</p>}
      {onRemix && (
        <button type="button" class="button" onClick={onRemix}>
          Win a cell back
        </button>
      )}
      {seeLevel ? (
        <button type="button" class="button" onClick={seeLevel.open}>
          See how level {seeLevel.level} went
        </button>
      ) : next ? (
        <button type="button" class="button" onClick={() => onNext(next.id)}>
          Next step
        </button>
      ) : (
        <p>That is the last step built so far.</p>
      )}
      {/* After the button, so that a long program does not push the way on out of view. */}
      <h3>One way to write it</h3>
      <pre>{solution}</pre>
    </div>
  );
}

export function Messages(props: Props) {
  const region = useRef<HTMLDivElement>(null);
  const { diagnostics, unsupported, outcome } = props.showing;
  const news = diagnostics[0]?.message ?? unsupported?.what ?? outcome?.reached;

  // The column may be scrolled, so bring a new message into view.
  useEffect(() => {
    if (news !== undefined) region.current?.scrollIntoView({ block: "nearest" });
  }, [news]);

  return (
    <div class="messages" role="status" ref={region}>
      {content(props)}
    </div>
  );
}
