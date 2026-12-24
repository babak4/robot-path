import { expect, test, type Page } from "@playwright/test";
import { blockHandle, enterBlocks, game, tabTo, startWith } from "./helpers";

const solution = "walk(2);\nturn_left();\nwalk(6);";

const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const nextLineButton = (page: Page) => page.getByRole("button", { name: "Next line" });
const docsLink = (page: Page) => page.getByRole("link", { name: "Read the Rust docs (free)" });
const currentBlock = (page: Page) => blockHandle(page, ".block-running");
const errorBlock = (page: Page) => blockHandle(page, ".block-error");
const semicolon = (page: Page, block: number) =>
  page.getByRole("button", { name: `semicolon, block ${block}` });

async function expectRobot(page: Page, x: number, y: number, facing: string) {
  const robot = page.getByTestId("robot");
  await expect(robot).toHaveAttribute("data-x", String(x));
  await expect(robot).toHaveAttribute("data-y", String(y));
  await expect(robot).toHaveAttribute("data-facing", facing);
}

async function runCode(page: Page, code: string) {
  await enterBlocks(page, code);
  await runButton(page).click();
}

async function expectNoScroll(page: Page) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(size).toEqual({ width: 1280, height: 720 });
}

test.beforeEach(async ({ page }) => {
  await startWith(page, []);
});

test("shows step 1.1 with its goal, briefing and documentation link", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calling functions");
  await expect(docsLink(page)).toHaveAttribute(
    "href",
    "https://doc.rust-lang.org/book/ch03-03-how-functions-work.html",
  );
  await expect(page.getByText("Level 1, step 1")).toBeVisible();
  await expect(page.getByText("Walk along the path to the beacon.")).toBeVisible();
  await expect(page.getByText("Coming from Python")).toBeVisible();
  await expect(page.getByText("Add a block from above to start.")).toBeVisible();
  await expectRobot(page, 1, 2, "south");
  await expectNoScroll(page);
});

test("solves the step with Run, then shows one way to write it", async ({ page }) => {
  await runCode(page, solution);
  await expectRobot(page, 7, 4, "east");
  await expect(messages(page)).toContainText("You reached the beacon");
  await expect(messages(page)).toContainText("One way to write it");
  await expect(messages(page).locator("pre")).toHaveText(solution);
  await expect(page.getByRole("button", { name: "Next step" })).toBeVisible();
  await expect(page.locator(".block")).toHaveCount(3);
});

const mistakes = [
  {
    name: "a missing semicolon",
    source: "walk(2)\nturn_left();\nwalk(6);",
    title: "error: expected `;`, found `turn_left`",
    plain: "line 1 needs a semicolon at the end",
    line: "Block 1: walk(2)",
  },
  {
    name: "a second missing semicolon",
    source: "walk(2);\nturn_left()\nwalk(6);",
    title: "error: expected `;`, found `walk`",
    plain: "line 2 needs a semicolon at the end",
    line: "Block 2: turn_left()",
  },
  {
    name: "a missing value",
    source: "walk();\nturn_left();\nwalk(6);",
    title: "error[E0061]: this function takes 1 argument but 0 arguments were supplied",
    plain: "walk needs 1 value in its brackets: tiles. You gave it none.",
    line: "Block 1: walk(▢);",
  },
];

for (const mistake of mistakes) {
  test(`shows ${mistake.name} on the right line, and moves nothing`, async ({ page }) => {
    await runCode(page, mistake.source);
    await expect(messages(page)).toContainText(mistake.title);
    await expect(messages(page)).toContainText(mistake.plain);
    await expect(errorBlock(page)).toHaveAttribute("aria-label", `${mistake.line}, has an error`);
    // A sign and words, not only colour.
    await expect(page.locator(".block-error .block-flag")).toHaveText("⚠ Error here");
    const underline = page.locator(".block-error .block-code");
    await expect(underline).toHaveCSS("text-decoration-style", "wavy");
    await expectRobot(page, 1, 2, "south");
    await expect(currentBlock(page)).toHaveCount(0);
  });
}

test("steps through one line at a time, then starts again", async ({ page }) => {
  await enterBlocks(page, solution);
  await nextLineButton(page).click();
  await expectRobot(page, 1, 4, "south");
  await expect(currentBlock(page)).toHaveAttribute("aria-label", "Block 1: walk(2);");
  // A shape beside the block, so colour is not the only sign.
  await expect(currentBlock(page)).toHaveText("▸");
  await page.waitForTimeout(700);
  await expectRobot(page, 1, 4, "south");
  await expect(messages(page)).toHaveText("");

  await nextLineButton(page).click();
  await expectRobot(page, 1, 4, "east");
  await expect(currentBlock(page)).toHaveAttribute("aria-label", "Block 2: turn_left();");

  await nextLineButton(page).click();
  await expect(currentBlock(page)).toHaveAttribute("aria-label", "Block 3: walk(6);");
  await expectRobot(page, 7, 4, "east");
  await expect(messages(page)).toContainText("You reached the beacon");

  await nextLineButton(page).click();
  await expect(messages(page)).toHaveText("");
  await expect(currentBlock(page)).toHaveAttribute("aria-label", "Block 1: walk(2);");
  await expectRobot(page, 1, 4, "south");
});

const goalLine = (page: Page) => page.getByRole("region", { name: "Map" }).locator("p");
const badge = (page: Page) => page.locator("[data-part=reached-badge]");
const goalText = "Walk along the path to the beacon.";

async function expectNotDone(page: Page) {
  await expect(badge(page)).toHaveCount(0);
  await expect(goalLine(page)).toHaveText(goalText);
  await expect(page.getByRole("heading", { name: "Step complete" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /Ferro has reached the beacon/ })).toHaveCount(0);
}

test("shows success on the map, the goal line and a card", async ({ page }) => {
  await runCode(page, solution);
  await expect(page.getByRole("heading", { name: "Step complete" })).toBeVisible();
  await expect(messages(page)).toContainText("Step complete");
  await expect(badge(page)).toBeVisible();
  await expect(page.getByRole("img", { name: /Ferro has reached the beacon\.$/ })).toBeVisible();
  await expect(goalLine(page)).toHaveText(`Done: ${goalText}`);
  await expect(goalLine(page).locator("svg[aria-hidden=true]")).toBeVisible();
});

// Moves a stopped clock on, a little at a time, until the robot is in the column.
async function playUntil(page: Page, x: number) {
  const robot = page.getByTestId("robot");
  await expect(async () => {
    await page.clock.runFor(50);
    expect(await robot.getAttribute("data-x")).toBe(String(x));
  }).toPass({ intervals: [0] });
}

test("shows no success before the end of playback, and clears it on an edit", async ({ page }) => {
  // The page is read while its clock stands still, so a busy machine cannot miss a frame.
  await page.clock.install();
  await page.goto(game);
  await enterBlocks(page, solution);
  await page.clock.pauseAt(Date.now() + 60_000);
  await runButton(page).click();
  // Part of the way along the last walk, with more than a second left to play.
  await playUntil(page, 3);
  await expectRobot(page, 3, 4, "east");
  await expectNotDone(page);
  await playUntil(page, 7);
  await expect(badge(page)).toBeVisible();

  await semicolon(page, 3).click(); // an edit
  await expectNotDone(page);

  await semicolon(page, 3).click();
  await runButton(page).click();
  await playUntil(page, 7);
  await expect(badge(page)).toBeVisible();
  await runButton(page).click(); // A new run starts with nothing done.
  await expectNotDone(page);
});

test("shows no success when the robot misses the beacon", async ({ page }) => {
  await runCode(page, "walk(2);");
  await expect(messages(page)).toContainText("Not there yet");
  await expectNotDone(page);
});

test("holds the badge until the robot arrives, and pops it only with motion", async ({ page }) => {
  await runCode(page, solution);
  const pop = badge(page).locator(".reached-pop");
  await expect(pop).toHaveCSS("animation-name", "reached-pop");
  await expect(pop).toHaveCSS("animation-delay", "0.25s"); // the length of the slide
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pop).toHaveCSS("animation-name", "none");
});

test("says what happened when the robot misses the beacon", async ({ page }) => {
  await runCode(page, "walk(2);");
  await expect(messages(page)).toContainText("Not there yet");
  await expect(messages(page).locator("p")).toHaveText(
    "Ferro followed every line. The beacon is 6 tiles away.",
  );
  await expectRobot(page, 1, 4, "south");
});

test("goes back to the start when the code is edited during a run", async ({ page }) => {
  await runCode(page, solution);
  // One tile down lasts one frame, so look on every repaint.
  await page.waitForFunction(
    () => document.querySelector("[data-testid=robot]")?.getAttribute("data-y") === "3",
  );
  await semicolon(page, 3).click();
  await expectRobot(page, 1, 2, "south");
  await expect(currentBlock(page)).toHaveCount(0);
  await expect(messages(page)).toHaveText("");
  await page.waitForTimeout(700);
  await expectRobot(page, 1, 2, "south");
});

test("clears an error as soon as the code is edited", async ({ page }) => {
  await runCode(page, "walk();");
  await expect(page.locator(".block-error")).toHaveCount(1);
  await page.getByRole("textbox", { name: "tiles, block 1" }).fill("1");
  await expect(page.locator(".block-error")).toHaveCount(0);
  await expect(messages(page)).toHaveText("");
});

test("still ends at the beacon when Run is pressed twice quickly", async ({ page }) => {
  await enterBlocks(page, solution);
  await runButton(page).dblclick();
  await expect(messages(page)).toContainText("You reached the beacon");
  await expectRobot(page, 7, 4, "east");
  await page.waitForTimeout(700);
  await expectRobot(page, 7, 4, "east");
});

test("plays at one speed when Run is pressed again during a run", async ({ page }) => {
  await enterBlocks(page, solution);
  await runButton(page).click();
  await page.waitForTimeout(150); // Half way between two moves.
  const pressed = Date.now();
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
  // Nine moves, 300 ms apart. A second timer would get there much sooner.
  expect(Date.now() - pressed).toBeGreaterThanOrEqual(2600);
});

test("can be solved with the keyboard alone", async ({ page }) => {
  const add = (block: string) => page.getByRole("button", { name: `Add ${block}`, exact: true });
  await tabTo(page, add("walk(▢);"));
  await page.keyboard.press("Enter"); // the focus stays in the palette
  await page.keyboard.press("Tab");
  await expect(add("turn_left();")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(page.locator(".block")).toHaveCount(3);
  await tabTo(page, page.getByRole("textbox", { name: "tiles, block 1" }), 30);
  await page.keyboard.type("2");
  await tabTo(page, page.getByRole("textbox", { name: "tiles, block 3" }));
  await page.keyboard.type("6");
  await page.keyboard.press("Enter"); // Enter in a slot runs the program
  await expect(messages(page)).toContainText("You reached the beacon");
});

async function expectControlsInView(page: Page) {
  for (const control of [runButton(page), nextLineButton(page), docsLink(page)]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await expectNoScroll(page);
}

test("keeps the buttons and the link in view with an error showing", async ({ page }) => {
  await runCode(page, "walk(2)\nturn_left();\nwalk();\nwalk(6);\nwalk(1);\nwalk(1);");
  await expect(messages(page)).toContainText("error:");
  await expect(
    messages(page)
      .getByText(/^error/)
      .first(),
  ).toBeInViewport();
  await expectControlsInView(page);
});

test("keeps the first error's line and the start of a long list in view", async ({ page }) => {
  await runCode(page, Array(10).fill("walk(1)").join("\n"));
  const list = messages(page).getByRole("group", { name: "Errors" });
  const titles = list.locator(".rust-line");
  const firstLine = page.locator(".block-error").first();
  await expect(page.locator(".message-error .rust-line")).toHaveCount(9);
  await expect(firstLine).toBeInViewport({ ratio: 1 });
  await expect(titles.first()).toBeInViewport({ ratio: 1 });
  await expect(list.locator("p").nth(1)).toBeInViewport({ ratio: 1 });
  await expect(titles.last()).not.toBeInViewport();
  await expectControlsInView(page);

  // The list scrolls inside its own card, and the keyboard can reach it.
  // It comes just before the Run button.
  await page.keyboard.press("Shift+Tab");
  await expect(list).toBeFocused();
  await expect(list).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("End");
  await expect(list.locator("p").last()).toBeInViewport({ ratio: 1 });
  await expect(firstLine).toBeInViewport({ ratio: 1 });
  await expectControlsInView(page);
});

test("keeps the buttons and the link in view with the solution showing", async ({ page }) => {
  await runCode(page, solution);
  await expect(messages(page)).toContainText("You reached the beacon");
  await expect(messages(page).locator("pre")).toBeInViewport({ ratio: 1 });
  await expectControlsInView(page);
});

test("never slides the robot back to its start", async ({ page }) => {
  // Note where the robot is heading whenever a move starts a slide. This looks as soon as
  // the page changes: a transitionrun event can arrive after the next change, and mislead.
  await page.locator("g.robot-mover").evaluate((mover) => {
    const slides: string[] = [];
    new MutationObserver(() => {
      // Asking for the animations applies the new styles first.
      if (mover.getAnimations().length === 0) return;
      const robot = mover.querySelector("[data-testid=robot]");
      slides.push(`${robot?.getAttribute("data-x")},${robot?.getAttribute("data-y")}`);
    }).observe(mover, { attributeFilter: ["style"] });
    Object.assign(window, { slides });
  });
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  const success = () => expect(messages(page)).toContainText("You reached the beacon");

  await runCode(page, solution);
  await success();
  // Playing slides it, the last move included.
  expect(await slides()).toEqual(expect.arrayContaining(["1,3", "7,4"]));

  await runButton(page).click(); // A rerun.
  await success();
  await nextLineButton(page).click(); // A restart, one line at a time.
  await expectRobot(page, 1, 4, "south");
  await runButton(page).click();
  await success();
  await semicolon(page, 3).click(); // An edit.
  await expectRobot(page, 1, 2, "south");
  expect(await slides()).not.toContain("1,2");
});

test("slides the robot, unless reduced motion is asked for", async ({ page }) => {
  const mover = page.locator("g.robot-mover");
  await enterBlocks(page, "walk(1);");
  await runButton(page).click();
  await expectRobot(page, 1, 3, "south");
  await expect(mover).toHaveCSS("transition-property", "transform");
  await expect(mover).toHaveCSS("transition-duration", "0.25s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(mover).toHaveCSS("transition-duration", "0s");
});

test("loads both bundled fonts", async ({ page }) => {
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      nunito: document.fonts.check("16px Nunito"),
      firaCode: document.fonts.check("16px 'Fira Code'"),
      // check() is also true for a family nobody declared, so count the faces.
      declared: [...document.fonts].map((face) => `${face.family} ${face.weight}`).sort(),
      loaded: [...document.fonts].filter((face) => face.status === "loaded").length,
    };
  });
  expect(fonts.nunito).toBe(true);
  expect(fonts.firaCode).toBe(true);
  expect(fonts.declared).toEqual(["Fira Code 400", "Fira Code 700", "Nunito 400", "Nunito 700"]);
  expect(fonts.loaded).toBeGreaterThanOrEqual(3);
});

test("makes no network requests during a whole game", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (!/^(file|data):/.test(request.url())) requests.push(request.url());
  });
  await page.reload();

  await runCode(page, "walk();");
  await expect(messages(page)).toContainText("E0061");
  await enterBlocks(page, solution);
  await nextLineButton(page).click();
  await expectRobot(page, 1, 4, "south");
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");

  expect(requests).toEqual([]);
});
