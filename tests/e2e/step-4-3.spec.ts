import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const game = pathToFileURL(resolve("dist/index.html")).href;
const solution11 = "walk(2);\nturn_left();\nwalk(6);";
const solution = "let crate_a = pick_up();\nscan(&crate_a);\nwalk(3);\ngive_to_drone(crate_a);";

const editor = (page: Page) => page.getByRole("textbox", { name: "Your Rust code" });
const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const nextLineButton = (page: Page) => page.getByRole("button", { name: "Next line" });
const nextStepButton = (page: Page) => page.getByRole("button", { name: "Next step" });
const currentLine = (page: Page) => page.locator(".cm-run-line");
const map = (page: Page) => page.getByRole("img", { name: /^Map:/ });

async function expectRobot(page: Page, x: number, y: number) {
  const robot = page.getByTestId("robot");
  await expect(robot).toHaveAttribute("data-x", String(x));
  await expect(robot).toHaveAttribute("data-y", String(y));
}

async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 12; presses++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("Tab never reached the element");
}

// Solves 1.1 and presses Next step, as a player would to reach 4.3.
async function openStep43(page: Page) {
  await page.goto(game);
  await editor(page).fill(solution11);
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
  await nextStepButton(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moves into functions");
}

test("goes from 1.1 to 4.3, with its starter, link and map", async ({ page }) => {
  await openStep43(page);
  await expect(page.getByText("Level 4, step 3")).toBeVisible();
  await expect(page.getByRole("link", { name: "Read the Rust docs (free)" })).toHaveAttribute(
    "href",
    /ownership-and-functions$/,
  );
  await expect(editor(page).locator(".cm-line").first()).toHaveText("let crate_a = pick_up();");
  await expect(map(page)).toHaveAttribute(
    "aria-label",
    "Map: Ferro is at column 2, row 4, facing east. The crate is at column 1, row 4. " +
      "The drone is at column 6, row 4.",
  );
  await expect(page.locator("[data-object=crate]")).toHaveCount(1);
  await expect(page.locator("[data-object=drone]")).toHaveCount(1);
});

test("solves 4.3 and hands the crate to the drone", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill(solution);
  await runButton(page).click();
  await expect(messages(page)).toContainText("The drone has the crate");
  await expect(messages(page)).toContainText("One way to write it");
  await expectRobot(page, 4, 3);
  await expect(page.locator("[data-part=held-crate]")).toHaveCount(1);
  await expect(page.locator("[data-part=carried-crate]")).toHaveCount(0);
  await expect(map(page)).toHaveAttribute("aria-label", /holding the crate/);
});

test("shows the PRD's error for a crate used after it was given away", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill("let crate_a = pick_up();\ngive_to_drone(crate_a);\nscan(&crate_a);");
  await runButton(page).click();
  await expect(messages(page)).toContainText("error[E0382]: borrow of moved value: `crate_a`");
  await expect(messages(page)).toContainText(
    "In plain words: you gave crate_a to the drone on line 2, " +
      "so the robot no longer has it on line 3.",
  );
  await expect(page.locator(".cm-error-line")).toHaveText("scan(&crate_a);");
  await expect(page.locator(".cm-error-underline")).toHaveText("&crate_a");
  await expectRobot(page, 1, 3);
});

test("plays every line with Next line, carrying the crate", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill(solution);
  await nextLineButton(page).click();
  await expect(currentLine(page)).toHaveText("let crate_a = pick_up();");
  await expect(page.locator("[data-part=carried-crate]")).toHaveCount(1);
  await expect(map(page)).toHaveAttribute("aria-label", /Ferro is carrying the crate/);

  await nextLineButton(page).click();
  await expect(currentLine(page)).toHaveText("scan(&crate_a);");
  await expect(page.locator("[data-part=scan-ring]")).toHaveCount(1);

  await nextLineButton(page).click();
  await expect(currentLine(page)).toHaveText("walk(3);");
  await expectRobot(page, 4, 3);
  await expect(page.locator("[data-part=scan-ring]")).toHaveCount(0);

  await nextLineButton(page).click();
  await expect(currentLine(page)).toHaveText("give_to_drone(crate_a);");
  await expect(messages(page)).toContainText("Step complete");
});

test("says what is left when the crate is not handed over", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill("let crate_a = pick_up();\nscan(&crate_a);\ngive_to_drone(crate_a);");
  await runButton(page).click();
  await expect(messages(page)).toContainText(
    "On line 3, there was no drone beside Ferro. Ferro still needs to give the crate to the drone.",
  );
});

test("reaches and solves 4.3 with the keyboard alone", async ({ page }) => {
  await page.goto(game);
  await tabTo(page, editor(page));
  await page.keyboard.type(solution11);
  await page.keyboard.press("Control+Enter");
  await expect(messages(page)).toContainText("You reached the beacon");
  await tabTo(page, nextStepButton(page));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moves into functions");

  await tabTo(page, editor(page));
  await page.keyboard.press("ControlOrMeta+End");
  // The starter already has the first line, and CodeMirror keeps the indent.
  await page.keyboard.type("scan(&crate_a);\nwalk(3);\ngive_to_drone(crate_a);");
  await tabTo(page, runButton(page));
  await page.keyboard.press("Enter");
  await expect(messages(page)).toContainText("The drone has the crate");
});

for (const size of [
  { width: 1280, height: 720 },
  { width: 800, height: 700 },
]) {
  test(`fits the drone and crate on screen at ${size.width} by ${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openStep43(page);
    // A small window is one column that scrolls, so bring the map into view first.
    await map(page).scrollIntoViewIfNeeded();
    for (const thing of ["crate", "drone"]) {
      await expect(page.locator(`[data-object=${thing}]`)).toBeInViewport();
    }
    await page.screenshot({ path: `test-results/step-4-3-${size.width}.png` });
  });
}
