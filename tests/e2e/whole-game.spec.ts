import { expect, test, type Page } from "@playwright/test";
import { levelOf } from "../../src/progress";
import { steps } from "../../src/steps";
import { game, playTerminal } from "./helpers";
import { playWithKeyboard, pressButton } from "./keyboard";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

// The page's own clock is moved on, so that a long run does not have to be sat through.
test("all 41 steps can be played in one go with only the keyboard", async ({ page }) => {
  test.setTimeout(600_000);
  expect(steps).toHaveLength(41);
  await page.clock.install();
  await page.goto(game);
  for (const [index, step] of steps.entries()) {
    await test.step(`step ${step.id}`, async () => {
      await expect(heading(page)).toHaveText(step.subject);
      if (step.mode === "terminal") {
        await playTerminal(page, step);
      } else {
        await playWithKeyboard(page, step);
        const done = page.getByRole("heading", { name: "Step complete" });
        for (let turn = 0; turn < 20 && !(await done.isVisible()); turn++) {
          await page.clock.runFor(5_000);
        }
        await expect(done).toBeVisible();
      }
      const next = steps[index + 1];
      if (!next) return pressButton(page, "Hear the replies");
      const level = levelOf(step.id);
      if (level === 0 || level === levelOf(next.id)) return pressButton(page, "Next step");
      await pressButton(page, `See how level ${level} went`);
      await expect(page.getByText("A perfect level, with no hints.")).toBeVisible();
      await pressButton(page, `Start level ${level + 1}`);
    });
  }
  await expect(heading(page)).toHaveText("Signal home");
  await expect(page.getByText("Signal received. Going home.")).toBeVisible();
});
