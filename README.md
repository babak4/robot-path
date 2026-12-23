# Robot Path

A browser game that teaches Rust to Python programmers. You write Rust to guide Ferro, a stranded repair robot, across an alien planet and get its ship flying again.

![A robot and a drone on angled tiles, with Rust code and an error message beside them](docs/design/style-c.png)

**Status:** milestones M0 (project setup) and M1 (one playable step) are built. Step 1.1 can be played from start to finish. M2 (the ownership checker) is under way: the checker is built, and its two steps are next. [Where we stopped](docs/superpowers/plans/2026-12-23-m2-ownership-checker.md#where-we-stopped-23-december-2026).

## Commands

- `npm run dev`: start the game locally
- `make run`: the same, installing dependencies first if needed (`make` lists the other shortcuts)
- `npm run check`: types, linting, unit tests and build
- `npm run test:e2e`: build, then run the browser tests (run `npx playwright install chromium` once first)
- `npm run verify:rust`: compare every sample with `rustc` (needs rustup, which installs the version in `rust-toolchain.toml`)
- `npm run fuzz:rust -- --seed 1 --count 1000`: compare random programs with `rustc`, and shrink one that disagrees. The same seed gives the same programs

`npm run build` writes one file, `dist/index.html`, which opens straight from disk.

- [Product requirements](docs/PRD.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)

## Start building with Claude Code

Open this folder in a terminal, run `claude`, and paste:

```text
Read CLAUDE.md, docs/PRD.md and docs/IMPLEMENTATION_PLAN.md.
Tell me about anything unclear or contradictory before you write code.
Then build the next unfinished milestone in the plan, and only that one,
on its own branch, and stop so I can review it.
```

You will need Node.js, npm and Rust installed.
