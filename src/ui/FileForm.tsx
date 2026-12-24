import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { TerminalFile } from "../terminal";

type Props = { file: TerminalFile; onSave: (values: string[]) => string | null };

// A file with gaps to fill in. Each gap is named after the key that its line sets.
export function FileForm({ file, onSave }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The task has moved from the terminal to this file, so the focus does too.
  useLayoutEffect(() => form.current?.querySelector("input")?.focus(), []);

  return (
    <form
      ref={form}
      class="card file"
      aria-label={file.path}
      onSubmit={(event) => {
        event.preventDefault();
        const inputs = [...event.currentTarget.querySelectorAll("input")];
        // The quotes are there already, but a player may type them again.
        setProblem(onSave(inputs.map(({ value }) => value.trim().replace(/^"(.*)"$/, "$1"))));
      }}
    >
      <h2>{file.path}</h2>
      <p role="alert">{problem}</p>
      <div class="file-lines">
        {file.template.split("\n").map((line, index) => {
          const [before = "", after] = line.split("____");
          return (
            <div key={index}>
              {before}
              {after !== undefined && (
                <>
                  <input
                    aria-label={before.split(" ")[0]}
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck={false}
                  />
                  {after}
                </>
              )}
            </div>
          );
        })}
      </div>
      <button type="submit" class="button button-small button-run">
        Save
      </button>
    </form>
  );
}
