import { expect, test, type Page } from "@playwright/test";
import { levelOf } from "../../src/progress";
import { before, fillGaps, GAPS_2_6, startWith, stepAfter, tabTo } from "./helpers";

const solution = "let crate_a = pick_up();\nscan(&crate_a);\nwalk(3);\ngive_to_drone(crate_a);";

const editor = (page: Page) => page.getByRole("textbox", { name: "Your Rust code" });
const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const nextLineButton = (page: Page) => page.getByRole("button", { name: "Next line" });
const currentLine = (page: Page) => page.locator(".cm-run-line");
const map = (page: Page) => page.getByRole("img", { name: /^Map:/ });

async function expectRobot(page: Page, x: number, y: number) {
  const robot = page.getByTestId("robot");
  await expect(robot).toHaveAttribute("data-x", String(x));
  await expect(robot).toHaveAttribute("data-y", String(y));
}

// Opens 4.3 with every step before it in the game solved, so it holds while the steps of
// level 3 are added. How a player goes from one level to the next is the keyboard test below.
async function openStep43(page: Page) {
  await startWith(page, before("4.3"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moves into functions");
}

// The step after 2.6 in the game: 3.1 now, and always the first step of the next level.
function afterLevel2() {
  const next = stepAfter("2.6");
  if (!next) throw new Error("No step after 2.6");
  return {
    next,
    start: (page: Page) => page.getByRole("button", { name: `Start level ${levelOf(next.id)}` }),
  };
}

test("goes from 2.6, through the level screen, to the next level", async ({ page }) => {
  const { next, start } = afterLevel2();
  await startWith(page, before("2.6"));
  await fillGaps(page, GAPS_2_6);
  await runButton(page).click();
  await expect(messages(page)).toContainText("The cache is open", { timeout: 10_000 });
  await page.getByRole("button", { name: "See how level 2 went" }).click();
  await start(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(next.subject);
});

test("opens 4.3 with its starter, link and map", async ({ page }) => {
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

test("solves 2.6, the last step of level 2, and goes on through the level screen, with the keyboard alone", async ({
  page,
}) => {
  await startWith(page, before("2.6"));
  await tabTo(page, page.getByRole("textbox", { name: "Gap 1, line 2" }));
  for (const [index, value] of GAPS_2_6.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    await page.keyboard.type(value);
  }
  await page.keyboard.press("Enter"); // Enter in a gap runs the program
  await expect(messages(page)).toContainText("The cache is open", { timeout: 10_000 });
  await tabTo(page, page.getByRole("button", { name: "See how level 2 went" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Level 2: The dunes");

  // On to the next level the game has.
  const { next, start } = afterLevel2();
  await tabTo(page, start(page), 40);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(next.subject);
});

test("solves 4.3 with the keyboard alone", async ({ page }) => {
  await openStep43(page);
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

// The typed editor itself, moved here from 1.1 when 1.1 became blocks.
const start = { x: 1, y: 3 };

test("says when Ferro does not know something, without calling it an error", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill("trait Rock {}");
  await runButton(page).click();
  await expect(messages(page)).toContainText("Ferro doesn’t know this yet");
  await expect(messages(page)).toContainText(
    "This step does not cover the keyword trait. Ferro cannot tell whether it is right.",
  );
  await expect(messages(page)).not.toContainText("error");
  const underline = page.locator(".cm-unsupported-underline");
  await expect(underline).toHaveText("trait");
  await expect(underline).toHaveCSS("text-decoration-style", "dotted");
  await expect(page.locator(".cm-error-line")).toHaveCount(0);
  await expectRobot(page, start.x, start.y);
});

const slips = [
  {
    source: "# go",
    text: "This step does not cover the character #. In Rust, a comment starts with //.",
    underlined: "#",
  },
];

for (const slip of slips) {
  test(`explains ${slip.source} without calling it an error`, async ({ page }) => {
    await openStep43(page);
    await editor(page).fill(slip.source);
    await runButton(page).click();
    await expect(messages(page).locator("p")).toHaveText(slip.text);
    await expect(messages(page)).not.toContainText("error");
    await expect(page.locator(".cm-unsupported-underline")).toHaveText(slip.underlined);
    await expectRobot(page, start.x, start.y);
  });
}

test("underlines a misspelt command and marks its line", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill("let crate_a = pick_up();\nwalkk(3);");
  await runButton(page).click();
  await expect(messages(page)).toContainText("error[E0425]: cannot find function `walkk`");
  await expect(page.locator(".cm-error-line")).toHaveText("walkk(3);");
  const underline = page.locator(".cm-error-underline");
  await expect(underline).toHaveText("walkk");
  await expect(underline).toHaveCSS("text-decoration-style", "wavy");
  await expect(currentLine(page)).toHaveCount(0);
});

for (const keys of ["Control+Enter", "Meta+Enter"]) {
  test(`runs the code with ${keys}`, async ({ page }) => {
    await openStep43(page);
    await editor(page).fill("walk(1);");
    await editor(page).press(keys);
    await expectRobot(page, start.x + 1, start.y);
    await expect(editor(page).locator(".cm-line")).toHaveCount(1);
  });
}

const farAway = [
  { name: "error", first: "walkk(1);", mark: ".cm-error-underline" },
  { name: "unsupported code", first: "struct Rock;", mark: ".cm-unsupported-underline" },
];

for (const { name, first, mark } of farAway) {
  test(`scrolls the editor to the first ${name} when it is out of view`, async ({ page }) => {
    await openStep43(page);
    // Filling the editor leaves it showing the end of a long program.
    await editor(page).fill([first, ...Array(40).fill("walk(1);")].join("\n"));
    await runButton(page).click();
    await expect(page.locator(mark)).toBeInViewport({ ratio: 1 });

    // Running it again brings it back.
    const scroller = page.locator(".cm-scroller");
    await scroller.evaluate((element) => (element.scrollTop = element.scrollHeight));
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(500);
    await runButton(page).click();
    await expect(page.locator(mark)).toBeInViewport({ ratio: 1 });
    await expect(runButton(page)).toBeInViewport({ ratio: 1 });
  });
}

test("says that there is no ferro for ferro.walk(2); on its line", async ({ page }) => {
  await openStep43(page);
  await editor(page).fill("ferro.walk(2);");
  await runButton(page).click();
  await expect(messages(page).locator(".rust-line")).toHaveText(
    "error[E0425]: cannot find value `ferro` in this scope",
  );
  await expect(page.locator(".cm-error-line")).toHaveText("ferro.walk(2);");
  await expectRobot(page, start.x, start.y);
});
