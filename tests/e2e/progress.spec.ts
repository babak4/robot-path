import { expect, test, type Page } from "@playwright/test";
import { enterBlocks, game, startWith, playTerminal, terminalStep } from "./helpers";

const solution11 = "walk(2);\nturn_left();\nwalk(6);";

const cells = (page: Page) => page.getByTestId("cells");
const hintButton = (page: Page) => page.getByRole("button", { name: "Hint (1 cell)" });
const goTo = (page: Page) => page.getByRole("combobox", { name: "Go to step" });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

async function solve11(page: Page) {
  await enterBlocks(page, solution11);
  await page.getByRole("button", { name: "Run" }).click();
  await expect(page.getByText("You reached the beacon")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await startWith(page, []);
});

test("counts cells in the header: 2 for a step solved with no hint", async ({ page }) => {
  await expect(cells(page)).toHaveText("0 of 12 cells");
  await solve11(page);
  await expect(cells(page)).toHaveText("2 of 12 cells");
});

test("asks before the hint, and a step with a hint pays 1 cell", async ({ page }) => {
  await hintButton(page).click();
  const ask = page.getByRole("dialog", { name: "Use the hint?" });
  await expect(ask).toContainText("costs 1 energy cell");
  await ask.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("note", { name: "Hint" })).toHaveCount(0);

  await hintButton(page).click();
  await page.getByRole("button", { name: "Use the hint" }).click();
  await expect(page.getByRole("note", { name: "Hint" })).toContainText(
    "Your first line is walk(2);",
  );
  await expect(hintButton(page)).toHaveCount(0);
  // The documentation link is still there, and still free.
  await expect(page.getByRole("link", { name: "Read the Rust docs (free)" })).toBeVisible();
  await solve11(page);
  await expect(cells(page)).toHaveText("1 of 12 cells");
});

test("keeps a bought hint, and progress, across a reload", async ({ page }) => {
  await hintButton(page).click();
  await page.getByRole("button", { name: "Use the hint" }).click();
  await page.reload();
  await expect(page.getByRole("note", { name: "Hint" })).toBeVisible();
  await solve11(page);
  await page.reload();
  // It carries on at the first step not yet solved.
  await expect(heading(page)).toHaveText("Variables with let");
  await goTo(page).selectOption("1.1");
  await expect(heading(page)).toHaveText("Calling functions");
  await expect(cells(page)).toHaveText("1 of 12 cells");
});

test("never loses a save it cannot read", async ({ page }) => {
  const stored = (key: string) => page.evaluate((name) => localStorage.getItem(name), key);
  const newer = JSON.stringify({ version: 2, steps: {}, levels: {}, bonus: 3 });
  await page.evaluate((text) => localStorage.setItem("robot-path-progress", text), newer);
  await page.reload();
  await expect(heading(page)).toHaveText("Compiling and running");
  expect(await stored("robot-path-progress")).toBe(newer);

  await playTerminal(page, terminalStep("0"));
  // The page saves after the success shows, so wait for it rather than read once.
  await expect.poll(() => stored("robot-path-progress")).not.toBe(newer);
  await expect.poll(() => stored("robot-path-progress-unreadable")).toBe(newer);
});

test("lists only open steps, and replays a finished one for practice", async ({ page }) => {
  await expect(goTo(page).locator("option")).toHaveText(["Step 0, done", "Step 1.1"]);
  await solve11(page);
  await expect(goTo(page).locator("option")).toHaveText([
    "Step 0, done",
    "Step 1.1, done",
    "Step 1.2",
  ]);
  await goTo(page).selectOption("1.2");
  await expect(heading(page)).toHaveText("Variables with let");
  await goTo(page).selectOption("1.1");
  await solve11(page);
  await expect(cells(page)).toHaveText("2 of 12 cells");
});

test("copies a save code that restores progress in a fresh browser", async ({ page, browser }) => {
  await solve11(page);
  await page.getByRole("button", { name: "Save code" }).click();
  const code = await page.getByRole("textbox", { name: "Your save code" }).inputValue();
  expect(code).toMatch(/^RP1-/);

  const fresh = await browser.newPage();
  await fresh.goto(game);
  await expect(heading(fresh)).toHaveText("Compiling and running");
  await fresh.getByRole("button", { name: "Save code" }).click();
  await fresh.getByRole("textbox", { name: "Paste a save code" }).fill(code);
  await fresh.getByRole("button", { name: "Restore" }).click();
  await expect(heading(fresh)).toHaveText("Variables with let");
  await fresh.close();
});

test("rejects a damaged save code with a clear message", async ({ page }) => {
  await page.getByRole("button", { name: "Save code" }).click();
  const code = await page.getByRole("textbox", { name: "Your save code" }).inputValue();
  await page.getByRole("textbox", { name: "Paste a save code" }).fill(code.slice(0, -2));
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("group", { name: "Save code" })).toContainText(
    "This save code is damaged.",
  );
  await expect(cells(page)).toHaveText("0 of 12 cells");
});

test("still plays when the browser will not store anything", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("blocked");
      },
    });
  });
  await page.goto(game);
  await playTerminal(page, terminalStep("0"));
  await page.getByRole("button", { name: "Next step" }).click();
  await solve11(page);
  await page.getByRole("button", { name: "Save code" }).click();
  await expect(page.getByRole("group", { name: "Save code" })).toContainText(
    "This browser is not keeping your progress.",
  );
});

test("buys the hint with the keyboard alone", async ({ page }) => {
  await hintButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Use the hint" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(hintButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Use the hint" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("note", { name: "Hint" })).toBeVisible();
});

// Review Focus item 4: the owner's save from before M4, when the game had only 1.1 and 4.3.
test("a save from before M4 with 1.1 and 4.3 solved starts at 1.2", async ({ page }) => {
  const done = { solved: true, hintUsed: false, wonBack: false };
  const save = JSON.stringify({
    version: 1,
    steps: { "1.1": done, "4.3": done },
    bonus: 0,
    levels: {},
  });
  await page.evaluate((text) => localStorage.setItem("robot-path-progress", text), save);
  await page.reload();
  await expect(page.getByText("Level 1, step 2")).toBeVisible();
  await expect(heading(page)).toHaveText("Variables with let");
  await expect(cells(page)).toHaveText("2 of 12 cells");
});
