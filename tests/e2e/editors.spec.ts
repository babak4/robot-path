import { expect, test } from "@playwright/test";
import { codeSteps } from "../../src/steps";
import { before, playTerminal, startWith, terminalStep } from "./helpers";
import { playWithKeyboard } from "./keyboard";

// Each way of entering code, once, with the keyboard. Every browser runs these.
for (const id of ["1.5", "2.4", "4.3"]) {
  const step = codeSteps.find((candidate) => candidate.id === id);
  if (!step) throw new Error(`There is no step ${id}`);
  test(`${step.mode}: step ${id}`, async ({ page }) => {
    test.setTimeout(60_000);
    await startWith(page, before(id));
    await playWithKeyboard(page, step);
    await expect(page.getByRole("heading", { name: "Step complete" })).toBeVisible({
      timeout: 30_000,
    });
  });
}

test("terminal: step 7.1", async ({ page }) => {
  await startWith(page, before("7.1"));
  await playTerminal(page, terminalStep("7.1"));
});
