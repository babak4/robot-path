import { expect, test, type Page } from "@playwright/test";
import { blockHandle, enterBlocks, game } from "./helpers";

const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const add = (page: Page, block: string) =>
  page.getByRole("button", { name: `Add ${block}`, exact: true });
const handles = (page: Page) => blockHandle(page, ".block");
const said = (page: Page) => page.locator(".blocks [aria-live]");

test.beforeEach(async ({ page }) => {
  await page.goto(game);
});

test("solves 1.1 with the mouse, dragging a block from the palette", async ({ page }) => {
  await add(page, "walk(▢);").click();
  await add(page, "walk(▢);").click();
  // Drag turn_left onto the first block, so that it goes after it.
  const from = await add(page, "turn_left();").boundingBox();
  const to = await page.locator(".block").first().boundingBox();
  if (!from || !to) throw new Error("No boxes to drag between");
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 80, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(handles(page)).toHaveCount(3);
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: turn_left();");
  await page.getByRole("textbox", { name: "tiles, block 1" }).fill("2");
  await page.getByRole("textbox", { name: "tiles, block 3" }).fill("6");
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
});

test("shows the error on the block whose semicolon is switched off", async ({ page }) => {
  await enterBlocks(page, "walk(2);\nturn_left();\nwalk(6);");
  const toggle = page.getByRole("button", { name: "semicolon, block 2" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveCSS("text-decoration-line", "line-through");
  await runButton(page).click();
  await expect(messages(page)).toContainText("line 2 needs a semicolon");
  await expect(blockHandle(page, ".block-error")).toHaveAttribute(
    "aria-label",
    "Block 2: turn_left(), has an error",
  );
  await expect(page.locator(".block-error .block-flag")).toHaveText("⚠ Error here");
});

test("moves and removes blocks with buttons and keys, and says what changed", async ({ page }) => {
  await enterBlocks(page, "walk(1);\nturn_left();\nturn_right();");
  await page.getByRole("button", { name: "Move block 3 up" }).click();
  await expect(said(page)).toHaveText(/^turn_right moved to block 2\./);
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: turn_right();");

  // Alt+Up and Alt+Down move the chosen block, and the focus goes with it.
  await handles(page).nth(1).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(handles(page).first()).toHaveAttribute("aria-label", "Block 1: turn_right();");
  await expect(handles(page).first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(handles(page).nth(1)).toBeFocused();

  // After a removal, the focus goes to the next block.
  await page.keyboard.press("Delete");
  await expect(handles(page)).toHaveCount(2);
  await expect(said(page)).toHaveText(/^Block 2, walk, removed\./);
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: turn_left();");
  await expect(handles(page).nth(1)).toBeFocused();
  await page.getByRole("button", { name: "Remove block 1" }).click();
  await expect(handles(page)).toHaveCount(1);
});

test("runs with an empty walk, so that rustc's error shows", async ({ page }) => {
  await enterBlocks(page, "walk();");
  await runButton(page).click();
  await expect(messages(page)).toContainText("E0061");
});

test("starts the step afresh after a reload in the middle, keeping progress", async ({ page }) => {
  await enterBlocks(page, "walk(2);\nturn_left();");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calling functions");
  await expect(page.getByText("Add a block from above to start.")).toBeVisible();
  await enterBlocks(page, "walk(2);\nturn_left();\nwalk(6);");
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
});
