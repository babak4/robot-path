# M2: Ownership Checker, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The interpreter judges moves and borrows exactly as rustc does, proved by a corpus and a fuzzer, and step 4.3 is playable.

**Architecture:** `run()` becomes lexer, parser (syntax tree), names and types, lowering to a control-flow graph for each function, ownership checks on the graph, then a tree interpreter that makes the trace. The borrow checker copies the design of rustc's own (NLL): liveness gives each reference a set of points, and an action clashes with any loan whose region holds that point.

**Tech Stack:** TypeScript strict, Vitest, Playwright, rustc 1.100.1. No new dependencies.

**Spec:** `docs/PRD.md`, `docs/IMPLEMENTATION_PLAN.md` (sections 2 to 4 and M2).

## Where we stopped (23 December 2026)

Tasks 1 to 4 are built and reviewed, up to `d07b603`. **Task 5 is next and has not been started.** The owner asked to stop here, and then to push this work straight to `main`, without a pull request. The review of the whole of M2 has not been done yet.

Checked at `d07b603`: `npm run check`, `npm run test:e2e` (33 tests), `npm run verify:rust` (658 corpus programs) and `npm run fuzz:rust -- --seed 1 --count 1000` all pass.

Since then, `ee1fe0f` made the ownership checks faster on very long programs, because a speed test failed on GitHub's slower machine. No answer changed.

### To carry on

1. Start a new branch from `main`. Run `npm run check` and `npm run verify:rust` to see that they still pass.
2. Do Task 5 below: step 4.3 in the game, a test version of 5.4, "In plain words: " on the screen, browser tests, M2's boxes and the README's status.
3. Review Task 5, then review the whole of M2 once, from `0bce244` (the last commit before it). Look at the "Small things put off" list in that review.
4. Stop for the owner's review. Push and open a pull request only when the owner asks.
5. Do not start M3 before M2's "Done when" list is met. M3 to M8 are in `docs/IMPLEMENTATION_PLAN.md`.

On the machine where this was built, `.superpowers/sdd/2026-12-23-m2-ownership-checker/` (not in git) holds the ledger `progress.md`, a report for each task and the reviewers' test programs. They help but are not needed.

### For whoever does Task 5

- The path of a program: `parser.ts`, `check.ts` and `typecheck.ts`, `cfg.ts` (the graph), `moves.ts`, `borrows.ts` with `borrow-errors.ts` and `given-back.ts`, `constants.ts`, then `interpret.ts`. `run.ts` puts them in order.
- A trace event has `command` (null for a tick that is not a command), `args` and `result`. Crates are numbered items.
- A command's `givenTo` gives the PRD's words, "you gave crate_a to the drone".
- A call's line is visited before and after its function's lines, so line numbers can go backwards during playback.
- `plain` texts already read on after "In plain words: ". The label is not on the screen yet.
- A run that hits the tick limit while Ferro is on the beacon counts as reached. Look at this again now that loops exist.

### Questions for the owner

**Answered on 24 December, in issue #5:** both limits are acceptable. Leave them as they are.

1. **Returned references (E0515).** The game judges a function that gives back a reference to its own variable in one place. Most functions that do so in several places are `unsupported`, such as `if c { return r; } r` and `if c { return &x; } &x`. So is `if c { return p; } return view(&mut x);`. rustc chooses its line and words from its own block numbers, and copying that by experiment gave wrong answers three times. The exact list is at the top of `src/lang/given-back.ts`. rustc rejects all of these programs, so no working code is refused by this list. Is that enough for level 5?
2. **A value given away on two paths, then used again (E0382).** `for i in 0..3 { if i == 0 { give(a); } else { give(a); } }` is `unsupported`, because rustc's order of reports is not copied. Should it be judged?

### Decisions taken along the way

- Overflow and division by zero are `unsupported`. Level 1 content must add `arithmetic_overflow` and `unconditional_panic` before it teaches them.
- A program with an assignment, `break` or `continue` that can never run is `unsupported`, even where rustc accepts it, such as `return; n = 1;`. This one can refuse working code.
- Dereference, methods, strings and a reference to a reference wait for later milestones. So does `mut` on a parameter, which a learner might well write.
- `s = if c { &mut b } else { s };` in a loop is `unsupported`, though rustc can accept it.
- 5.4 is a draft outside the game, because the milestone asks for "a test version".
- About 15% of the default random programs are `unsupported`, by design of the generator. The feature `givenBack` is separate, and about half of its programs are.

### Small things put off

- **A wrong line (refused on 24 December):** in `let count;count={if 0{let b:i32=count` + new line + `}else{}}` we put the second E0308 on line 1 and rustc puts it on line 2. The missing `;` turned out not to matter. When a line inside an `if` that ends a `{ }` block settles the block's own kind, rustc reports a part of the `if` by rules we have not copied. That shape is now `unsupported`, and `--seed 507 --count 5000` agrees.
- `constants.ts` refuses some valid programs that assign inside a `while` condition.
- Programs of thousands of lines with many `mut` variables and `break`s can take seconds.
- The advice for `n = continue;` says that a jump "always comes before it", which is slightly off.
- The advice "Give back the value itself." does not say that the result type must change too.
- `class Variable` in `reaching.ts` has the same name as a type in `ast.ts`.
- `typecheck.ts` is long. Split it when it next grows.

### Kept for later milestones

- M4 changes step 1.1 to blocks, and M5 adds its replay puzzle.
- M5: the underside of the island only fits maps near 8 by 7 tiles.
- The Next line highlight can be one tick behind at the end of a line.
- On an 800 pixel wide screen the success badge may be off screen.
- npm reported 6 vulnerabilities in the tools we depend on (4 moderate, 2 high). Nobody has looked into them.

## Global Constraints

- Never invent a Rust error, and never accept what rustc rejects. If the interpreter cannot judge some code with confidence, return `unsupported`.
- rustc 1.100.1 is the judge. Never edit an expected result just to make a check pass.
- If a feature listed in this plan cannot be made to agree with rustc, stop and report BLOCKED. Do not quietly narrow it: the owner must decide.
- `src/lang` must not import from `src/ui`, `src/render` or `src/world`. `src/world` must not import from `src/ui` or `src/render`.
- The built game is one HTML file that makes no network requests.
- Game text: short sentences, plain words, British spelling, the player's own names, never blame the player.
- A *tick* is one executed instruction. A *step* is one puzzle. Do not mix them in code or text.
- A run stops after 1,000 ticks. No source text may hang or crash `run()`.
- The documentation link is always visible beside the step's subject.
- Colour is never the only signal. Everything works by keyboard.
- Out of scope: hints, cells, scoring, saving, blocks, gaps. Do not show placeholders for them.
- Do not edit `docs/PRD.md`, `CLAUDE.md` or `docs/design`. Do not rename npm scripts.
- Keep every existing test and corpus program passing, except where a program that was `unsupported` is now judged.
- Commit trailer: the attribution line your session gives you.

## Review Focus

- `loop {}`, `while true {}` and endless recursion stop at the tick limit. They must not hang or overflow the JavaScript stack. (Task 1)
- A move inside a loop is E0382 on the first pass's own line, and a move in only one branch of an `if` still counts afterwards. (Task 3)
- Assigning a new value to a moved `mut` variable makes it usable again. (Task 3)
- A borrow held in a variable ends at its last use, not at the end of its block. (Task 4)
- Deep nesting (1,000 opening brackets or nested blocks) gives `unsupported`, not a crash. (Task 1)

## The language in M2

**Accepted** in the implied `main` and in the player's own functions:

- Types: `u32`, `i32`, `bool`, `()`, the command types of the step (such as `Crate`, never `Copy`), and `&T` / `&mut T` of those.
- `let` with optional `mut`, type and value; shadowing; `=` and the compound forms `+= -= *= /= %=` on variables.
- Integer and bool literals, `+ - * / %`, unary `-` and `!`, the six comparisons, `&&` and `||`, brackets, all with Rust's precedence. Unsuffixed literals are inferred, and default to `i32`.
- `if` / `else if` / `else` as statement or value; `{ }` blocks as statement or value; `while`, `loop`, `for name in a..b` and `a..=b`; `break`, `continue`, `return`.
- `fn` items at the top level of the program, before or after use, with typed parameters, a result type and a tail expression.
- `&name` and `&mut name`, stored in a variable, passed, or returned from a function under the usual elision rules. Passing or annotating a `&mut` variable reborrows it; a plain `let b = a;` moves it.

**`unsupported` for now** (later milestones add them): `*` dereference, references to references, `&` of anything but a variable, operators on references, explicit lifetimes, labels, `break` with a value, other number types, `as`, strings, macros, methods, fields, patterns, closures, `const`, attributes, `drop`, nested `fn`.

**Overflow and division by zero:** rustc's lints for these follow constants in ways M2 does not copy. If simple constant propagation, in any code whether or not it runs, or the run itself, meets an overflow or a division by zero, return `unsupported`. An out-of-range literal stays `overflowing_literals`, where rustc's verdict can be predicted.

**Errors, by stage.** The corpus settles the exact order and which later stages rustc still reaches.

| Stage | Codes |
| --- | --- |
| Syntax | null, only for a missing `;` after a statement and the cases M1 already has. Any other syntax problem is `unsupported` |
| Names and signatures | E0425 (functions and variables), E0106 |
| Types | E0061, E0308. Also E0369, E0277, E0282 and others only if the corpus proves them; otherwise `unsupported` |
| Ownership | E0381, E0382, E0384, E0499, E0502, E0505, E0506, E0515, E0596, E0597 |

---

### Task 1: Syntax tree, types and interpreter for plain values

Everything in "The language in M2" that involves only numbers, `bool` and `()`. References and command types parse, but give `unsupported` until Tasks 3 and 4. So do `let x;` with no value and assigning to a variable that is not `mut`.

**Files:**
- Create: `src/lang/ast.ts`, `src/lang/typecheck.ts`, `src/lang/interpret.ts`, `lang-corpus/commands.ts`, `lang-corpus/values.json`
- Modify: `src/lang/{types,commands,lexer,parser,check,run,index}.ts`, `src/lang/run.test.ts`, `src/lang/corpus.test.ts`, `tools/verify-rust/verify.mjs`, `lang-corpus/README.md`, `src/world/{simulate,goal}.ts`, `src/steps/step-1-1.ts` (signatures gain `result`). "Ferro did not move." must still show when only `command: null` lines ran. Split files further where that makes them clearer.

**Interfaces, produces:**

```ts
export type RustType =
  | { kind: "u32" } | { kind: "i32" } | { kind: "bool" } | { kind: "unit" }
  | { kind: "named"; name: string }                       // a command type, such as Crate
  | { kind: "ref"; mutable: boolean; to: RustType };
// givenTo finishes "you gave crate_a to ...", such as "the drone".
export type CommandSignature = {
  name: string;
  params: { name: string; type: RustType; givenTo?: string }[];
  result: RustType;                                       // unit or named in M2
};
export type Item = { type: string; id: number };          // id is unique within a run
export type TraceArg = number | boolean | Item;           // a reference gives the Item it points to
export type TraceEvent = {
  tick: number;
  command: string | null;                                 // null: a line that ran without a command
  args: TraceArg[];
  result: Item | null;
  span: Span;                                             // the call, or the statement or condition
};
```

- **Ticks:** each statement or tail expression that runs is one tick, and so is each check of an `if`, `while` or `for` and each new pass of a `loop`. A block, `fn` item or lone `;` is not. An `if` or loop counts its checks, not itself as well. Every tick gives at least one event, with `command: null` if it ran no command. Existing tick numbers for plain calls do not change.
- `simulate` gives one frame, with the robot unchanged, for a `command: null` event, so Next line stops on every line that runs.
- `wrapForRustc` also writes `struct Crate;` style stand-ins for each command type and gives non-unit commands a body that compiles. Stand-ins cause no warnings.
- `lang-corpus/commands.ts` exports the one `commands` list used by the corpus test, the verifier and the fuzzer: `walk(tiles: u32)`, `turn_left()`, `turn_right()`, `pick_up() -> Crate`, `scan(item: &Crate)`, `repair(item: &mut Crate)`, `give(item: Crate)`, with `givenTo: "the drone"` on `give`.

- [x] **Step 1:** Write `lang-corpus/values.json` and settle each `expect` with rustc first. At least 25 accepted programs and at least 10 each for E0425 on variables, E0308 and E0061 on the player's own functions, plus missing `;` after `let`, `=` and `return`, and programs that mix stages.
- [x] **Step 2:** Make `verify.mjs` also compare our `message` with rustc's, since `Diagnostic.message` claims to be rustc's own words. Fix any that differ. Compile in parallel, so that a corpus of 500 programs takes under a minute.
- [x] **Step 3:** Write failing unit tests, including these:

```ts
run("let distance = 2;\nwalk(distance);", commands);        // events: null on line 1, walk [2] on line 2
run("let mut n = 0;\nwhile n < 3 {\n  walk(n);\n  n += 1;\n}", commands); // walks 0, 1, 2
run("fn twice(n: u32) -> u32 {\n  n * 2\n}\nwalk(twice(3));", commands);  // walk [6]
run("for i in 1..=3 { walk(i); }", commands);               // walks 1, 2, 3
run("loop {}", commands);                                   // stopped "tickLimit"
run("fn f() { f(); }\nf();", commands);                     // stopped "tickLimit"
run("let a: u32 = 0;\nwalk(a - 1);", commands);             // unsupported
run("(".repeat(1000), commands);                            // unsupported, no crash
run("{".repeat(5000) + "}".repeat(5000), commands);         // unsupported, no crash
```

- [x] **Step 4:** Implement until `npm run check`, `npm run verify:rust` and `npm run test:e2e` pass. Commit in small pieces.

### Task 2: A fuzzer that compares us with rustc

**Files:** create `tools/fuzz-rust/{generate,fuzz}.mjs` and a unit test for the generator; share the compile code with `tools/verify-rust`; modify `package.json` (`"fuzz:rust"`), `README.md`, `.github/workflows/check.yml`.

**Interfaces, produces:** `npm run fuzz:rust -- --seed 1 --count 1000`. The same seed gives the same programs. `generate(random, features): string` takes a feature list so later tasks can add ownership programs.

- [x] **Step 1:** Write the generator. It mostly makes programs that are well formed and nearly right, then breaks some with one small change (a wrong name, type or count, a dropped `;` or `mut`, a swapped or repeated line). Purely random text finds little.
- [x] **Step 2:** For each program compare the full list of code, line and message. A disagreement is: different errors, a different order, or a trace where rustc rejects. `unsupported` is not a disagreement, but is counted, with the most common reasons listed.
- [x] **Step 3:** On a disagreement, shrink the program by removing lines and parts while it still disagrees, print it with both lists and the seed, and exit 1.
- [x] **Step 4:** Prove it works: plant a fault in the interpreter, see the fuzzer find and shrink it, then remove the fault. Put the output in the report.
- [x] **Step 5:** Run at least 5,000 programs over several seeds. Fix every fault found in the interpreter, and add each shrunk program to the corpus. Aim for under 15% `unsupported`.
- [x] **Step 6:** CI runs a fixed seed with 500 programs in the `verify-rust` job. Commit.

### Task 3: Control-flow graph and moves

**Files:** create `src/lang/cfg.ts` (graph types and lowering), `src/lang/moves.ts`, `lang-corpus/moves.json`, tests beside them; modify the type checker, interpreter, `run.ts` and the generator.

Adds command types as values, `let x;`, assigning without `mut`, and `&name` / `&mut name` written directly as an argument, which cannot outlive its call unless the function returns a reference (still `unsupported`).

**Interfaces, produces:** a graph for each function whose points are assign, move, copy, borrow, use, storage end and branch, each with a `Span`. Task 4 adds loans on top of it without changing its shape. `checkMoves(graph): Diagnostic[]`.

- Forward passes track "maybe moved" (E0382), "maybe not set" (E0381) and "maybe already set" (E0384). Follow rustc's choices for `loop`, `while true`, code after `return` and one report for each move.
- E0382 messages are `borrow of moved value: ` for a borrow and `use of moved value: ` otherwise, with the variable's name in backticks. `span` is the use and `related` holds the move.
- E0596 for `&mut` of a variable that is not `mut`.
- Plain words, exactly, with the player's names:

| Case | Plain words |
| --- | --- |
| Moved into a parameter with `givenTo` | you gave crate_a to the drone on line 2, so the robot no longer has it on line 3. |
| Moved into another function | crate_a moved into store on line 2, so it cannot be used on line 3. |
| Moved into a variable | crate_a moved into crate_b on line 2, so it cannot be used on line 3. |
| Moved on an earlier pass of a loop | crate_a moves on line 3 the first time round the loop, so it is not there the next time. |
| E0381 | tiles has no value yet on line 2. Give it one before you use it. |
| E0384 | tiles was made without mut, so its value cannot change on line 2. Write let mut tiles on line 1. |

- The PRD shows `In plain words: you gave ...`. So every `plain` text is now written to follow a colon: `line 1 needs a semicolon ...`, `there is no function called ...`. Task 5 adds the label on screen.

- [x] **Step 1:** Write `moves.json`, settled by rustc: at least 20 for E0382 (straight line, one branch, both branches, `while`, `loop` with `break`, `for`, own functions, returned ownership, shadowing, reassigned after a move), at least 10 each for E0381, E0384 and E0596, and as many near misses that rustc accepts.
- [x] **Step 2:** Write unit tests for every row above and for the PRD's example: `let crate_a = pick_up();\ngive(crate_a);\nscan(&crate_a);` gives E0382 on line 3, `borrow of moved value: \`crate_a\``.
- [x] **Step 3:** Implement. Extend the generator with these features, run at least 5,000 programs, fix what it finds and add the shrunk programs to the corpus. Commit in small pieces.

### Task 4: Borrow endings and clashes

**Files:** create `src/lang/borrows.ts`, `lang-corpus/borrows.json`, tests; modify the type checker, graph, interpreter, `run.ts` and the generator.

Adds references held in variables, reborrows, functions that take and return references, and E0106.

**Method** (the one rustc uses, so that the answers match):

1. Each reference-typed variable, parameter, result and borrow has a region: a set of graph points.
2. A backward liveness pass adds every point where a variable may still be used later to its region. A new assignment ends the old value's need. Going out of scope is not a use, since no type here has a destructor.
3. Each assignment, argument and return makes "outlives" constraints between regions. Solve them to a fixed point without regard to location. Calls use the signature only, with elision.
4. A loan is live from its borrow along every path while its region holds the point, and is dropped where rustc drops it, such as when the borrowed variable is given a new value. Compare each action with the live loans: read, write, move, shared borrow, unique borrow, storage end.
5. Settle by experiment, and pin in the corpus, whether 1.100.1 accepts the known cases where this method is stricter than needed (a borrow returned in only one branch).

| Clash | Code | Message |
| --- | --- | --- |
| Unique borrow while a unique one is live | E0499 | ``cannot borrow `x` as mutable more than once at a time`` |
| Unique and shared, either way round | E0502 | ``cannot borrow `x` as mutable because it is also borrowed as immutable`` and its opposite |
| Move while borrowed | E0505 | ``cannot move out of `x` because it is borrowed`` |
| Assign while borrowed | E0506 | ``cannot assign to `x` because it is borrowed`` |
| Use while uniquely borrowed | E0503 | only if the corpus proves it, otherwise `unsupported` |
| Scope ends while borrowed | E0597 | `` `x` does not live long enough `` |
| Returns a reference to a local | E0515 | rustc's words |

`related` holds where the borrow began and where it is used later. Plain words name both, for example: `reader is still looking at lamp, and is used again on line 5. So lamp cannot be lent out for changes on line 3.`

If a returned reference would need rustc's lifetime errors (null code, "lifetime may not live long enough"), return `unsupported`.

- [x] **Step 1:** Write `borrows.json`, settled by rustc: at least 15 each for E0499, E0502 and E0505, at least 10 each for E0506, E0597 and E0515, at least 5 for E0106, and at least 40 near misses that rustc accepts. Cover borrows that end early, branches, loops that carry a borrow round, reborrows, and references passed through the player's own functions.
- [x] **Step 2:** Write unit tests for messages, spans, `related` and plain words.
- [x] **Step 3:** Implement. Extend the generator, weighted towards two or three references to the same few variables across branches and loops. Run at least 20,000 programs over several seeds, fix what it finds and add the shrunk programs to the corpus. Report the `unsupported` rate and its main reasons. Commit in small pieces.

### Task 5: Step 4.3, and a test version of 5.4

**Files:** create `src/steps/step-4-3.ts`, `src/steps/drafts.ts`, `tests/e2e/step-4-3.spec.ts`; modify `src/world/*`, `src/steps/index.ts`, `src/render/{MapView,sprites}.tsx`, `src/ui/{Messages,runState}`, `tools/verify-rust/verify.mjs`, `docs/IMPLEMENTATION_PLAN.md` (tick M2's boxes), `README.md` status.

**World:** `MapSpec` gains optional `crate` and `drone` positions. `Frame` gains where the crate is (`"ground" | "robot" | "drone" | null`), what the robot is doing (`"scanning" | null`) and `problem: string | null`. Crate and drone block the way, as a rock does. `pick_up` and `give_to_drone` work when the thing is on one of the four tiles beside Ferro; otherwise the frame's `problem` says so, such as "there was no crate beside Ferro". A new goal:

```ts
// Every task's command must have worked at least once. missing says what is left to do.
{ kind: "tasks"; tasks: { command: string; missing: string }[] }
```

**Step 4.3, "Moves into functions"**, after 1.1 in `steps`. Commands: `walk`, `turn_left`, `turn_right`, `pick_up() -> Crate`, `scan(item: &Crate)`, `give_to_drone(item: Crate)`. Ferro starts beside the crate, with the drone at the end of a short path. The briefing introduces `&` only as "just looking". Goal: scan the crate, then hand it over.

- Starter `let crate_a = pick_up();`. Solution: that line, then `scan(&crate_a);`, `walk(3);`, `give_to_drone(crate_a);`.
- Mistakes: the PRD's example (`let crate_a = pick_up();`, `give_to_drone(crate_a);`, `scan(&crate_a);`: E0382, line 3), giving it twice (E0382), `scan(crate_a)` (E0308), `give_to_drone(&crate_a)` (E0308).
- Documentation: the Rust Book's "Ownership and Functions" section.

**Step 5.4, test version:** in `drafts`, not in the game, but checked by the unit tests and `verify:rust` like any step. A lamp is lent to a reader with `&` and to a charger with `&mut`. The starter overlaps them (E0502). The solution only reorders lines. Mistakes cover E0502, E0499 and E0505.

**Screen:** each error shows `In plain words: ` before `plain`. The success card's line fits the step ("You reached the beacon." is only for 1.1). The drone, crate and carrying follow `docs/design/style-c.html`, which has a drone holding a crate. Scenery never hides them. The map's text description says where the crate and drone are. Next step takes the player from 1.1 to 4.3.

- [x] **Step 1:** Write failing world, step and message tests.
- [x] **Step 2:** Write failing browser tests: solve 1.1, press Next step, solve 4.3; the PRD's example shows ``error[E0382]: borrow of moved value: `crate_a` `` and "In plain words: you gave crate_a to the drone on line 2, so the robot no longer has it on line 3." with line 3 underlined; Next line plays every line; keyboard alone is enough.
- [x] **Step 3:** Implement. Look at screenshots of 4.3 at the start, while carrying, solved and with the error, at 1280 by 720 and 800 by 700.
- [x] **Step 4:** `npm run check`, `npm run test:e2e`, `npm run verify:rust` and `npm run fuzz:rust -- --seed 1 --count 1000` pass. Tick M2's boxes. Commit.
