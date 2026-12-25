# Robot Path

A browser game that teaches Rust to Python programmers. You write Rust to guide Ferro, a stranded repair robot, across an alien planet and get its ship flying again.

![A robot and a drone on angled tiles, with Rust code and an error message beside them](docs/design/style-c.png)

**Status:** finished. All 41 steps can be played, from level 0 to the ending. What only a person can check is in [owner's checks](docs/OWNER_CHECKS.md).

## Play it

Open `dist/index.html` in Chrome, Firefox or Safari, on a computer. It is one file, and needs no installation or network. `npm run build` makes it, and each run of the Check workflow on GitHub keeps one as the artifact `robot-path`.

- Your progress stays in the browser. **Save code** copies it, so that you can put it back or move it.
- **Settings** has sound effects, which start off, and larger text.
- Everything works by keyboard. On a Mac, Safari and Firefox reach buttons with Tab only if you switch that on: in Safari, Settings, Advanced, "Press Tab to highlight each item on a webpage"; for Firefox, System Settings, Keyboard, "Keyboard navigation".

## Commands

- `npm run dev`: start the game locally
- `make run`: the same, installing dependencies first if needed (`make` lists the other shortcuts)
- `npm run check`: types, linting, unit tests and build
- `npm run test:e2e`: build, then run the browser tests in Chromium, Firefox and WebKit (run `npx playwright install` once first)
- `npm run verify:rust`: compare every sample with `rustc` (needs rustup, which installs the version in `rust-toolchain.toml`)
- `npm run check:links`: open every documentation link (needs the network; GitHub runs it weekly)
- `npm run fuzz:rust -- --seed 1 --count 1000`: compare random programs with `rustc`, and shrink one that disagrees. The same seed gives the same programs

`npm run build` writes one file, `dist/index.html`, which opens straight from disk.

- [Product requirements](docs/PRD.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md), and how the parts fit together
- [Plan for M4 to M8](docs/superpowers/plans/2026-12-24-m4-to-m8.md)
- [Decisions made along the way](docs/decisions/README.md)
