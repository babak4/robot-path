# Robot Path: implementation plan

This plan turns [PRD.md](PRD.md) into a working game in eight milestones. The PRD says what to build. This file says how and in what order. If they disagree, the PRD wins.

The hardest part is the ownership checker, so it is proved early, on step 4.3, before most content is written. The player still receives all 41 steps together. The milestones are internal checkpoints.

**Words used here:** a *level* is a group (0 to 7), a *step* is one puzzle, and a *tick* is one executed instruction inside the interpreter.

## Where things stand

As of 25 December 2026, every milestone is done:

| Milestone | State | Details |
| --- | --- | --- |
| M0. Project setup | Done | |
| M1. One playable step | Done | [Plan](superpowers/plans/2026-12-22-m1-playable-step.md) |
| M2. Ownership checker | Done | [Plan](superpowers/plans/2026-12-23-m2-ownership-checker.md) |
| M3. Scoring, hints and saving | Done | Its last two boxes were finished in M5 |
| M4. Input for levels 1 and 2 | Done | [Decisions](decisions/M4.md) |
| M5. Levels 1 to 3 | Done | [Decisions](decisions/M5.md) |
| M6. Levels 4 to 6 | Done | [Decisions](decisions/M6.md) |
| M7. Levels 0 and 7 | Done | [Decisions](decisions/M7.md) |
| M8. Finish and release | Done | [Decisions](decisions/M8.md) |

All 41 steps are in the game, and the 36 scored ones have remixes. What only the owner can check is in [OWNER_CHECKS.md](OWNER_CHECKS.md).

**M4 to M8 were built with nobody to ask.** [The plan for them](superpowers/plans/2026-12-24-m4-to-m8.md), with its [step sheets](superpowers/plans/2026-12-24-m4-to-m8-step-sheets.md), answers every open question, and says what to do when something is unclear. Where it differs from this file on how to work, it wins. Choices made along the way are in [decisions](decisions/README.md).

## 1. Technical decisions

| Area | Choice | Why |
| --- | --- | --- |
| Language | TypeScript, strict mode | Types help most in the interpreter |
| Build | Vite with `vite-plugin-singlefile` | The PRD asks for one web page with nothing to install |
| Interface | Preact | Small, and enough for this screen count |
| Code editor | CodeMirror 6 with `@codemirror/lang-rust` | Keyboard friendly, and supports underlined errors |
| Map | SVG, drawn from step data | Matches style C, scales cleanly, and is easy to test |
| Unit tests | Vitest | Shares the Vite setup |
| Browser tests | Playwright | Plays every step the way a person would |
| Truth check | The real `rustc`, pinned in `rust-toolchain.toml` | The PRD requires every sample to agree with real Rust |

**Rejected:** running the real Rust compiler in the page (far too large for a single file), and sending code to a server (needs hosting, and stops the game working offline).

The finished page makes no network requests. Fonts are bundled. The documentation and Playground links open only when clicked.

## 2. How the parts fit

```text
player's code
  -> lexer -> parser -> name and type checks -> ownership checks
       |  any problem: a diagnostic (code, line, message, plain words)
       v
  interpreter runs the whole program, up to 1,000 ticks
       v
  trace: a list of events, each tied to a source line
       v
  map plays the trace   ->   goal check   ->   scoring
```

The program runs in full first and produces a trace. **Run** plays the whole trace, and **Next line** plays it one source line at a time. This keeps the interpreter free of timers and drawing, so both can be tested alone.

### Folders

```text
src/
  lang/       lexer, parser, types, ownership, interpreter, diagnostics
  world/      map state, robot commands, goal checks
  render/     angled tiles, sprites, trace playback
  ui/         header, editor, blocks, gaps, terminal, messages
  progress/   scoring, saving, save codes
  terminal/   the practice terminal of levels 0 and 7
  steps/      one file per step, plus story text
tools/
  verify-rust/  checks every sample against rustc
tests/
  e2e/        browser tests
```

`src/lang` and `src/progress` must not import from `ui` or `render`.

## 3. Core data shapes

These were the starting points. The real ones are now in `src/lang/types.ts`, `src/steps/types.ts` and `src/world/types.ts`, and the plan for M4 to M8 says how they grow.

```ts
type Diagnostic = {
  code: string | null;      // "E0382", or a rustc lint name such as "unconditional_panic"
                            // or "arithmetic_overflow". null for errors with no code:
                            // syntax errors and some others, such as
                            // "lifetime may not live long enough"
  message: string;          // Rust-style wording
  plain: string;            // plain explanation, using the player's own names
  span: Span;               // what to underline
  related: { span: Span; label: string }[];
};

type RunResult =
  | { kind: "error"; diagnostics: Diagnostic[] }
  | { kind: "unsupported"; span: Span; what: string }  // "Ferro doesn't know this yet"
  | { kind: "trace"; events: TraceEvent[]; stopped: "finished" | "tickLimit" | "panic" };

type Step = {
  id: string;               // "4.3"
  subject: string;          // shown in the header
  docsUrl: string;          // shown beside the subject
  briefing: string;
  pythonNote: string;
  mode: "blocks" | "gaps" | "typed" | "terminal";
  hint: string;             // the single paid hint
  puzzle: Puzzle;
  remix: Puzzle | null;     // changed puzzle for winning a cell back; null if unscored
};

type Puzzle = {
  map: MapSpec;
  commands: CommandSignature[];  // robot functions, as real Rust signatures
  starter: string;
  goal: Goal;
  solution: string;
  mistakes: { source: string; code: string | null; line: number }[];
};
```

Levels 0 and 7 use a terminal, so their puzzles describe accepted commands and replies instead of Rust source. Give them their own variant of `Puzzle`.

## 4. The Rust subset

Build only what the listed level needs. Everything else returns `unsupported`, never a made-up error.

| Level | Language features | Error codes |
| --- | --- | --- |
| 1 | Calls, `let`, `mut`, integers, `bool`, arithmetic, comparison, `if` / `else` | E0061, E0308, E0381, E0384, E0425 |
| 2 | `for` over ranges, `while`, `loop`, `break`, functions, parameters, tail expressions | As level 1 |
| 3 | `String`, `&str`, shadowing, `as` and parsing, `Result` with `unwrap` for parsing, tuples, arrays, indexing, `match` | E0004, E0277, E0369 |
| 4 | Moves, including inside `if` and loops, `clone`, `Copy`, scopes and drop order, passing `&value` to a supplied robot command such as `scan(&crate_a)`, as a given "just looking" form | E0382 |
| 5 | `&`, `&mut`, borrow endings, slices, returning references | E0106, E0499, E0502, E0505, E0506, E0515, E0596, E0597 |
| 6 | Structs, `impl` methods, `Vec`, `Option`, `match` on enums, lifetime parameters | E0063, E0507, E0560, E0599, E0609 |

Some errors come under a rustc lint name, not an E-code. A constant index that is out of range (level 3) is `unconditional_panic`. Constant integer overflow (level 1) is `arithmetic_overflow`.

The `&value` form in level 4 is only for looking. Step 5.1 still teaches borrowing properly.

### Ownership checker

A line-by-line check is not enough. Step 5.4 depends on a borrow ending at its last use, and moves inside `if` and loops depend on every possible path.

1. Lower each function to a small control-flow graph of assign, move, copy, borrow, use, drop and branch.
2. **Moves:** run a forward pass that tracks which variables may have been moved. A use of a possibly moved variable is E0382.
3. **Borrow endings:** run a backward pass that finds where each reference is last needed.
4. **Clashes:** at each instruction, compare the action with the borrows still in use.
5. **Across functions:** use the signature only, as Rust does, including the usual lifetime elision rules.

If the checker meets a case it cannot judge with confidence, it returns `unsupported`.

### Agreement with real Rust

`tools/verify-rust` wraps every solution and mistake in a small file that defines stand-ins for the robot commands, then compiles it with `rustc --error-format=json`. It does a full build, because a metadata-only build misses the lints `unconditional_panic` and `arithmetic_overflow`.

- A solution must compile in both, and produce no unexpected warnings.
- A mistake must fail in both, with the same **code** and the same **line**.
- Wording may differ, as the PRD allows.
- Add a separate `lang-corpus/` of small programs, accepted and rejected, that are not tied to steps. Aim for at least 10 per error code. This catches faults that the step samples miss.

The same stand-ins are used by the "See the real thing" button.

## 5. Scoring rules

Scoring is a pure module with no interface code. It must match the PRD's "Energy cells and progress" section.

| Cells earned | Bonus cells held | Result | Bonus cells after |
| --- | --- | --- | --- |
| 12, no hints, no replays | 0 | Pass, perfect | 1 |
| 12, no hints, no replays | 2 | Pass, perfect | 3 |
| 9 | 2 | Pass, none spent | 2 |
| 8 | 0 | Blocked, replay needed | 0 |
| 8 | 2 | Pass, 1 spent | 1 |
| 7 | 1 | Blocked, none spent | 1 |
| 6 | 3 | Pass, 3 spent | 0 |
| 9, after a replay | 0 | Pass, not perfect | 0 |
| 8, after a replay | 1 | Pass, 1 spent, not perfect | 0 |

Test these rows, then test every hint count from 0 to 6 against every bonus count from 0 to 5.

### Details the PRD leaves open

These are the plan's defaults, and they are built in `src/progress`.

- A hint counts as used the moment the player confirms it, and this is saved at once. Reloading does not undo it.
- A level is settled once, when its sixth step is solved. If it is blocked, it is checked again after each successful replay.
- A replay earns a cell only for a step where a hint was used, and only while the level is blocked. Other replays are for practice.
- No hint is offered during a replay that is trying to win back a cell. The documentation link stays.
- Level 1 opens after level 0, and level 7 opens after level 6 passes.

## 6. Milestones

Sizes are relative: S, M or L. Finish each milestone's **Done when** list before starting the next.

### M0. Project setup (S)

- [x] Create the Vite, TypeScript and Preact project, with linting and formatting
- [x] Add Vitest and Playwright, each with one passing test
- [x] Pin the Rust toolchain in `rust-toolchain.toml`
- [x] Produce a single HTML file from `npm run build`
- [x] Run types, linting, tests and build in GitHub Actions

**Done when:** a fresh clone passes `npm ci && npm run check`, and the built page opens directly from disk.

### M1. One playable step (M)

Build step 1.1 from end to end, in plain form, to prove the pipeline.

- [x] Lexer, parser and interpreter for calls and integer literals
- [x] Diagnostics with underlined source
- [x] World state, `walk` and turn commands, and a goal check
- [x] Map with the robot, path, ship and beacon in style C
- [x] Trace playback for Run and Next line
- [x] Screen layout from `docs/design/style-c.png`, including the header and documentation link
- [x] Typed input only at this stage
- [x] Bundle the fonts the design uses (Nunito and Fira Code), making no network requests
- [x] When valid code misses the goal, act it out and say what went differently
- [x] After success, show the sample solution and open the next step (the Next step button first appears when step 1.2 exists)

**Done when:** a browser test solves 1.1, a wrong command shows an error on the right line, and the result can be stepped through.

### M2. Prove the ownership checker (L)

This is the main technical risk. Build it before writing more content.

**Status, 24 December 2026:** built. Step 4.3 is in the game, a test version of 5.4 is in `src/steps/drafts.ts`, and every corpus program agrees with `rustc`.

- [x] `let`, `mut`, functions, `if`, loops and basic types
- [x] Control-flow graph and the move pass
- [x] Borrow endings and clash checks
- [x] `tools/verify-rust`, running in GitHub Actions
- [x] First `lang-corpus/` programs for E0382, E0499, E0502 and E0505
- [x] Step 4.3 playable, showing the exact error in the PRD
- [x] A test version of step 5.4

**Done when:** every corpus program agrees with `rustc` on code and line. If agreement cannot be reached for a feature, stop and ask before narrowing the subset, because that changes what level 5 can teach.

### M3. Scoring, hints and saving (M)

- [x] Scoring module with the tests in section 5
- [x] Paid hint with its price and a confirmation
- [x] Cell count in the header
- [x] A level summary screen (in M5)
- [x] Replay with the changed puzzle (the button is built, and the first remixes come in M4 and M5)
- [x] Move between open steps, and replay any finished step for practice
- [x] Saving in the browser, with a version number and a safe fallback when storage is unavailable
- [x] Copy and restore a save code, rejecting damaged codes with a clear message

**Done when:** all scoring tests pass, and a browser test covers pass, perfect, bonus spent, blocked and recovered.

**Status, 24 December 2026:** built, apart from the two boxes above. The level summary is written into the success card of a level's sixth step. Pass, perfect, bonus spent, blocked and recovered are covered by unit tests in `src/progress`. Replay with the changed puzzle is wired up (a "Win a cell back" button while a level is blocked), but no step has a remix yet. The browser test for these, and for replay, needs a level with six steps and remixes, so these boxes are finished in M5, Task 5.3.

### M4. Input for levels 1 and 2 (M)

- [x] Blocks that show real Rust and produce source text
- [x] Blocks usable by mouse and by keyboard alone
- [x] Gap filling inside real code
- [x] The same source text path for blocks, gaps and typing

**Done when:** one step in each mode can be completed using only the keyboard. These are 1.1 (blocks), 2.1 (gaps) and 4.3 (typed).

### M5. Levels 1 to 3 (L)

- [x] Remaining language features for levels 1 to 3
- [x] Steps 1.1 to 3.6, each with briefing, Python note, hint, solution, at least three mistakes and a remix
- [x] Sand, scanner and radio
- [x] Story text and crew logs for levels 1 to 3
- [x] A Playground exercise at the end of each level

**Done when:** all 18 steps and their remixes pass the Rust check and the browser tests.

The owner is asked to play levels 1 to 3, in `docs/OWNER_CHECKS.md`. The work does not wait for this, because steps are data and can still be changed.

### M6. Levels 4 to 6 (L)

- [x] Remaining language features for levels 4 to 6
- [x] Steps 4.1 to 6.6, with the same parts as M5
- [x] Drones, claw, tether and ship controls
- [x] Visible ownership: show who holds each item, and draw a tether for each borrow
- [x] Story text and crew logs, including why the ship was brought down
- [x] Step 6.6 from an empty editor, accepting any valid program that reaches the goal
- [x] A Playground exercise at the end of each level

**Done when:** all 18 steps and their remixes pass both checks, and three different correct answers to 6.6 are accepted.

### M7. Levels 0 and 7 (M)

- [x] Practice terminal with history and clear replies to unknown commands
- [x] Level 0: tools, code to running program, the difference from Python, daily `cargo` commands
- [x] Steps 7.1 to 7.4: `Cargo.toml`, debug and release builds, builds per operating system, ways to share
- [x] Checklists for doing both on a real computer, covering macOS, Windows and Linux
- [x] Confirm every command and claim against the current Cargo and rustup documentation

**Done when:** each step can be completed, and the Linux checklist has been followed on the machine that builds the game. The owner follows the macOS and Windows ones from `docs/OWNER_CHECKS.md`.

### M8. Finish and release (M)

- [x] Scenery turns see-through when it hides the robot, path or goal
- [x] Sound effects, off by default
- [x] Larger text, reduced motion, screen reader labels, and no signal by colour alone
- [x] Documentation links point to the exact section, and a script checks they open
- [x] "See the real thing" on every Rust step
- [x] Full keyboard run through all 41 steps
- [x] Tested in Chrome, Safari and Firefox at 1280 × 720 and larger (Chromium, Firefox and WebKit; real Safari is check 8 in [OWNER_CHECKS.md](OWNER_CHECKS.md), and 1920 × 1080 is tested in Chromium)
- [x] Keep the finished file as a private GitHub Actions artifact. The owner chooses later where it is hosted

**Done when:** every box in the PRD's "Delivery and checks" section is ticked, with a test or a note as evidence.

## 7. Tests at a glance

| What is checked | How | When |
| --- | --- | --- |
| Language rules | Vitest and `lang-corpus/` | Every change |
| Agreement with real Rust | `npm run verify:rust` | Every change to `lang` or `steps` |
| Scoring | Vitest, every combination | Every change |
| Every solution and remix solves its step | Playwright | Every change |
| Every mistake shows the right code, line and plain words | Vitest | Every change |
| Endless loops stop at 1,000 ticks | Vitest and Playwright | Every change |
| Documentation links open | Script | Before release |

## 8. Risks to watch

| Risk | Early sign | Response |
| --- | --- | --- |
| The checker disagrees with Rust | Corpus failures in M2 | Return `unsupported` for that case, or raise it with the owner |
| Content takes longer than code | M5 slips | 36 scored steps each need a remix, so agree reusable map patterns early |
| Puzzles can be solved without the lesson | A solution avoids the step's idea | Add a check that the idea is used, with a friendly message |
| The page grows too large | Build size jumps | Report size in GitHub Actions, and bundle only the fonts used |
