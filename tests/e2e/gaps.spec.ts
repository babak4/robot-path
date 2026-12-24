import { expect, test, type Page } from "@playwright/test";
import { fillGaps, LEVEL_1, startWith } from "./helpers";

const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const gap = (page: Page, number: number, line: number) =>
  page.getByRole("textbox", { name: `Gap ${number}, line ${line}` });

test.beforeEach(async ({ page }) => {
  await startWith(page, LEVEL_1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("for loops and ranges");
});

test("solves 2.1 by filling its gaps", async ({ page }) => {
  await fillGaps(page, ["distance", "1..4", "distance"]);
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon", { timeout: 10_000 });
});

test("says which gap to fill when Run is pressed with one empty", async ({ page }) => {
  await fillGaps(page, ["distance", "", "distance"]);
  await runButton(page).click();
  await expect(page.getByRole("alert")).toHaveText("Fill gap 2 first.");
  await expect(gap(page, 2, 1)).toBeFocused();
  await expect(messages(page)).toHaveText("");
  await page.getByRole("button", { name: "Next line" }).click();
  await expect(page.getByRole("alert")).toHaveText("Fill gap 2 first.");
  await page.keyboard.type("1..4");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("shows E0277 for a for over one number, on the gap", async ({ page }) => {
  await fillGaps(page, ["distance", "4", "distance"]);
  await runButton(page).click();
  await expect(messages(page)).toContainText("error[E0277]: `{integer}` is not an iterator");
  await expect(gap(page, 2, 1)).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".gap-error")).toHaveCount(1);
});

test("starts afresh after a reload in the middle, keeping progress", async ({ page }) => {
  await fillGaps(page, ["distance", "1..4"]);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("for loops and ranges");
  await expect(gap(page, 1, 1)).toHaveValue("");
  await fillGaps(page, ["distance", "1..4", "distance"]);
  await gap(page, 3, 2).press("Enter");
  await expect(messages(page)).toContainText("You reached the beacon", { timeout: 10_000 });
});
