# M1: One Playable Step, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** done. Merged on 22 December 2026 in pull request #4. Kept as a record.

**Goal:** Step 1.1, "Walk to the first beacon", can be played from end to end in the browser.

**Architecture:** `src/lang` turns source into errors or a trace of commands. `src/world` turns the trace into robot frames and judges the goal. `src/render` draws a frame as SVG, and `src/ui` holds the editor, messages and playback timer. The first three contain no timers.

**Tech Stack:** TypeScript strict, Preact, CodeMirror 6, SVG, Vitest, Playwright, rustc 1.100.1.

**Spec:** `docs/PRD.md`, `docs/IMPLEMENTATION_PLAN.md` (sections 2 to 4 and M1), `docs/design/style-c.html`.

## Global Constraints

- Never invent a Rust error. If the interpreter cannot judge some code, return `unsupported`.
- Every solution, mistake and corpus program must agree with real `rustc` on error code and line. Never edit an expected result just to make a check pass.
- `src/lang` must not import from `src/ui`, `src/render` or `src/world`. `src/world` must not import from `src/ui` or `src/render`.
- The built game is one HTML file that makes no network requests. Fonts are bundled.
- Game text: short sentences, plain words, British spelling, the player's own names, never blame the player.
- A *tick* is one executed instruction. A *step* is one puzzle. Do not mix them in code or text.
- A run stops after 1,000 ticks.
- The documentation link is always visible beside the step's subject.
- Colour is never the only signal. Everything works by keyboard.
- Out of scope: hints, cells, scoring, saving, blocks, gaps, `let`, `fn`. Do not show placeholders for them.
- Do not edit `docs/PRD.md`, `CLAUDE.md` or `docs/design`.
- New runtime dependencies: only CodeMirror 6 packages and `@fontsource/nunito`, `@fontsource/fira-code`.
- Commit trailer: the attribution line your session gives you.

## Review Focus

- `walk(4000000000);` stops at the first obstacle at once. It must not hang or build billions of frames. (Task 2)
- A last call with no semicolon is valid Rust and must run. (Task 1)
- Real Rust names that are not robot commands, such as `drop(3);` or `main();`, give `unsupported`, never E0425. (Task 1)
- Editing the code during playback stops it, puts the robot back at the start and clears the old message. (Task 4)
- Comments, blank lines and two calls on one line keep correct line numbers and playback. (Tasks 1 and 3)

---

### Task 1: Language core, checked against rustc

**Files:**
- Create: `src/lang/types.ts`, `src/lang/commands.ts`, `src/lang/lexer.ts`, `src/lang/parser.ts`, `src/lang/check.ts`, `src/lang/run.ts`, `src/lang/index.ts` (public exports)
- Create: `lang-corpus/calls.json`; tests `src/lang/run.test.ts`, `src/lang/corpus.test.ts`
- Modify: `tools/verify-rust/verify.mjs`, `lang-corpus/README.md`, `.github/workflows/check.yml` (the verify-rust job now needs `npm ci`)

**Interfaces, produces:**

```ts
export type Span = { start: number; end: number; line: number }; // UTF-16 offsets, end exclusive; line is 1-based, of start
export type Diagnostic = { code: string | null; message: string; plain: string; span: Span; related: { span: Span; label: string }[] };
export type TraceEvent = { tick: number; command: string; args: number[]; span: Span }; // tick from 1; span is the whole call
export type RunResult =
  | { kind: "error"; diagnostics: Diagnostic[] }
  | { kind: "unsupported"; span: Span; what: string }
  | { kind: "trace"; events: TraceEvent[]; stopped: "finished" | "tickLimit" | "panic" };
export type CommandSignature = { name: string; params: { name: string; type: "u32" }[] };
export const TICK_LIMIT = 1000;
export function rustSignature(command: CommandSignature): string; // "fn walk(tiles: u32)"
export function wrapForRustc(source: string, commands: CommandSignature[]): { program: string; lineOffset: number };
export function run(source: string, commands: CommandSignature[]): RunResult;
```

`wrapForRustc` puts stand-ins with empty bodies (allowing dead code and unused variables) before `fn main() {`, then the source on its own lines, then `}`. A rustc line minus `lineOffset` is a player line.

**Accepted language:** statements inside an implied `main`. A statement is `name(args)` followed by `;`, or by the end of the source for the last one. Arguments are decimal integer literals, with `_` separators and an optional `u32` suffix, separated by commas, with an optional trailing comma. Also empty statements (`;`), `//` comments and nested `/* */` comments.

**Errors, in the order rustc gives them** (syntax, then names, then argument counts, then lints; a later stage that rustc does not reach is not reported):

| Case | Code | Message | Plain words |
| --- | --- | --- | --- |
| No `;` before another statement | null | `expected \`;\`, found \`turn_left\`` (`found keyword \`let\`` for keywords) | Line 1 needs a semicolon at the end, so Rust knows where one instruction stops and the next one starts. |
| Unknown lower-case name | E0425 | `cannot find function \`turnleft\` in this scope` | There is no function called turnleft. Did you mean turn_left? |
| Unknown, nothing similar | E0425 | as above | There is no function called jump. In this step you can use walk, turn_left and turn_right. |
| Too few values | E0061 | `this function takes 1 argument but 0 arguments were supplied` | walk needs 1 value in its brackets: tiles. You gave it none. |
| Too many values | E0061 | `this function takes 0 arguments but 1 argument was supplied` | turn_left takes nothing in its brackets. You gave it 1 value. |
| Literal over 4294967295 | `overflowing_literals` | `literal out of range for \`u32\`` | 5000000000 is too big for walk. The largest number it can take is 4294967295. |

"Similar" means edit distance of 2 or less, or equal when case is ignored. An unclosed bracket (`walk(3;`) and a missing one (`walk 3;`) should be syntax errors with code null if the corpus shows the line can always be predicted. Otherwise they are `unsupported`.

**Always `unsupported`:** everything else. In particular: keywords, any brace, macros, other argument kinds (negative, float, string, bool, nested call, hex, other suffixes), a name with no call, doc comments, non-ASCII outside comments, literals above u128, and names real Rust already has: `main`, `drop`, `size_of`, `size_of_val`, `align_of`, `align_of_val` and the primitive types. An unknown name that starts with a capital is E0425 only when it equals a command ignoring case. Otherwise it is `unsupported`. `what` is a short noun phrase such as "a negative number".

- [x] **Step 1:** Write `lang-corpus/calls.json`: an array of `{ "name": string, "source": string, "expect": { "code": string | null, "line": number }[] }` using commands `walk(tiles: u32)`, `turn_left()` and `turn_right()`. `expect` is the full ordered list of errors, empty if accepted. Include at least 10 accepted programs and at least 10 each for E0425, E0061 and missing semicolons, 3 for `overflowing_literals`, and mixed-error programs that prove the stage order. Cover comments, blank lines, two calls on one line, a trailing comma, a last call with no semicolon and an empty program.
- [x] **Step 2:** Extend `verify.mjs` to compile each program through `wrapForRustc` and compare the ordered list of code and line with `expect`, and also with what `run` returns. Load the TypeScript through Vite (`runnerImport`, or `ssrLoadModule`). An error whose rustc output has no span is ignored. Keep both existing self-checks. Report every disagreement with the program's name and both lists, and exit 1. End with a count of programs compared. Run it before writing the interpreter, so `expect` is settled by rustc first.
- [x] **Step 3:** Write `corpus.test.ts` (every program agrees with `expect`) and `run.test.ts`. Assert the exact messages and plain words above, exact spans for each error, and these:

```ts
run("walk(2);\nturn_left();\nwalk(6)", commands); // finished; ticks 1,2,3; args [2],[],[6]; lines 1,2,3
run("walk(1);\n".repeat(1001), commands);        // stopped "tickLimit", 1000 events
run("walk(1);\n".repeat(1000), commands);        // stopped "finished", 1000 events
run("", commands);                               // finished, no events
for (const s of ["drop(3);", "main();", "walk(-1);", "walk(1.5);", 'walk("a");', "let x = 1;", "walk(3); } fn f() {", "println!(\"hi\");", "Some(3);", "walk(0x3);", "walk;"])
  expect(run(s, commands).kind).toBe("unsupported");
```

- [x] **Step 4:** See them fail, implement, then see `npm run check` and `npm run verify:rust` pass.
- [x] **Step 5:** Commit in small pieces.

### Task 2: World, goal and step 1.1

**Files:**
- Create: `src/world/types.ts`, `src/world/simulate.ts`, `src/world/goal.ts`, `src/world/index.ts`, `src/steps/types.ts`, `src/steps/step-1-1.ts`, `src/steps/index.ts`; tests `src/world/world.test.ts`, `src/steps/steps.test.ts`
- Modify: `tools/verify-rust/verify.mjs`, `src/boundaries.test.ts` and `eslint.config.js` (enforce the `src/lang` and `src/world` rules in Global Constraints)

**Interfaces, consumes:** `run`, `TraceEvent`, `CommandSignature`, `wrapForRustc` from `src/lang`.

**Interfaces, produces:**

```ts
export type Facing = "north" | "east" | "south" | "west"; // y grows south, x grows east
export type Position = { x: number; y: number };
export type Robot = Position & { facing: Facing };
export type Tile = "grass" | "path" | "rock" | "crystal" | "ship";
export type MapSpec = { tiles: Tile[][]; robot: Robot; beacon: Position }; // tiles[y][x]
export type Blocker = "rock" | "crystal" | "ship" | "edge";
export type Frame = { robot: Robot; line: number; tick: number; blockedBy: Blocker | null };
export function simulate(map: MapSpec, events: TraceEvent[]): Frame[];
export type Goal = { kind: "reachBeacon" };
export type Outcome = { reached: true } | { reached: false; message: string };
export function judge(map: MapSpec, goal: Goal, frames: Frame[], stopped: "finished" | "tickLimit" | "panic"): Outcome;
export function mapFromText(rows: string[], robot: Robot, beacon: Position): MapSpec; // g p r c s; throws on uneven rows or unknown letters
// src/steps
export type Step; export type Puzzle; // as section 3 of the implementation plan
export const steps: Step[];
export function nextStep(id: string): Step | null; // the one after id in steps
```

**Rules:** walking makes one frame per tile entered. Grass and path can be walked on. A rock, crystal, ship or the map edge stops that walk, adds one frame with `blockedBy` set and the robot where it stopped, and the program carries on. A turn is one frame. `walk(0)` is one frame with no movement. So every event has at least one frame. The goal is judged on where the robot ends. `simulate` throws on an unknown command, because that is a bug in our code.

**Messages when the goal is missed:** the first that applies, then the distance sentence.
1. Tick limit: `Ferro stopped after 1,000 instructions.`
2. No frames: `Ferro did not move.`
3. Ever blocked (use the last time): `Ferro met a rock on line 2 and could not go further.` The others are `a crystal`, `the ship` and `the edge of the map`.
4. Otherwise: `Ferro followed every line.`

Distance: `The beacon is 3 tiles away.` (`1 tile`), counting tiles east-west plus north-south.

**Step 1.1:** id `1.1`, subject `Calling functions`, docsUrl `https://doc.rust-lang.org/book/ch03-03-how-functions-work.html`, mode `typed` with a comment that M4 changes it to `blocks`, remix `null` with a comment that M5 adds it. The map, 8 wide and 7 high, matches the design reference without the drone:

```text
ssgcgggg
ssgggrgc
gpgrgggg
gpgggggg
gppppppp
gggggggg
grggcgrg
```

Robot (1, 2) facing south, beacon (7, 4). Starter is empty. Solution:

```rust
walk(2);
turn_left();
walk(6);
```

- briefing: `Ferro wakes beside a crashed ship. The crew are gone, but a beacon is blinking nearby. Follow the path to it. To give Ferro an instruction, call a function: write its name, then brackets, then a semicolon. You can use walk(tiles), turn_left() and turn_right().`
- pythonNote: `Calling a function looks the same as in Python. The difference is the semicolon, which ends each instruction. Python uses the end of the line instead.`
- hint: `Ferro starts facing down the path. Count the tiles to the corner and walk that far. Then turn left, because the beacon is on Ferro's left. Your first line is walk(2);`
- mistakes: `walk(2)` with no semicolon (null, line 1); `turnleft();` (E0425, line 2); `walk();` (E0061, line 1). Each is the solution with that one change.

- [x] **Step 1:** Write failing tests: each blocker, both turns through all four facings, `walk(0)`, a blocked walk followed by a turn, `walk(4000000000)` giving fewer than 10 frames, every message above with exact text, reaching and then leaving the beacon being a miss, and `mapFromText` throwing. For every step: the solution reaches the goal, each mistake's first error has the right code and line, there are at least 3 mistakes, and `docsUrl` starts with `https://doc.rust-lang.org/`.
- [x] **Step 2:** Implement until they pass.
- [x] **Step 3:** Extend `verify.mjs`: every solution compiles with no errors or warnings, and every mistake's first error matches on code and line. Print separate counts for steps and corpus. Prove it by breaking an expected line temporarily and seeing exit 1.
- [x] **Step 4:** Run `npm run check` and `npm run verify:rust`. Commit.

### Task 3: Map drawing and playback logic

**Files:**
- Create: `src/render/iso.ts`, `src/render/MapView.tsx`, `src/render/sprites.tsx`, `src/render/playback.ts`; tests `src/render/iso.test.ts`, `src/render/playback.test.ts`, `src/render/MapView.test.tsx` (render to a string with `preact-render-to-string` as a dev dependency)

**Interfaces, consumes:** `MapSpec`, `Robot`, `Frame` from `src/world`.

**Interfaces, produces:**

```ts
export function tileTop(p: Position): { x: number; y: number }; // top corner of tile
export function drawOrder(items: Position[]): number[];        // indexes, back to front
export function MapView(props: { map: MapSpec; robot: Robot }): JSX.Element;
export function describeMap(map: MapSpec, robot: Robot): string;
export function lineGroups(frames: Frame[]): { line: number; start: number; end: number }[]; // end exclusive
```

**Drawing:** copy shapes and colours from `docs/design/style-c.html`. viewBox `0 0 640 560`. The top corner of tile (x, y) is `(300 + 40(x - y), 130 + 20(x + y))`, a tile is 80 by 40 with 20-pixel sides, and path tiles sit 6 lower. Grass alternates `#61b480` and `#6cc08b`. Keep the sky, planet, stars, island underside, rocks, crystals, 2 by 2 ship and yellow beacon with its flag. No drone or crate. Draw tiles first, then objects and the robot together from back to front.

The robot's visor is on the right-hand face for east and the left-hand face for south. It is not visible for north and west. A small dark arrow on top of the robot's head also shows the facing for all four. The robot group has `data-testid="robot"`, `data-x`, `data-y` and `data-facing`.

`describeMap`: `Map: Ferro is at column 2, row 3, facing south. The beacon is at column 8, row 5.` (counting from 1). It is the `aria-label` on an `svg` with `role="img"`.

`lineGroups` joins neighbouring frames that share a line, so two calls on one line play together.

- [x] **Step 1:** Write failing tests: `tileTop` for (0,0) = (300,130), (7,4) = (420,350) and (1,2) = (260,190); draw order; exact `describeMap` text; group boundaries, including two calls on one line and an empty list; four facings with distinct markup; robot data attributes.
- [x] **Step 2:** Implement until they pass. Compare a rendered picture with `docs/design/style-c.png` by eye and say what differs.
- [x] **Step 3:** Run `npm run check`. Commit.

### Task 4: Playable screen

**Files:**
- Create: `src/ui/Editor.tsx`, `src/ui/StepScreen.tsx`, `src/ui/Messages.tsx`, `src/ui/usePlayback.ts`, `src/ui/fonts.css`, `tests/e2e/step-1-1.spec.ts`
- Modify: `src/ui/App.tsx`, `src/ui/style.css`, `src/main.tsx`, `tests/e2e/open-from-disk.spec.ts`, `README.md` (status line), `docs/IMPLEMENTATION_PLAN.md` (tick M1 boxes that are truly met)

**Interfaces, consumes:** everything above.

**Layout** (1280 × 720, all of it visible with no page scrolling): header as now. Left: the map, then the line `Walk along the path to the beacon.` (add `goalText: string` to `Step`). Right: a card with the briefing and a "Coming from Python" note, the editor card with line numbers, the messages, and the buttons **Run** and **Next line** fixed at the bottom. If the right side is too tall, its content scrolls and the buttons stay in view. Styles come from the design reference: Run is `#f7bd35`, the error line is `#ffe1dd` with a wavy `#c43f38` underline.

**Behaviour:**
- Run always starts from the beginning and plays one frame every 300 ms, with the current line highlighted. The highlight for the current line looks different from the error line, and is not colour alone (add a marker in the gutter).
- Next line plays the frames of the next line group, then waits. The first press starts the program. After the last group, the outcome appears, and the next press starts again from the beginning.
- Errors show at once and nothing moves. Each shows `error[E0425]: message` or `error: message` in Fira Code, then the plain words. All are listed and underlined.
- Unsupported shows `Ferro doesn’t know this yet`, then `This step does not cover ${what}. It may still be valid Rust.`, with that part underlined in a different style from an error.
- A missed goal shows `Not there yet` and the outcome message, once playback ends.
- Success shows `You reached the beacon`, then `One way to write it` with the sample solution. A **Next step** button appears when `nextStep` returns a step, and opens it. When it returns null, show `That is the last step built so far.`
- Any edit stops playback, puts the robot at its start and clears messages and highlights.
- Buttons stay enabled during playback. Pressing either one never runs two timers at once. Leaving the step clears the timer.
- Messages are in one `role="status"` region. The editor is labelled `Your Rust code`. Tab leaves the editor. Ctrl+Enter or Cmd+Enter runs the code.
- The robot slides between tiles with a CSS transition, removed under `prefers-reduced-motion`.

**Fonts:** `fonts.css` declares `@font-face` for the latin woff2 files of Nunito 400 and 700 and Fira Code 400 and 700 only, from the fontsource packages, so the build inlines them.

- [x] **Step 1:** Write the browser tests, against the built file: solving 1.1 with Run, then seeing the solution; each of the three mistakes showing its code, plain words and an underline on the right line; stepping through with Next line, checking `data-x`, `data-y`, `data-facing` and the highlighted line after each press; a missed goal's exact message; `let x = 1;` shown as unsupported; editing during playback resets the robot; pressing Run twice quickly still ends at the beacon; solving it by keyboard alone; both buttons and the documentation link in view at 1280 × 720 with an error and with the solution shown; `document.fonts.check` true for both fonts after load; no network requests during a whole game, not only on load.
- [x] **Step 2:** See them fail, implement, see them pass with `npm run test:e2e`.
- [x] **Step 3:** Take screenshots at 1280 × 720 of the start, an error and success, look at them beside the design, and fix what looks wrong. Save them outside the repository and give their paths in the report.
- [x] **Step 4:** Run `npm run check`, `npm run test:e2e` and `npm run verify:rust`. Tick the boxes and commit.
