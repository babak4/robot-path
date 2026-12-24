# Owner's checks

What only the owner can do, each with how to do it. The build does not wait for these: steps are data, and can be changed after. Later milestones add to this list.

## 1. Play levels 1 to 3, and say which steps are too hard or too easy

1. Run `npm run build`, then open `dist/index.html` in your browser. To start from nothing, use a private window, or clear the site's storage.
2. Play every step from 1.1 to 3.6 in order, as a player would. Read the briefing and the Python note before you start each one.
3. For each step, write down:
   - about how long it took,
   - whether you wanted the hint, and whether it helped,
   - anything in the text that was unclear, or used an idea before it was taught,
   - one word: **too easy**, **about right** or **too hard**.
4. At the end of each level, read the level screen: the cells, the crew log, the new ability and the exercise.
5. Put your notes in an issue, or below this list. A step that is too hard can get a simpler map or a clearer hint. One that is too easy can get a longer path.

## 2. Try the Playground exercises for levels 1 to 3 in the real Rust Playground

The game makes no network requests, so this cannot be checked by the build.

1. On each level screen, click **Open the Rust Playground**. Check that it opens `https://play.rust-lang.org/?edition=2024` in a new tab.
2. Try to write the exercise yourself first. Say whether the task was clear, and whether it was the right size for the end of that level.
3. Click **Show one answer**, paste the answer into the Playground and run it. It should print what the level screen says. `npm run verify:rust` already checks this with the pinned `rustc`, so a difference would mean the Playground's Rust has changed.

## 3. Play levels 4 to 6, and say which steps are too hard or too easy

1. Build and open the game as in check 1. To start at level 4, solve levels 1 to 3 first, or use the save code from check 1.
2. Play every step from 4.1 to 6.6 in order, and write down the same notes as for levels 1 to 3.
3. From 4.1 on, look at the table of who holds what, and at the lines from Ferro to whoever has borrowed something. Say whether they made ownership clearer, or got in the way.
4. In 6.6 the editor is empty. Write the launch your own way, not as the hint does. If a program that you think is right does not work, keep it and put it in an issue.
5. Try the Playground exercises of levels 4 to 6 as in check 2.
