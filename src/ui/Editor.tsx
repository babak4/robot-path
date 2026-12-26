import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { rust } from "@codemirror/lang-rust";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState, Prec, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  gutter,
  GutterMarker,
  keymap,
  lineNumbers,
  type DecorationSet,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { Span } from "../lang";
import { underlineRange } from "./underlineRange";

export type EditorMarks = {
  line: number | null; // the line being played
  errors: Span[];
  unsupported: Span | null;
};

const setMarks = StateEffect.define<EditorMarks>();
const noMarks: EditorMarks = { line: null, errors: [], unsupported: null };

const marksField = StateField.define<EditorMarks>({
  create: () => noMarks,
  update: (marks, transaction) => {
    // Marks belong to the text that was run, so they go as soon as it changes.
    const kept = transaction.docChanged ? noMarks : marks;
    return transaction.effects.find((effect) => effect.is(setMarks))?.value ?? kept;
  },
});

const runLine = Decoration.line({ class: "cm-run-line" });
const errorLine = Decoration.line({ class: "cm-error-line" });
const errorText = Decoration.mark({ class: "cm-error-underline" });
const unsupportedText = Decoration.mark({ class: "cm-unsupported-underline" });

function decorations(state: EditorState): DecorationSet {
  const { line, errors, unsupported } = state.field(marksField);
  const source = state.doc.toString();
  const underline = (span: Span, mark: Decoration) => {
    const { from, to } = underlineRange(source, span);
    return mark.range(from, to);
  };
  const lineStart = (number: number) => state.doc.line(number).from;

  const ranges = [
    ...(line === null ? [] : [runLine.range(lineStart(line))]),
    ...[...new Set(errors.map((span) => span.line))].map((number) =>
      errorLine.range(lineStart(number)),
    ),
    ...errors.map((span) => underline(span, errorText)),
    ...(unsupported ? [underline(unsupported, unsupportedText)] : []),
  ];
  return Decoration.set(ranges, true);
}

// A shape beside the current line, so that colour is not the only sign of it.
class RunMarker extends GutterMarker {
  override toDOM() {
    const marker = document.createElement("span");
    marker.className = "cm-run-marker";
    marker.textContent = "▸";
    return marker;
  }
}

const runMarker = new RunMarker();

const runGutter = gutter({
  class: "cm-run-gutter",
  markers: (view) => {
    const builder = new RangeSetBuilder<GutterMarker>();
    const { line } = view.state.field(marksField);
    if (line !== null) {
      const { from } = view.state.doc.line(line);
      builder.add(from, from, runMarker);
    }
    return builder.finish();
  },
  initialSpacer: () => runMarker,
});

// Colours from docs/design/style-c.html.
const colours = HighlightStyle.define([
  { tag: tags.keyword, color: "#6a3fc0" },
  { tag: tags.function(tags.variableName), color: "#0b6e8c" },
  { tag: tags.number, color: "#a14a00" },
  { tag: tags.comment, color: "#5f738f" },
]);

const theme = EditorView.theme({
  "&": { fontSize: "calc(17px * var(--text))" },
  "&.cm-focused": { outline: "3px solid var(--link)", borderRadius: "12px" },
  ".cm-scroller": {
    fontFamily: "var(--code-font)",
    lineHeight: "calc(30px * var(--text))",
    maxHeight: "calc(210px * var(--text))",
  },
  ".cm-content": { padding: "10px 0", minHeight: "120px" },
  ".cm-line": { padding: "0 12px" },
  ".cm-gutters": { background: "none", border: "none", color: "#5f738f" },
  ".cm-run-gutter": { width: "18px", color: "var(--link)", fontWeight: "700" },
  ".cm-run-line": { background: "#d5ebf5" },
  ".cm-error-line": { background: "#ffe1dd" },
  ".cm-error-underline": {
    textDecoration: "underline wavy #c43f38",
    textUnderlineOffset: "5px",
  },
  ".cm-unsupported-underline": {
    textDecoration: "underline dotted var(--muted)",
    textDecorationThickness: "3px",
    textUnderlineOffset: "5px",
  },
});

type Props = {
  starter: string;
  marks: EditorMarks;
  attempt: object | null; // changes each time the program is tried
  onChange: (source: string) => void;
  onRun: () => void;
};

export function Editor({ starter, marks, attempt, onChange, onRun }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  // The editor is made once, so it reaches the newest callbacks through this.
  const callbacks = useRef({ onChange, onRun });
  callbacks.current = { onChange, onRun };

  // Layout effects, so that no keystroke can come between a render and its marks.
  useLayoutEffect(() => {
    if (!host.current) return;
    const run = () => {
      callbacks.current.onRun();
      return true;
    };
    const view = new EditorView({
      parent: host.current,
      doc: starter,
      extensions: [
        // Above the default keymap, which uses Mod-Enter for a new line.
        Prec.highest(
          keymap.of([
            { key: "Ctrl-Enter", run },
            { key: "Meta-Enter", run },
          ]),
        ),
        // Tab is left alone, so it moves on to the buttons.
        keymap.of([...defaultKeymap, ...historyKeymap]),
        history(),
        runGutter,
        lineNumbers(),
        rust(),
        syntaxHighlighting(colours),
        theme,
        marksField,
        EditorView.decorations.compute([marksField], decorations),
        EditorView.contentAttributes.of({ "aria-label": "Your Rust code" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) callbacks.current.onChange(update.state.doc.toString());
        }),
      ],
    });
    editor.current = view;
    return () => view.destroy();
  }, [starter]);

  const { line, errors, unsupported } = marks;
  // A new list of errors is made on every render, so compare what is in it.
  const found = JSON.stringify([errors, unsupported]);
  useLayoutEffect(() => {
    const view = editor.current;
    if (!view) return;
    const effects: StateEffect<unknown>[] = [setMarks.of({ line, errors, unsupported })];
    // A long program scrolls inside the editor, so follow the line being played, or
    // else go to the first thing that is wrong. Nothing moves if it is already in view.
    const wrong = errors[0] ?? unsupported;
    let target: number | null = null;
    if (line !== null) target = view.state.doc.line(line).from;
    else if (wrong) target = underlineRange(view.state.doc.toString(), wrong).from;
    if (target !== null) effects.push(EditorView.scrollIntoView(target));
    view.dispatch({ effects });
  }, [line, found, attempt]);

  return <div class="card editor" ref={host} />;
}
