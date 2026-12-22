# Robot Path

A browser game that teaches Rust to a Python programmer. The player writes Rust to steer a robot. The game checks the code with its own small Rust interpreter, written in TypeScript.

## Read first

- `docs/PRD.md`: what to build. This is the source of truth.
- `docs/IMPLEMENTATION_PLAN.md`: how to build it, in milestones M0 to M8.
- `docs/design/style-c.png` and `style-c.html`: the chosen look.

## How to work

- Work on one milestone at a time, in order. Tick its boxes in the plan as you finish them.
- Do not start the next milestone until the current "Done when" list is met.
- Use a branch per milestone and small commits.
- Ask the owner before changing the PRD, the scoring rules, the Rust subset or the list of steps.

## Rules that are easy to break

- Never invent a Rust error. If the interpreter cannot judge some code, return `unsupported`.
- Every solution and every mistake must agree with the real `rustc` on error code and line. Run `npm run verify:rust` after changing `src/lang` or `src/steps`.
- Never edit an expected result just to make a check pass. Find out which side is wrong.
- `src/lang` and `src/progress` must not import from `src/ui` or `src/render`.
- The built game is one HTML file that makes no network requests.
- A level is "perfect" only if all six puzzles were solved with no hints. Bonus cells and replays never make a level perfect.
- The documentation link is always visible beside the step's subject, and is always free.

## Words

- **Level:** a group of steps, numbered 0 to 7.
- **Step:** one puzzle, such as 4.3.
- **Tick:** one executed instruction. Do not call this a step.

## Commands

These are created in M0. Keep the names.

- `npm run dev`: start the game locally
- `npm run check`: types, linting, unit tests and build
- `npm run test:e2e`: browser tests
- `npm run verify:rust`: compare every sample with `rustc`

## Writing in the game

Use short sentences, plain words and British spelling. Explain an error using the player's own variable names. Never blame the player.
