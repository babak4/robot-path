# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Robot Path

A browser game that teaches Rust to a Python programmer. The player writes Rust to steer a robot. The game checks the code with its own small Rust interpreter, written in TypeScript.

## Read first

- `docs/PRD.md`: what to build. This is the source of truth.
- `docs/IMPLEMENTATION_PLAN.md`: how to build it, in milestones M0 to M8.
- `docs/design/style-c.png` and `style-c.html`: the chosen look.

## How to work

- M0 to M8 are built, so the game is finished. The plans in `docs/superpowers/plans` say how it was built, and `docs/decisions/` why.
- What only the owner can check is in `docs/OWNER_CHECKS.md`.
- Record a choice that the PRD and the plans do not settle in `docs/decisions/`.
- Do not change the PRD's wording, the scoring rules or the list of steps.

## Rules that are easy to break

- Never invent a Rust error. If the interpreter cannot judge some code, return `unsupported`.
- Every solution and every mistake must agree with the real `rustc` on error code and line. Run `npm run verify:rust` after changing `src/lang` or `src/steps`.
- Never edit an expected result just to make a check pass. Find out which side is wrong.
- `src/lang` and `src/progress` must not import from `src/ui` or `src/render`. `src/lang` must not import from `src/world` either, and `src/world` must not import from `src/ui` or `src/render`.
- The built game is one HTML file that makes no network requests.
- A level is "perfect" only if all six puzzles were solved with no hints. Bonus cells and replays never make a level perfect.
- The documentation link is always visible beside the step's subject, and is always free.

## Words

- **Level:** a group of steps, numbered 0 to 7.
- **Step:** one puzzle, such as 4.3.
- **Tick:** one executed instruction. Do not call this a step.

## Commands

Keep these names.

- `npm run dev`: start the game locally
- `npm run check`: types, linting, unit tests and build
- `npm run test:e2e`: browser tests
- `npm run verify:rust`: compare every sample with `rustc`
- `npx vitest run src/world -t "walk"`: one folder or file, filtered by test name
- `npm run build && npx playwright test -g "semicolon"`: some browser tests. They open `dist/index.html`, so build first or you test old code
- `npm run check:links`: open every documentation link. It needs the network
- `npm run format`: fix formatting, which `npm run check` rejects
- First time only: `npx playwright install`, for Chromium, Firefox and WebKit. `verify:rust` needs rustup

## How it fits together

- `src/lang` `run()` turns source into errors, `unsupported` or a full trace. `src/world` turns the trace into one frame per tile or turn, and judges the goal. Nothing is timed until `src/ui/usePlayback.ts`, a thin timer around the pure reducer in `runState.ts`.
- The player's code is the body of an implied `main`. `wrapForRustc` adds stand-in commands around it, so rustc line numbers need its `lineOffset`.
- `src/terminal` is the practice terminal of levels 0 and 7, and imports from no other folder. Its replies are pasted from the real tools, and `verify:rust` does not check them.
- A step is data in `src/steps`. Adding it to `steps` puts it in the game, the unit tests and `verify:rust`.
- `verify:rust` compares three things: the expected result, real `rustc` and our interpreter. `npm test` leaves out `rustc`.
- `src/lang/playground.ts` makes the program that "See the real thing" copies. `verify:rust` builds and runs it for every solution.
- Sizes of text in `style.css` are multiplied by `--text`, the player's setting. Write new ones the same way.
- `src/render/cover.ts` has the rough size of each drawing, to make scenery see-through when it hides something. Change it with the drawing.
- When the pinned Rust version changes, remake `RUST_NAMES` in `src/lang/check.ts`. Otherwise a new built-in name could get an invented error.

## Writing in the game

Use short sentences, plain words and British spelling. Explain an error using the player's own variable names. Never blame the player.
