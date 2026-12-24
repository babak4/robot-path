import { expect, test, type Page } from "@playwright/test";
import { emptyProgress, solve, useHint, type Progress } from "../../src/progress";
import { before, enterBlocks, fillGaps, game, GAPS_2_6, startWith } from "./helpers";

// Each test starts from a save made with src/progress, as if the six steps of levels 1
// and 2 had been played, so that it does not play them. Both levels are in the game.
const level = (n: number) => [1, 2, 3, 4, 5, 6].map((step) => `${n}.${step}`);
const ids = [...level(1), ...level(2)];

function play(start: Progress, stepIds: string[], hinted: string[] = []): Progress {
  return stepIds.reduce((progress, id) => {
    const helped = hinted.includes(id) ? useHint(progress, id) : progress;
    return solve(helped, id, ids);
  }, start);
}

async function startFrom(page: Page, progress: Progress) {
  await page.goto(game);
  const save = JSON.stringify(progress);
  await page.evaluate((text) => localStorage.setItem("robot-path-progress", text), save);
  await page.reload();
}

const goTo = (page: Page) => page.getByRole("combobox", { name: "Go to step" });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const cells = (page: Page) => page.getByTestId("cells");
const startLevel2 = (page: Page) => page.getByRole("button", { name: "Start level 2" });

async function openLevel(page: Page, n: number) {
  await goTo(page).selectOption({ label: `How level ${n} went` });
  await expect(heading(page)).toHaveText(`Level ${n}: ${n === 1 ? "Crash site" : "The dunes"}`);
}

test("a perfect level: 12 cells, a bonus cell, the log, the exercise and level 2", async ({
  page,
}) => {
  await startFrom(page, play(emptyProgress(), level(1)));
  await openLevel(page, 1);
  await expect(page.getByRole("heading", { name: "12 of 12 cells" })).toBeVisible();
  await expect(cells(page)).toHaveText("12 of 12 cells, 1 bonus");
  await expect(page.getByText("A perfect level, with no hints.")).toBeVisible();
  await expect(page.getByText("Day 1. Ada here.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New ability: Scanner" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the Rust Playground" })).toHaveAttribute(
    "href",
    "https://play.rust-lang.org/?edition=2024",
  );
  await expect(page.getByRole("link", { name: "Read the Rust docs (free)" })).toBeVisible();

  await expect(page.getByText("let mut fuel = 40;")).toHaveCount(0);
  await page.getByRole("button", { name: "Show one answer" }).click();
  await expect(page.getByText("let mut fuel = 40;")).toBeVisible();

  await startLevel2(page).click();
  await expect(heading(page)).toHaveText("for loops and ranges");
});

test("after the level's last step, the success card leads to the level screen", async ({
  page,
}) => {
  // Level 2's last step is played here, as its gaps are quick to fill.
  await startWith(page, before("2.6"));
  await fillGaps(page, GAPS_2_6);
  await page.getByRole("button", { name: "Run" }).click();
  await expect(page.getByRole("button", { name: "Next step" })).toHaveCount(0);
  await page.getByRole("button", { name: "See how level 2 went" }).click();
  await expect(heading(page)).toHaveText("Level 2: The dunes");
});

test("passes with 3 hints, and earns no bonus cell", async ({ page }) => {
  await startFrom(page, play(emptyProgress(), level(1), ["1.1", "1.2", "1.3"]));
  await openLevel(page, 1);
  await expect(page.getByRole("heading", { name: "9 of 12 cells" })).toBeVisible();
  await expect(page.getByText("The next level is open.")).toBeVisible();
  await expect(cells(page)).toHaveText("9 of 12 cells");
  await expect(startLevel2(page)).toBeVisible();
});

test("blocked with 4 hints and no bonus, it lists the steps that can win a cell back", async ({
  page,
}) => {
  await startFrom(page, play(emptyProgress(), level(1), ["1.1", "1.2", "1.3", "1.4"]));
  await openLevel(page, 1);
  await expect(page.getByRole("heading", { name: "8 of 12 cells" })).toBeVisible();
  await expect(page.getByText("The next level needs 9.")).toBeVisible();
  await expect(cells(page)).toHaveText("8 of 12 cells");
  await expect(startLevel2(page)).toHaveCount(0);

  // Each hinted step can win its cell back, and no other.
  const replays = page.getByRole("button", { name: /^Replay step / });
  await expect(replays).toHaveText([
    "Replay step 1.1: Calling functions",
    /^Replay step 1\.2: /,
    /^Replay step 1\.3: /,
    /^Replay step 1\.4: /,
  ]);
});

test("recovered: replaying a changed puzzle with no hint wins a cell back and passes", async ({
  page,
}) => {
  await startFrom(page, play(emptyProgress(), level(1), ["1.1", "1.2", "1.3", "1.4"]));
  await openLevel(page, 1);
  await page.getByRole("button", { name: "Replay step 1.1: Calling functions" }).click();
  await expect(page.getByRole("note", { name: "Changed puzzle" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hint (1 cell)" })).toHaveCount(0);

  // The changed puzzle wins the step's cell back: 9 cells, enough to pass.
  await enterBlocks(page, "walk(3);\nturn_right();\nwalk(4);");
  await page.getByRole("button", { name: "Run" }).click();
  await expect(cells(page)).toHaveText("9 of 12 cells");
  await page.getByRole("button", { name: "See how level 1 went" }).click();
  await expect(heading(page)).toHaveText("Level 1: Crash site");
  await expect(page.getByRole("heading", { name: "9 of 12 cells" })).toBeVisible();
  await expect(
    page.getByText("Level 1 earned 9 cells out of 12. The next level is open."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Replay step / })).toHaveCount(0);
  await startLevel2(page).click();
  await expect(heading(page)).toHaveText("for loops and ranges");
});

test("a bonus cell from level 1 is spent to pass level 2", async ({ page }) => {
  const afterOne = play(emptyProgress(), level(1));
  await startFrom(page, play(afterOne, level(2), ["2.1", "2.2", "2.3", "2.4"]));
  await openLevel(page, 2);
  await expect(page.getByRole("heading", { name: "8 of 12 cells" })).toBeVisible();
  await expect(page.getByText("1 cell from your bonus made up the 9.")).toBeVisible();
  await expect(cells(page)).toHaveText("8 of 12 cells");
  await expect(page.getByRole("heading", { name: "New ability: Treads" })).toBeVisible();
});
