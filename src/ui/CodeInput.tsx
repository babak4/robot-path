import type { CodeStep, Puzzle } from "../steps";
import { BlockEditor } from "./BlockEditor";
import { Editor, type EditorMarks } from "./Editor";
import { GapEditor } from "./GapEditor";

type Props = {
  step: CodeStep;
  puzzle: Puzzle;
  attempt: object | null; // changes each time the program is tried
  marks: EditorMarks;
  onChange: (source: string) => void; // always source text, however it was entered
  onRun: () => void;
};

// Picks the editor by the step's mode. Nothing after it knows how the code was entered.
export function CodeInput({ step, puzzle, attempt, marks, onChange, onRun }: Props) {
  if (step.mode === "blocks" && puzzle.blocks) {
    return (
      <BlockEditor
        templates={puzzle.blocks}
        starter={puzzle.starter}
        marks={marks}
        onChange={onChange}
        onRun={onRun}
      />
    );
  }
  if (step.mode === "gaps" && puzzle.gaps !== undefined) {
    return (
      <GapEditor
        template={puzzle.gaps}
        starter={puzzle.starter}
        solution={puzzle.solution}
        marks={marks}
        onChange={onChange}
        onRun={onRun}
      />
    );
  }
  return (
    <Editor
      starter={puzzle.starter}
      attempt={attempt}
      marks={marks}
      onChange={onChange}
      onRun={onRun}
    />
  );
}
