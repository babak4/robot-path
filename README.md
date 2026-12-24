# Robot Path

A browser game that teaches Rust to Python programmers. You write Rust to guide Ferro, a stranded repair robot, across an alien planet and get its ship flying again.

![A robot and a drone on angled tiles, with Rust code and an error message beside them](docs/design/style-c.png)

**Status:** levels 1 to 6 can be played, which is 36 of the 41 steps, with blocks in level 1, gaps in level 2 and typing from level 3 on. The Rust checker, scoring, paid hints, saving and the table of who holds what are built (milestones M0 to M6). Level 0, level 7 and the practice terminal are still to come (M7), and then the finishing work (M8).

## Commands

- `npm run dev`: start the game locally
- `make run`: the same, installing dependencies first if needed (`make` lists the other shortcuts)
- `npm run check`: types, linting, unit tests and build
- `npm run test:e2e`: build, then run the browser tests (run `npx playwright install chromium` once first)
- `npm run verify:rust`: compare every sample with `rustc` (needs rustup, which installs the version in `rust-toolchain.toml`)
- `npm run fuzz:rust -- --seed 1 --count 1000`: compare random programs with `rustc`, and shrink one that disagrees. The same seed gives the same programs

`npm run build` writes one file, `dist/index.html`, which opens straight from disk.

- [Product requirements](docs/PRD.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md), with what is done and what is left
- [Plan for M4 to M8](docs/superpowers/plans/2026-12-24-m4-to-m8.md)
- [Decisions made along the way](docs/decisions/README.md)

## Hand the rest to an agent

The agent needs this repository with permission to push branches and open pull requests, plus Node.js 24, npm and rustup. Give it this prompt:

```text
Build the rest of the Robot Path game, milestones M4 to M8, in this repository.

Read these first, in full: CLAUDE.md, docs/PRD.md, docs/IMPLEMENTATION_PLAN.md,
docs/superpowers/plans/2026-12-24-m4-to-m8.md, the step sheets beside it, and
docs/decisions/README.md. The M4 to M8 plan is your task list. Follow it in order.

You are working unattended. Nobody will answer questions, so never ask one, never wait
for approval or a review, and never end your turn while a milestone is unfinished. When
you are in doubt, decide for yourself, write the choice down, and carry on. The plan's
section "The unattended run" says how to decide and what to do when something fails.

How to deliver it:
- One branch, build-m4-m8, and one pull request to main. Do not merge it.
- Exactly one commit for each milestone: M4, M5, M6, M7, M8. Keep unfinished work on
  build-m4-m8-wip and squash it, as the plan shows.
- Each milestone's commit also contains docs/decisions/M<number>.md, with the questions
  that came up in it and what you decided.
- Open the pull request as a draft after M4, update its description after each
  milestone, and mark it ready after M8.

Before each milestone's commit, run every check in the plan's "Closing a milestone" and
fix what fails. Report results as they are. If a check could not run, say so in the
decision record.

If you use subagents, use the Sonnet model for all of them. Never use the Fable model.

If you are restarted, read the plan's ticked boxes, docs/decisions and git log on both
branches, then carry on from the first unticked box.

Start now with Task 4.1. You are finished when M8 is pushed, GitHub Actions passes and
the pull request is marked ready for review.
```
