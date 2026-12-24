import { useRef, useState } from "preact/hooks";
import { fillGaps, gapCount, valuesFrom } from "../blocks";
import type { EditorMarks } from "./Editor";

type Props = {
  template: string; // "____" is one gap
  starter: string;
  solution: string; // sets how wide each gap is
  marks: EditorMarks;
  onChange: (source: string) => void;
  onRun: () => void;
};

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < Math.max(b.end, b.start + 1) && b.start < Math.max(a.end, a.start + 1);

export function GapEditor({ template, starter, solution, marks, onChange, onRun }: Props) {
  const count = gapCount(template);
  const [values, setShown] = useState<string[]>(
    () => valuesFrom(starter, template) ?? Array<string>(count).fill(""),
  );
  // The newest values, so that Enter straight after typing runs what was typed.
  const latest = useRef(values);
  const setValues = (edit: (now: string[]) => string[]) => {
    const made = edit(latest.current);
    latest.current = made;
    setShown(made);
    onChange(fillGaps(template, made).source);
  };

  // Each gap is as wide as the longest sensible answer: the solution's, and some room.
  const widths = (valuesFrom(solution, template) ?? []).map((value) => value.length + 3);
  const { spans } = fillGaps(template, values);
  const wrong = [...marks.errors, ...(marks.unsupported ? [marks.unsupported] : [])];
  const errorLines = new Set(wrong.map((span) => span.line));

  let gap = 0;
  const lines = template.split("\n").map((line, l) => {
    const pieces = line.split("____");
    const number = l + 1;
    const classes = [
      "gap-line",
      marks.line === number && "gap-running",
      errorLines.has(number) && "gap-error",
    ];
    return (
      <li key={l} class={classes.filter(Boolean).join(" ")}>
        <span class="gap-marker" aria-hidden="true">
          {marks.line === number ? "▸" : errorLines.has(number) ? "⚠" : ""}
        </span>
        <span class="gap-number" aria-hidden="true">
          {number}
        </span>
        <code>
          {pieces.map((piece, p) => {
            if (p === 0) return <span key={p}>{piece}</span>;
            const index = gap++;
            const span = spans[index];
            const bad = span !== undefined && wrong.some((w) => overlaps(w, span));
            return (
              <span key={p}>
                <input
                  class={bad ? "gap-input gap-bad" : "gap-input"}
                  data-gap={index + 1}
                  aria-label={`Gap ${index + 1}, line ${number}`}
                  aria-invalid={bad}
                  spellcheck={false}
                  autocomplete="off"
                  value={values[index] ?? ""}
                  style={{ width: `${Math.max(widths[index] ?? 6, 4)}ch` }}
                  onInput={(event) => {
                    const text = event.currentTarget.value;
                    setValues((now) => now.map((value, i) => (i === index ? text : value)));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      onRun();
                    }
                  }}
                />
                {piece}
              </span>
            );
          })}
        </code>
      </li>
    );
  });

  return (
    <div class="card gaps" role="group" aria-label="Your Rust code, with gaps to fill">
      <ol class="gap-lines">{lines}</ol>
    </div>
  );
}
