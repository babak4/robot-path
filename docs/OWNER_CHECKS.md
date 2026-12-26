# Owner's checks

What only the owner can do, each with how to do it. The game is finished without them: steps are data, and can be changed after.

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

1. Build and open the game as in check 1. Carry on in the browser window where you solved levels 1 to 3.
2. Play every step from 4.1 to 6.6 in order, and write down the same notes as for levels 1 to 3.
3. From 4.1 on, look at the table of who holds what, and at the lines from Ferro to whoever has borrowed something. Say whether they made ownership clearer, or got in the way.
4. In 6.6 the editor is empty. Write the launch your own way, not as the hint does. If a program that you think is right does not work, keep it and put it in an issue.
5. Try the Playground exercises of levels 4 to 6 as in check 2.

## 4. Play levels 0 and 7

1. Open the game in a private window. It starts at level 0. Play it, and say whether anything needed more explaining.
2. After level 6, play 7.1 to 7.4 and read the ending. Say whether the robots’ words suit the story.
3. Try to confuse the practice terminal: wrong commands, real commands too early, and whatever you would type yourself. Note any reply that did not help.

## 5. Say whether 7.2 is convincing

The dish turns down the debug build for being slow, but the program is too small to feel slow. Say whether that is good enough. `docs/decisions/M7.md`, D3, has the other choice.

## 6. Follow the macOS checklists

1. Open the macOS list after step 0, on a Mac if you can on one that has never had Rust. Do each line in order, exactly as written.
2. Do the same with the macOS list after 7.4, as far as `cargo publish --dry-run`. Do not publish.
3. Write down any line that did not work, or that left out something you had to do.

## 7. Follow the Windows checklists

Do the same on a Windows computer. Nobody has tried these yet: they were written from the documentation.

## 8. Play a level in real Safari

The tests use WebKit, which Safari is built on, but not Safari itself.

1. Open `dist/index.html` in Safari. Play step 0 and level 1, with the mouse and by dragging blocks.
2. Close Safari, open the file again, and see whether your progress is still there. Safari may treat a file on disk differently from a website. If it is gone, the game cannot know that, so a player in Safari would need the save code.
3. Switch on **Settings**, **Sound effects**, open the page again and run a program. There should be sound.
4. Press **See the real thing**. It should copy the program, or show it for you to copy.
5. Switch on "Press Tab to highlight each item on a webpage" in Safari's Advanced settings, and play step 1.2 with only the keyboard.

## 9. Listen to a step with a screen reader

The tests check labels and contrast, but not whether what is read out makes sense.

1. Switch on VoiceOver on a Mac (Command+F5), or NVDA on Windows.
2. Play step 0, 1.1, 2.1 and 3.1 without looking at the screen.
3. Listen for these: the new heading after **Next step**, the picture's description of where Ferro is, each block's name as you move it, the error after a mistake, and "Step complete".
4. Write down anything that was silent, said twice, or made no sense.

## 10. Listen to the sounds

Switch on **Settings**, **Sound effects** and play a step. The tests check when a sound plays, not how it sounds. Say whether any is too loud, or tiresome after ten steps. They are in `src/ui/sounds.ts`.

## 11. Put the page on the web

You chose a public page on GitHub Pages. `docs/decisions/hosting.md` says why. The Check workflow publishes it, but only you can switch it on.

1. Make the repository public: **Settings**, **General**, **Danger Zone**, **Change visibility**. This shows its whole history to everyone.
2. Switch on Pages: **Settings**, **Pages**, and under **Source** choose **GitHub Actions**.
3. Push or merge to `main`. If the job `deploy` already failed because Pages was off, open that run and choose **Re-run failed jobs**.
4. Open `https://babak4.github.io/robot-path/`, solve a step and load the page again. Your progress should still be there.
