import { expect, test, type Page } from "@playwright/test";
import { blockHandle, enterBlocks, startWith } from "./helpers";

const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const add = (page: Page, block: string) =>
  page.getByRole("button", { name: `Add ${block}`, exact: true });
const handles = (page: Page) => blockHandle(page, ".block");
const said = (page: Page) => page.locator(".blocks [aria-live]");

test.beforeEach(async ({ page }) => {
  await startWith(page, []);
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
  await page.mouse.move(to.x + 80, to.y + to.height * 0.75, { steps: 5 });
  await page.mouse.up();
  await expect(handles(page)).toHaveCount(3);
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: turn_left();");
  await page.getByRole("textbox", { name: "tiles, block 1" }).fill("2");
  await page.getByRole("textbox", { name: "tiles, block 3" }).fill("6");
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
});

// Drags from the handle of one block to a point on another, as a share of its height.
async function dragBlock(page: Page, from: number, to: number, down: number) {
  const handle = await handles(page).nth(from).boundingBox();
  const onto = await page.locator(".block").nth(to).boundingBox();
  if (!handle || !onto) throw new Error("No boxes to drag between");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(onto.x + 120, onto.y + onto.height * down, { steps: 5 });
  await page.mouse.up();
}

test("drags a block that is already in the program, after another or to first place", async ({
  page,
}) => {
  await enterBlocks(page, "walk(2);\nturn_left();\nwalk(6);");
  // Onto the lower half of block 2: after it.
  await dragBlock(page, 0, 1, 0.8);
  await expect(said(page)).toHaveText(/^walk moved to block 2\./);
  await expect(handles(page).nth(0)).toHaveAttribute("aria-label", "Block 1: turn_left();");
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: walk(2);");
  // Onto the upper half of block 1: in front of it, so it becomes first.
  await dragBlock(page, 1, 0, 0.2);
  await expect(said(page)).toHaveText(/^walk moved to block 1\./);
  await expect(handles(page).nth(0)).toHaveAttribute("aria-label", "Block 1: walk(2);");
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: turn_left();");
  await expect(page.locator(".block").nth(0)).toHaveClass(/chosen/);
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
});

test("drags a new block from the palette to first place", async ({ page }) => {
  await enterBlocks(page, "turn_left();\nwalk(6);");
  const from = await add(page, "walk(▢);").boundingBox();
  const to = await page.locator(".block").first().boundingBox();
  if (!from || !to) throw new Error("No boxes to drag between");
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 120, to.y + to.height * 0.2, { steps: 5 });
  await page.mouse.up();
  await expect(handles(page).first()).toHaveAttribute("aria-label", "Block 1: walk(▢);");
  await expect(said(page)).toHaveText(/^walk added as block 1\./);
});

test("chooses a block by a click anywhere on it, and slots and toggles still work", async ({
  page,
}) => {
  await enterBlocks(page, "walk(2);\nturn_left();\nwalk(6);");
  const blocks = page.locator(".block");
  await expect(blocks.nth(2)).toHaveClass(/chosen/);
  // A click on the code of block 1 (its words, not its slot) chooses it, and the keys
  // then work on it.
  await blocks.nth(0).locator(".block-code > span").first().click();
  await expect(blocks.nth(0)).toHaveClass(/chosen/);
  await expect(blocks.nth(2)).not.toHaveClass(/chosen/);
  await expect(handles(page).nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(handles(page).nth(1)).toBeFocused();
  // A new block goes after the block chosen by the click.
  await blocks.nth(0).locator(".block-code > span").first().click();
  await add(page, "turn_right();").click();
  await expect(handles(page).nth(1)).toHaveAttribute("aria-label", "Block 2: turn_right();");
  // The toggle of block 3 switches, and block 3 is chosen.
  const toggle = page.getByRole("button", { name: "semicolon, block 3" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(blocks.nth(2)).toHaveClass(/chosen/);
  // Typing in a slot chooses its block and keeps the focus in the slot.
  const slot = page.getByRole("textbox", { name: "tiles, block 4" });
  await slot.click();
  await expect(slot).toBeFocused();
  await expect(blocks.nth(3)).toHaveClass(/chosen/);
  await slot.fill("5");
  await expect(slot).toHaveValue("5");
  // The × button of block 1 removes it, and does not choose it.
  await page.getByRole("button", { name: "Remove block 1" }).click();
  await expect(handles(page)).toHaveCount(3);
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
