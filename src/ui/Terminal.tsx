import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { recall, type TerminalState } from "../terminal";
import { Words } from "./Words";

type Props = {
  state: TerminalState;
  dir: string;
  describedBy: string; // the id of the task being asked for
  onEnter: (typed: string) => void;
};

// The practice terminal's own window: what has been typed and printed, and the prompt.
export function Terminal({ state, dir, describedBy, onEnter }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState("");
  // Where Up and Down are in the history, or null for the line being typed.
  const at = useRef<number | null>(null);
  const draft = useRef(""); // that line, kept while looking back
  const { lines, history } = state;

  // Typing is all there is to do here, so the prompt is ready at once.
  useLayoutEffect(() => {
    input.current?.focus();
    // As a property it takes a boolean, and "off" would turn it on.
    input.current?.setAttribute("autocorrect", "off");
  }, []);
  // The newest line stays in view.
  useLayoutEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [lines]);

  return (
    <div class="terminal">
      <div
        class="terminal-output"
        role="log"
        aria-label="Terminal output"
        tabIndex={0}
        ref={output}
      >
        {history.length === 0 && (
          <p class="terminal-note">
            Type a command and press Enter. Type <code>help</code> to see what this terminal knows.
          </p>
        )}
        {lines.map(({ kind, text }, index) => (
          <p key={index} class={`terminal-${kind}`}>
            {kind === "typed" && <span aria-hidden="true">$ </span>}
            {kind === "note" ? <Words text={text} /> : text}
          </p>
        ))}
      </div>
      <form
        class="terminal-prompt"
        onSubmit={(event) => {
          event.preventDefault();
          onEnter(typed);
          setTyped("");
          at.current = null;
        }}
      >
        <label for="terminal-input">
          <span class="visually-hidden">Command, in the folder </span>
          {dir} <span aria-hidden="true">$</span>
        </label>
        <input
          id="terminal-input"
          ref={input}
          value={typed}
          aria-describedby={describedBy}
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          onInput={(event) => setTyped(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const from = at.current ?? history.length;
            const found = recall(history, from, event.key === "ArrowUp" ? -1 : 1);
            if (from === history.length) draft.current = typed;
            at.current = found.at;
            setTyped(found.at === history.length ? draft.current : found.text);
          }}
        />
      </form>
    </div>
  );
}
