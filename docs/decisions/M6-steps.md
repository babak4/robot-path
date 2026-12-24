# M6: decisions on the steps (Task 6.4)

They are numbered S1, S2 and so on, so that they do not clash with the other parts of M6.

## S1. Commands that give a thing by its name or number

- **Question:** `take_crate(2)`, `find_part("coil")` and `read_log("coast")` give something that depends on what they are given. `inputs` can only give things in order.
- **Decision:** `MapSpec` gains `answers`, which lists what a command gives for each first value. An item is given once. A bay that is empty has a problem ("bay 1 was already empty"), and a part that is not there is `None`. `inputs` also gives an item only once, because two items with one id would mix up the table of who holds what.
- **To change it:** `startWorld` in `src/world/simulate.ts`.
- **Owner should look:** no

## S2. A label names the variable that owns the crate

- **Question:** Task 6.4 says `label` has a problem "if the name does not fit the crate". The sheet says the label is "the name of the variable that owns them".
- **Decision:** The sheet's rule. A player may name the variables as they like, as long as each label says the owner's name. The owner is known only when the program has ended, so `judge` looks at labels, not the live world.
- **To change it:** `labelProblem` in `src/world/goal.ts`.
- **Owner should look:** no

## S3. A task can ask for an exact number of times

- **Question:** 5.2 asks for 3 charges. A list of tasks can ask for at least 3, but not for no more.
- **Decision:** A `Task` may have `times`. Only 5.2 uses it.
- **To change it:** `judgeFinished` in `src/world/goal.ts`, `goal` in `src/steps/step-5-2.ts`.
- **Owner should look:** no

## S4. The launch keeps its own account

- **Question:** `launch` must name the first thing still missing.
- **Decision:** `src/world/launch.ts` keeps who is on board, the fuel, the engine and the hatch. The order it looks in is crew, fuel, engine, hatch. Boarding after the hatch has closed is a problem too. The fuel must be exactly 100, in the puzzle as in the remix. The puzzle starts at 40, so that adding 5, 10, 20, 30 or 60 at a time all work.
- **To change it:** `src/world/launch.ts`, and `launch` in `src/steps/step-6-6.ts`.
- **Owner should look:** no

## S5. What the remixes change

- **Decision:** Where the sheet left it open: the third crate in 4.1 is rope; the crates in 4.2 are stored as crate 2, then crate 1, which shows that they swapped; the cargo in 6.3 comes from `crew_list` too, so that the commands stay the same, and the lamp is added last. In 6.4 the goal asks for both parts to be looked for in order, so a spare used without looking does not count.
- **Owner should look:** no

## S6. Ideas that a step can now ask for

- **Decision:** `ideasIn` finds a slice, and a `Vec` by its `push`, because in 6.3 the word `Vec` need not be written. A function, a method or a struct counts only if it is used: called from outside itself, or made. This holds for levels 2 to 6. A call that is never reached still counts, because a wrong refusal would be worse.
- **To change it:** `shapes` and `madeAndUsed` in `src/lang/ideas.ts`.
- **Owner should look:** no

## S7. A line of the mistakes in the remix of 5.2

- **Decision:** Without `mut`, rustc marks the `&mut` if the lamp is lent once, and the `let` if it is lent twice. So the puzzle's mistake is on line 8, and the remix's is on line 9.
- **Owner should look:** no

## S8. Moves, drops and order are judged from what happened

- **Question:** A review found programs that met 4.2, 4.6, 5.2 and 5.3's remix without doing what the goal says, and right ones that 4.6 refused.
- **Decision:** These are judged from the run, not from the words of the program. 4.2 looks at who owned the crate when it was scanned and stored. In its remix, each crate must be stored from the variable that held the other one, in any order. 4.6 needs a drop at the } of any block: a loop, an `if` and a function count. In 5.2, and in the remixes of 5.3 and 5.4, a read that comes too early is noticed. So "an inner block" and "a move into a variable" are no longer ideas that `ideasIn` looks for. A `Holding` has `moved`, a drop has `atEnd`, and a `Task` has `owner`, `after` and `atEnd`.
- **To change it:** `judgeFinished` in `src/world/goal.ts`, and the goals of those steps. The tests are in `src/steps/goals.test.ts`.
- **Owner should look:** no

## S9. A panic says what happened

- **Decision:** A run that panics gives `why`, such as "a slice cannot end at 7 in a list of 6", and the message ends with it.
- **To change it:** `panic` in `src/lang/interpret.ts`.
- **Owner should look:** no
