import { expect, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { emptyProgress, solve } from "../../src/progress";
import { steps } from "../../src/steps";

export const game = pathToFileURL(resolve("dist/index.html")).href;

// Opens the game with these steps solved, with no hints, as src/progress would save them,
// so that a test does not have to play its way there. A level whose steps are all in the
// game and all solved is passed, as it would be in play.
export async function startWith(page: Page, solved: string[]) {
  await page.goto(game);
  const allIds = steps.map((step) => step.id);
  const progress = solved.reduce((saved, id) => solve(saved, id, allIds), emptyProgress());
  const save = JSON.stringify(progress);
  await page.evaluate((text) => localStorage.setItem("robot-path-progress", text), save);
  await page.reload();
}

// Every step of level 1, and every step before 2.6, for startWith.
export const LEVEL_1 = ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"];
export const BEFORE_2_6 = [...LEVEL_1, "2.1", "2.2", "2.3", "2.4", "2.5"];
// Every step before 4.3. A step not yet in the game is harmless in a save.
export const BEFORE_4_3 = [...BEFORE_2_6, "2.6", "3.1", "3.2", "3.3", "3.4", "3.5", "3.6"];

// The gaps of step 2.6, filled in.
export const GAPS_2_6 = ["dial * 3", "mut total", "1..=3", "open_cache(total)"];

// Enters a program of the three moves with the blocks, by mouse, one line at a time.
export async function enterBlocks(page: Page, source: string) {
  const remove = page.getByRole("button", { name: "Remove block 1", exact: true });
  while ((await remove.count()) > 0) await remove.click();
  const lines = source.split("\n");
  for (const [index, line] of lines.entries()) {
    const found = /^(walk|turn_left|turn_right)\((.*)\)(;?)$/.exec(line);
    if (!found) throw new Error(`Blocks cannot make ${line}`);
    const [, name, value, semicolon] = found;
    const label = name === "walk" ? "walk(▢);" : `${name}();`;
    await page.getByRole("button", { name: `Add ${label}`, exact: true }).click();
    const number = index + 1;
    if (value) await page.getByRole("textbox", { name: `tiles, block ${number}` }).fill(value);
    if (!semicolon) await page.getByRole("button", { name: `semicolon, block ${number}` }).click();
  }
  await expect(page.locator(".block")).toHaveCount(lines.length);
}

// Fills every gap of a gaps step, in order.
export async function fillGaps(page: Page, values: string[]) {
  for (const [index, value] of values.entries()) {
    await page.getByRole("textbox", { name: new RegExp(`^Gap ${index + 1}, line`) }).fill(value);
  }
}

// The label of a block, which is its Rust: "Block 1: walk(2);".
export const blockHandle = (page: Page, where: string) => page.locator(`${where} [data-handle]`);

export async function tabTo(page: Page, target: Locator, most = 20) {
  for (let presses = 0; presses < most; presses++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("Tab never reached the element");
}
