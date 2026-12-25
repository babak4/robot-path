# Robot Path: game spec

Dec 22, 2026 · @Babak

## Summary

Robot Path is a browser game that teaches Rust to a Python programmer, from first variables to full ownership. The player writes code to steer a stranded robot across an alien planet and repair its ship. It has 41 steps across eight levels, numbered 0 to 7. Expect about 6–7 hours of play.

**Player:** one person, comfortable in Python, new to Rust, playing on a computer.

By the end, the player can:

- Read simple Rust code and say what it does
- Write a small program without help
- Understand common compiler errors and fix them
- Explain and use moves, borrows and basic lifetimes
- Set up Rust, build a program and share it with other people

**Not included:** traits, generics, async, macros, multiplayer, accounts and a phone-first layout.

## How a step plays

The map sits on the left and the code editor on the right, with messages below the code.

A header across the top always shows the step’s subject with its free documentation link beside it. The energy cell count sits at the other end.

1. A short briefing gives the story beat, the goal and one new Rust idea.
2. A “Coming from Python” note shows what is different, in two or three lines.
3. The player writes code, then presses Run, or Next line to go one line at a time.
4. The robot acts it out, with the current line highlighted.
5. On success, the step shows one sample solution and the next step opens.

### Controls grow with the player

| Levels | How code is entered |
| --- | --- |
| 1 | Drag blocks that show real Rust |
| 2 | Fill gaps in real code |
| 3–6 | Type code in the editor |
| 0 and 7 | Type commands in a practice terminal |

### When the code is wrong

The Rust-style error and a plain explanation appear together, straight away. The faulty line is underlined.

Example, after a crate has been given away and used again:

```text
error[E0382]: borrow of moved value: `crate_a`

In plain words: you gave crate_a to the drone on line 2,
so the robot no longer has it on line 3.
```

If the code is valid but misses the goal, the robot acts it out and the game says what went differently. Every run stops after 1,000 steps, so an endless loop cannot freeze the page.

### Hints

Every step offers two types of help. The error message and its plain explanation are not hints and are always free.

| Type | What the player gets | Where it appears | Cost |
| --- | --- | --- | --- |
| Documentation | A link to the official Rust page on the step’s subject | Always visible, beside the subject in the header | Free |
| Hint | Help with this exact puzzle: where to look, which idea to use and part of the answer | Hint button | 1 energy cell |

Each step has one paid hint. The Hint button shows its cost and asks before opening it. Once paid for, the hint stays open for that step.

## Energy cells and progress

A player needs 9 energy cells to move from one level to the next. Each scored level has six steps worth 2 cells each, so a perfect level earns 12.

- **Next step:** opens when the code is valid and the goal is reached.
- **Using a hint:** that step pays 1 cell instead of 2.
- **Next level:** opens at 9 cells. Without bonus cells, the hint can be used in 3 of the 6 steps.
- **Perfect level:** all six puzzles solved without any hint. This is the only way to earn a bonus cell, and each perfect level earns one.
- **Not perfect:** a level that reaches 12 with the help of bonus cells, or by replaying steps, earns no bonus cell.
- **Bonuses add up:** perfect scores in levels 1 and 2 mean level 3 starts with 2 bonus cells.
- **Bonuses are used up:** if a level’s own cells fall short of 9, the game spends just enough bonus cells to reach it. Spent cells are gone, and unspent ones carry over.
- **Fresh count:** each level starts with unspent bonus cells only. Ordinary cells do not carry over towards the next 9.
- **Still short:** if bonus cells cannot cover the gap, none are spent. Replaying a step with a changed puzzle and no hint wins its lost cell back.
- **Always free:** failed runs, time taken and documentation links.
- **Not scored:** level 0, which is one introductory step, and level 7, which has four steps and no level after it.

What each number of hints costs in one level:

| Hints used | Cells earned in the level | Bonus cells spent to pass | Bonus cell earned |
| --- | --- | --- | --- |
| 0 | 12 | 0 | 1 |
| 1 | 11 | 0 | 0 |
| 2 | 10 | 0 | 0 |
| 3 | 9 | 0 | 0 |
| 4 | 8 | 1 | 0 |
| 5 | 7 | 2 | 0 |
| 6 | 6 | 3 | 0 |

## Story and robot abilities

Ferro, a small repair robot, wakes beside a crashed ship with the crew missing. Each level repairs one ship system, recovers one crew log and unlocks one ability.

| Level | Story beat | Ability unlocked |
| --- | --- | --- |
| 1. Crash site | Ferro wakes and finds the crew left on foot | Scanner: look at the tile ahead |
| 2. The dunes | Tracks lead to a buried supply cache | Treads: cross sand |
| 3. Signal tower | A recording says the ship was brought down on purpose | Radio: send messages |
| 4. Cargo drones | Local drones will trade, but keep what they are given | Claw: carry and hand over items |
| 5. The crystal caves | The crew are found sheltering, and tools must be shared | Tether: lend and take back tools |
| 6. Launch | Ferro learns why the ship was brought down, then flies the crew home | Ship controls |
| 7. Signal home | Other stranded robots ask for Ferro’s launch program | Broadcast dish: send programs to others |

The story carries the hard idea. Drones keep what they are given (a move), and tethered tools come back (a borrow).

## Level plan

Level 0 covers the tools, levels 1–3 the basics, 4–6 ownership and using it, and 7 packaging and sharing. The last step of each level combines everything so far.

| Step | Rust idea | Puzzle |
| --- | --- | --- |
| 0 | Rust tools, compiling and running | Boot Ferro by building its first program |
| 1.1 | Calling functions, semicolons | Walk to the first beacon |
| 1.2 | `let` | Store a distance, then walk it |
| 1.3 | `mut` | Track battery as it drains |
| 1.4 | Integer types and `bool` | Set up the scanner |
| 1.5 | `if` and `else` | Turn at rocks |
| 1.6 | Combined | Reach the ship’s hatch |
| 2.1 | `for` and ranges | Cross a long dune |
| 2.2 | `while` | Walk until the tracks end |
| 2.3 | `loop` and `break` | Dig until something is found |
| 2.4 | Functions and parameters | Reuse a “zigzag” move |
| 2.5 | Return values without `return` | Work out the fuel needed |
| 2.6 | Combined | Open the supply cache |
| 3.1 | `String` and `&str` | Compose a call sign |
| 3.2 | Shadowing and conversion | Clean up a noisy signal |
| 3.3 | Tuples | Send coordinates |
| 3.4 | Arrays and indexing | Tune the frequencies |
| 3.5 | `match` on numbers | Decode beeps into moves |
| 3.6 | Combined | Play the hidden recording |
| 4.1 | One owner per value | Label who holds each crate |
| 4.2 | Moves between variables | Shift a crate between bays |
| 4.3 | Moves into functions | Hand a crate to a drone |
| 4.4 | Returning ownership | Get a repaired part back |
| 4.5 | `clone` and `Copy` | Duplicate a map, but not a battery |
| 4.6 | Scope and drop, combined | Clear the bay in the right order |
| 5.1 | `&` borrows | Show a tool without giving it away |
| 5.2 | `&mut` borrows | Let a helper recharge a lamp |
| 5.3 | Many readers or one writer | Share a map while someone edits it |
| 5.4 | When a borrow ends | Reorder steps so both helpers finish |
| 5.5 | Slices | Lend part of a rope |
| 5.6 | Dangling references, combined | Lead the crew out safely |
| 6.1 | Structs | Model the ship |
| 6.2 | Methods: `&self`, `&mut self`, `self` | Wire up the controls |
| 6.3 | `Vec` | Load the crew and cargo |
| 6.4 | `Option` and `match` | Handle a missing part |
| 6.5 | Basic lifetimes | Choose the longer route log |
| 6.6 | Final project | Write the launch program from an empty editor |
| 7.1 | Cargo.toml: name, version, dependencies | Label the program so others can identify it |
| 7.2 | Debug and release builds | Make the program fast enough to broadcast |
| 7.3 | Builds for Windows, macOS and Linux | Match each robot to a build it can run |
| 7.4 | Ready-made downloads, crates.io and cargo install, combined | Deliver the program to robots with and without Rust |

After each level, one short exercise asks for a complete program in the real Rust Playground. This is where unaided writing is practised.

### What Level 0 teaches

1. **The tools:** `rustup` installs Rust, `rustc` compiles it, `cargo` manages projects, and an editor with rust-analyzer shows mistakes as you type.
2. **From code to running program:** the compiler checks the code, turns it into machine code and links it into one executable file. The computer then runs that file directly.
3. **What differs from Python:** Python needs an interpreter each time a program runs. A compiled Rust program does not need Rust on the computer that runs it.
4. **The daily commands:** `cargo new`, `cargo check`, `cargo build` and `cargo run`.

The terminal in levels 0 and 7 is a simulation, because a web page cannot install software. Each has a matching checklist for doing it on a real computer.

### Free documentation links

Each step links to the section of the official Rust Book that covers its subject. These are the parent pages for each level.

| Level | Official page |
| --- | --- |
| 0 | [Getting Started](https://doc.rust-lang.org/book/ch01-00-getting-started.html) |
| 1–2 | [Common Programming Concepts](https://doc.rust-lang.org/book/ch03-00-common-programming-concepts.html) |
| 3 | [Common Programming Concepts](https://doc.rust-lang.org/book/ch03-00-common-programming-concepts.html), [Common Collections](https://doc.rust-lang.org/book/ch08-00-common-collections.html) for strings, [Enums and Pattern Matching](https://doc.rust-lang.org/book/ch06-00-enums.html) for `match` |
| 4–5 | [Understanding Ownership](https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html) |
| 6 | [Structs](https://doc.rust-lang.org/book/ch05-00-structs.html), [Common Collections](https://doc.rust-lang.org/book/ch08-00-common-collections.html), [Enums and Pattern Matching](https://doc.rust-lang.org/book/ch06-00-enums.html), [Lifetimes](https://doc.rust-lang.org/book/ch10-00-generics.html) |
| 7 | [More about Cargo and Crates.io](https://doc.rust-lang.org/book/ch14-00-more-about-cargo.html) |

## The Rust the game understands

The game runs its own small Rust interpreter in the browser, covering only the ideas in the level plan. It is not the real compiler.

- **It checks:** syntax, types, mutability, moves, borrows and missing `match` cases.
- **Error codes:** it uses the real codes, such as E0382 (used after a move), E0384 (changed without `mut`), E0308 (wrong type), E0499 and E0502 (clashing borrows).
- **Unsupported code:** valid Rust outside the subset gets “Ferro doesn’t know this yet”, never a false error.
- **Honest wording:** messages may be shorter than the real compiler’s. A “See the real thing” button copies the code for the Rust Playground, with stand-ins for the robot commands.

Every sample solution and every sample mistake is compiled with real Rust before release, and the results must agree.

## Look, sound, saving and access

- **Look:** angled 3D-looking tiles, as in [sample C](https://claude.ai/artifact/NiagqC9dM8ZpEFe2W2rLzp). Scenery never hides the robot, the path or the goal, and anything in front of them turns see-through.
- **Screen:** designed for 1280 × 720 and larger. Phones can open it, but typing steps are not tuned for them.
- **Sound:** simple effects, off until switched on. No music.
- **Saving:** progress is kept in the browser. A save code can be copied as a backup, because browser storage can be cleared.
- **Replay:** any finished step can be replayed.
- **Access:** everything works by keyboard, including the blocks. Colour is never the only signal, text can be enlarged, and reduced-motion settings are respected.

## Delivery and checks

All 41 steps arrive together as one private web page that needs no installation.

The game is ready when:

- [x] All 41 steps can be finished with their sample solution (`tests/e2e/every-step.spec.ts` and `terminal.spec.ts`; `whole-game.spec.ts` plays all 41 in one go)
- [x] Each step’s typical mistakes give the right error and explanation (`src/steps/steps.test.ts`, with the explanations in its snapshot, and `every-step.spec.ts`)
- [x] Every sample agrees with the real Rust compiler (`npm run verify:rust`)
- [x] Endless loops stop without freezing the page (`tests/e2e/endless.spec.ts`)
- [x] Progress survives a page reload, and a save code restores it (`tests/e2e/progress.spec.ts`)
- [x] Every step can be completed by keyboard alone (`tests/e2e/whole-game.spec.ts`)
- [x] Every documentation link opens the right official page (`npm run check:links`)
- [x] Cells, bonus cells and the 9-cell threshold add up correctly for every mix of hints used (`src/progress/progress.test.ts`, every one of the 117,649 mixes over six levels)

### Risks

| Risk | What reduces it |
| --- | --- |
| The interpreter accepts or rejects something real Rust would not | Small subset, checks against real Rust, Playground button |
| Difficulty is wrong and shows up only after everything is built | Free documentation, paid hints, steps stored as data so they are easy to change |
| Solving puzzles does not become writing programs | Typing from level 3, Playground exercises, empty-editor finale |
