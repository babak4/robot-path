import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  fromSource,
  toSource,
  type BlockNode,
  type BlockPart,
  type BlockTemplate,
} from "../blocks";
import type { EditorMarks } from "./Editor";
import { add, blockOfLine, change, flatten, move, moveAfter, remove } from "./blockOps";

type Props = {
  templates: BlockTemplate[];
  starter: string;
  marks: EditorMarks;
  onChange: (source: string) => void;
  onRun: () => void;
};

// What a block says, for the palette, the live region and labels: its Rust, with an
// empty slot shown as a box.
function words(template: BlockTemplate, node?: BlockNode): string {
  return template.parts
    .map((part) => {
      if (part.kind === "text") return part.text;
      if (part.kind === "slot") return node?.slots[part.id] || "▢";
      if (part.kind === "toggle") return (node?.toggles[part.id] ?? true) ? part.text : "";
      return " … ";
    })
    .join("");
}

type Drag = { kind: "new"; template: string } | { kind: "move"; key: number };

export function BlockEditor({ templates, starter, marks, onChange, onRun }: Props) {
  const [nodes, setShown] = useState<BlockNode[]>(() => fromSource(starter, templates) ?? []);
  // The newest program, kept here as well, so that a key pressed before the next render
  // (Enter straight after typing) runs what was typed.
  const latest = useRef(nodes);
  const setNodes = (next: BlockNode[] | ((now: BlockNode[]) => BlockNode[])) => {
    const made = typeof next === "function" ? next(latest.current) : next;
    latest.current = made;
    setShown(made);
    onChange(toSource(made, templates));
  };
  const [chosen, setChosen] = useState<number | null>(() => flatten(nodes).at(-1)?.key ?? null);
  const [said, setSaid] = useState("");
  // The same words twice in a row are still read out, because they change each time.
  const told = useRef(false);
  const announce = (text: string) => {
    told.current = !told.current;
    setSaid(told.current ? text : `${text}\u00a0`);
  };
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const program = useRef<HTMLOListElement>(null);
  const palette = useRef<HTMLDivElement>(null);
  const drag = useRef<{ what: Drag; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  const find = (id: string) => templates.find((t) => t.id === id);
  const order = flatten(nodes);
  const numberOf = (key: number) => order.findIndex((node) => node.key === key) + 1;
  const lineKeys = blockOfLine(nodes, templates);
  const keysOn = (lines: number[]) => new Set(lines.map((line) => lineKeys[line]));
  const errorKeys = keysOn(marks.errors.map((span) => span.line));
  const unsupportedKeys = keysOn(marks.unsupported ? [marks.unsupported.line] : []);
  const runningKey = marks.line === null ? null : lineKeys[marks.line];

  // The first block with an error, or the one being played, is kept in view.
  const wrongKey = [...errorKeys, ...unsupportedKeys][0] ?? runningKey ?? null;
  useLayoutEffect(() => {
    if (wrongKey === null || wrongKey === undefined) return;
    program.current
      ?.querySelector(`[data-key="${wrongKey}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [wrongKey]);

  // Focus never gets lost: it follows the block that a key press chose.
  useLayoutEffect(() => {
    if (focusKey === null) return;
    program.current?.querySelector<HTMLElement>(`[data-handle="${focusKey}"]`)?.focus();
    setFocusKey(null);
  }, [focusKey]);

  const addBlock = (template: BlockTemplate, after: number | null, before = false) => {
    const made = add(nodes, template, after, before);
    setNodes(made.nodes);
    setChosen(made.key);
    const number = flatten(made.nodes).findIndex((node) => node.key === made.key) + 1;
    announce(`${template.id} added as block ${number}.`);
  };

  const removeBlock = (key: number) => {
    const index = order.findIndex((node) => node.key === key);
    const after = remove(nodes, key);
    const left = flatten(after);
    const next = left[Math.min(index, left.length - 1)]?.key ?? null;
    setNodes(after);
    setChosen(next);
    // Focus never gets lost: to the next block, or to the palette when none is left.
    if (next === null) palette.current?.querySelector("button")?.focus();
    else setFocusKey(next);
    const node = order[index];
    announce(`Block ${index + 1}, ${node?.template ?? ""}, removed.`);
  };

  const moveBlock = (key: number, direction: -1 | 1) => {
    const after = move(nodes, key, direction, templates);
    if (after === nodes) return;
    setNodes(after);
    setChosen(key);
    setFocusKey(key);
    const number = flatten(after).findIndex((node) => node.key === key) + 1;
    const node = order.find((n) => n.key === key);
    announce(`${node?.template ?? "Block"} moved to block ${number}.`);
  };

  // A click anywhere on a block chooses it: the innermost block, not the ones around it.
  // A slot or toggle still does its own job, and the focus moves to the handle only when
  // the click was not on something that takes the focus itself.
  const chooseByClick = (event: MouseEvent, key: number) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("[data-key]") !== event.currentTarget) return;
    if (dragged.current) return;
    if (target.closest(".block-buttons")) return; // they choose for themselves
    setChosen(key);
    if (!target.closest("input, button, [data-handle]")) setFocusKey(key);
  };

  const onBlockKey = (event: KeyboardEvent, key: number) => {
    if (event.target !== event.currentTarget) return; // typing in a slot
    const index = order.findIndex((node) => node.key === key);
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const direction = event.key === "ArrowUp" ? -1 : 1;
      if (event.altKey) return moveBlock(key, direction);
      const next = order[index + direction];
      if (next) {
        setChosen(next.key);
        setFocusKey(next.key);
      }
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeBlock(key);
    }
  };

  // Where a drop goes. On the top half of a block's first line, in front of that block;
  // anywhere else on it, after it. Above the first block, first; below the last, last.
  const dropSpot = (under: Element, y: number): { beside: number | null; before: boolean } => {
    const target = under.closest<HTMLElement>("[data-key]");
    if (target) {
      const row = target.querySelector(".block-row")?.getBoundingClientRect();
      const before = row !== undefined && y < row.top + row.height / 2;
      return { beside: Number(target.dataset["key"]), before };
    }
    const first = nodes[0];
    const top = program.current?.querySelector(".block")?.getBoundingClientRect();
    if (first && top && y < top.top) return { beside: first.key, before: true };
    return { beside: flatten(nodes).at(-1)?.key ?? null, before: false };
  };

  // Dragging uses pointer events, so it works the same with a mouse, a pen or a finger.
  const startDrag = (event: PointerEvent, what: Drag) => {
    drag.current = { what, x: event.clientX, y: event.clientY, moved: false };
  };
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const now = drag.current;
      if (now && Math.hypot(event.clientX - now.x, event.clientY - now.y) > 6) now.moved = true;
    };
    // The browser's own drag of selected text would swallow the pointer's release.
    const onCancel = () => (drag.current = null);
    const onUp = (event: PointerEvent) => {
      const now = drag.current;
      drag.current = null;
      if (!now?.moved) return;
      // The click that follows the end of a drag is not a choice of the block under it.
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      const under = document.elementFromPoint(event.clientX, event.clientY);
      if (!under || !program.current?.contains(under)) return;
      const { beside, before } = dropSpot(under, event.clientY);
      if (now.what.kind === "new") {
        const template = find(now.what.template);
        if (template) addBlock(template, beside, before);
      } else if (beside !== now.what.key) {
        const key = now.what.key;
        const moving = order.find((node) => node.key === key);
        if (!moving) return;
        const moved = moveAfter(nodes, key, beside, before);
        setNodes(moved);
        setChosen(key);
        const number = flatten(moved).findIndex((node) => node.key === key) + 1;
        announce(`${moving.template} moved to block ${number}.`);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  });

  const part = (node: BlockNode, piece: BlockPart, number: number, index: number) => {
    if (piece.kind === "text") return <span key={index}>{piece.text}</span>;
    if (piece.kind === "slot") {
      const value = node.slots[piece.id] ?? "";
      return (
        <input
          key={index}
          class="block-slot"
          data-slot={piece.id}
          aria-label={`${piece.label}, block ${number}`}
          value={value}
          spellcheck={false}
          autocomplete="off"
          style={{ width: `${Math.max(piece.width, value.length) + 1}ch` }}
          onInput={(event) => {
            const text = event.currentTarget.value;
            setNodes((now) => change(now, node.key, (n) => (n.slots[piece.id] = text)));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onRun();
            }
          }}
        />
      );
    }
    if (piece.kind === "toggle") {
      const on = node.toggles[piece.id] ?? true;
      return (
        <button
          key={index}
          type="button"
          class={on ? "block-toggle" : "block-toggle off"}
          aria-pressed={on}
          aria-label={`${piece.label}, block ${number}`}
          title={on ? `Switch off the ${piece.label}` : `Switch on the ${piece.label}`}
          onClick={() => {
            setNodes((now) => change(now, node.key, (n) => (n.toggles[piece.id] = !on)));
            announce(`${piece.label} ${on ? "off" : "on"} in block ${number}.`);
          }}
        >
          {piece.text.trim() || piece.text}
        </button>
      );
    }
    return null;
  };

  const list = (items: BlockNode[]) =>
    items.map((node) => {
      const template = find(node.template);
      if (!template) return null;
      const number = numberOf(node.key);
      const error = errorKeys.has(node.key);
      const unknown = unsupportedKeys.has(node.key);
      // A block is a run of lines, with a body between each two.
      const rows: { parts: [BlockPart, number][]; body: string | null }[] = [
        { parts: [], body: null },
      ];
      template.parts.forEach((piece, index) => {
        const row = rows[rows.length - 1];
        if (!row) return;
        if (piece.kind === "body") {
          row.body = piece.id;
          rows.push({ parts: [], body: null });
        } else row.parts.push([piece, index]);
      });
      const classes = [
        "block",
        chosen === node.key && "chosen",
        error && "block-error",
        unknown && "block-unsupported",
        runningKey === node.key && "block-running",
      ];
      return (
        <li
          key={node.key}
          class={classes.filter(Boolean).join(" ")}
          data-key={node.key}
          data-block-number={number}
          onClick={(event) => chooseByClick(event, node.key)}
        >
          {rows.map((row, r) => (
            <div key={r}>
              <div class="block-row">
                {r === 0 ? (
                  <span
                    class="block-handle"
                    data-handle={node.key}
                    tabIndex={chosen === node.key || (chosen === null && number === 1) ? 0 : -1}
                    role="button"
                    aria-label={`Block ${number}: ${words(template, node)}${error ? ", has an error" : ""}${unknown ? ", Ferro does not know this yet" : ""}`}
                    title="Drag to move. Up and Down choose, Alt with them moves."
                    onFocus={() => setChosen(node.key)}
                    onKeyDown={(event) => onBlockKey(event, node.key)}
                    onPointerDown={(event) => startDrag(event, { kind: "move", key: node.key })}
                  >
                    {runningKey === node.key ? "▸" : "≡"}
                  </span>
                ) : (
                  <span class="block-handle-space" />
                )}
                <code class="block-code">
                  {row.parts.map(([piece, index]) => part(node, piece, number, index))}
                </code>
                {r === 0 && error && <span class="block-flag">⚠ Error here</span>}
                {r === 0 && unknown && <span class="block-flag">? Ferro does not know this</span>}
                {r === 0 && (
                  <span class="block-buttons">
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Move block ${number} up`}
                      onClick={() => moveBlock(node.key, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Move block ${number} down`}
                      onClick={() => moveBlock(node.key, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Remove block ${number}`}
                      onClick={() => removeBlock(node.key)}
                    >
                      ×
                    </button>
                  </span>
                )}
              </div>
              {row.body !== null && <ol class="block-body">{list(node.bodies[row.body] ?? [])}</ol>}
            </div>
          ))}
        </li>
      );
    });

  return (
    <div class="card blocks" onDragStart={(event) => event.preventDefault()}>
      <div class="palette" ref={palette} role="group" aria-label="Blocks to add">
        {templates.map((template) => (
          <button
            key={template.id}
            type="button"
            class="palette-block"
            aria-label={`Add ${words(template)}`}
            onClick={() => addBlock(template, chosen)}
            onPointerDown={(event) => startDrag(event, { kind: "new", template: template.id })}
          >
            <code>{words(template)}</code>
          </button>
        ))}
      </div>
      <ol class="program" ref={program} aria-label="Your Rust code, as blocks">
        {nodes.length === 0 ? (
          <li class="program-empty">Add a block from above to start.</li>
        ) : (
          list(nodes)
        )}
      </ol>
      <p class="visually-hidden" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
