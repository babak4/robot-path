import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const game = pathToFileURL(resolve("dist/index.html")).href;
const solution = "walk(2);\nturn_left();\nwalk(6);";

const editor = (page: Page) => page.getByRole("textbox", { name: "Your Rust code" });
const messages = (page: Page) => page.getByRole("status");
const runButton = (page: Page) => page.getByRole("button", { name: "Run" });
const nextLineButton = (page: Page) => page.getByRole("button", { name: "Next line" });
const docsLink = (page: Page) => page.getByRole("link", { name: "Read the Rust docs (free)" });
const currentLine = (page: Page) => page.locator(".cm-run-line");

async function expectRobot(page: Page, x: number, y: number, facing: string) {
  const robot = page.getByTestId("robot");
  await expect(robot).toHaveAttribute("data-x", String(x));
  await expect(robot).toHaveAttribute("data-y", String(y));
  await expect(robot).toHaveAttribute("data-facing", facing);
}

async function runCode(page: Page, code: string) {
  await editor(page).fill(code);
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
  await page.goto(game);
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
  await expect(editor(page)).toHaveText("");
  await expectRobot(page, 1, 2, "south");
  await expectNoScroll(page);
});

test("solves the step with Run, then shows one way to write it", async ({ page }) => {
  await runCode(page, solution);
  await expectRobot(page, 7, 4, "east");
  await expect(messages(page)).toContainText("You reached the beacon");
  await expect(messages(page)).toContainText("One way to write it");
  await expect(messages(page).locator("pre")).toHaveText(solution);
  await expect(messages(page)).toContainText("That is the last step built so far.");
  await expect(page.getByRole("button", { name: "Next step" })).toHaveCount(0);
  await expect(editor(page).locator(".cm-line")).toHaveText(solution.split("\n"));
});

const mistakes = [
  {
    name: "a missing semicolon",
    source: "walk(2)\nturn_left();\nwalk(6);",
    title: "error: expected `;`, found `turn_left`",
    plain: "Line 1 needs a semicolon at the end",
    line: "walk(2)",
    underlined: ")",
  },
  {
    name: "a misspelt command",
    source: "walk(2);\nturnleft();\nwalk(6);",
    title: "error[E0425]: cannot find function `turnleft` in this scope",
    plain: "There is no function called turnleft. Did you mean turn_left?",
    line: "turnleft();",
    underlined: "turnleft",
  },
  {
    name: "a missing value",
    source: "walk();\nturn_left();\nwalk(6);",
    title: "error[E0061]: this function takes 1 argument but 0 arguments were supplied",
    plain: "walk needs 1 value in its brackets: tiles. You gave it none.",
    line: "walk();",
    underlined: "walk",
  },
];

for (const mistake of mistakes) {
  test(`shows ${mistake.name} on the right line, and moves nothing`, async ({ page }) => {
    await runCode(page, mistake.source);
    await expect(messages(page)).toContainText(mistake.title);
    await expect(messages(page)).toContainText(mistake.plain);
    await expect(page.locator(".cm-error-line")).toHaveText(mistake.line);
    const underline = page.locator(".cm-error-underline");
    await expect(underline).toHaveText(mistake.underlined);
    await expect(underline).toHaveCSS("text-decoration-style", "wavy");
    expect((await underline.boundingBox())?.width).toBeGreaterThan(5);
    await expectRobot(page, 1, 2, "south");
    await expect(currentLine(page)).toHaveCount(0);
  });
}

test("steps through one line at a time, then starts again", async ({ page }) => {
  await editor(page).fill(solution);
  await nextLineButton(page).click();
  await expectRobot(page, 1, 4, "south");
  await expect(currentLine(page)).toHaveText("walk(2);");
  // A shape beside the line, on the same row, so colour is not the only sign.
  const marker = page.locator(".cm-run-marker").filter({ visible: true });
  const markerBox = await marker.boundingBox();
  const lineBox = await currentLine(page).boundingBox();
  expect(Math.abs((markerBox?.y ?? 0) - (lineBox?.y ?? 99))).toBeLessThan(8);
  await page.waitForTimeout(700);
  await expectRobot(page, 1, 4, "south");
  await expect(messages(page)).toHaveText("");

  await nextLineButton(page).click();
  await expectRobot(page, 1, 4, "east");
  await expect(currentLine(page)).toHaveText("turn_left();");

  await nextLineButton(page).click();
  await expect(currentLine(page)).toHaveText("walk(6);");
  await expectRobot(page, 7, 4, "east");
  await expect(messages(page)).toContainText("You reached the beacon");

  await nextLineButton(page).click();
  await expect(messages(page)).toHaveText("");
  await expect(currentLine(page)).toHaveText("walk(2);");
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
  await editor(page).fill(solution);
  await page.clock.pauseAt(Date.now() + 60_000);
  await runButton(page).click();
  // Part of the way along the last walk, with more than a second left to play.
  await playUntil(page, 3);
  await expectRobot(page, 3, 4, "east");
  await expectNotDone(page);
  await playUntil(page, 7);
  await expect(badge(page)).toBeVisible();

  await editor(page).press("End");
  await page.keyboard.type(" ");
  await expectNotDone(page);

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

test("says when Ferro does not know something, without calling it an error", async ({ page }) => {
  await runCode(page, "struct Rock;");
  await expect(messages(page)).toContainText("Ferro doesn’t know this yet");
  await expect(messages(page)).toContainText(
    "This step does not cover the keyword struct. Ferro cannot tell whether it is right.",
  );
  await expect(messages(page)).not.toContainText("error");
  const underline = page.locator(".cm-unsupported-underline");
  await expect(underline).toHaveText("struct");
  await expect(underline).toHaveCSS("text-decoration-style", "dotted");
  await expect(page.locator(".cm-error-line")).toHaveCount(0);
  await expectRobot(page, 1, 2, "south");
});

const slips = [
  {
    source: "# go",
    text: "This step does not cover the character #. In Rust, a comment starts with //.",
    underlined: "#",
  },
  {
    source: "ferro.walk(2);",
    text: "This step does not cover a dot after a name. Here, you call a function by its name alone, without a dot.",
    underlined: "ferro",
  },
];

for (const slip of slips) {
  test(`explains ${slip.source} without calling it an error`, async ({ page }) => {
    await runCode(page, slip.source);
    await expect(messages(page).locator("p")).toHaveText(slip.text);
    await expect(messages(page)).not.toContainText("error");
    await expect(page.locator(".cm-unsupported-underline")).toHaveText(slip.underlined);
    await expectRobot(page, 1, 2, "south");
  });
}

test("goes back to the start when the code is edited during a run", async ({ page }) => {
  await runCode(page, solution);
  // One tile down lasts one frame, so look on every repaint.
  await page.waitForFunction(
    () => document.querySelector("[data-testid=robot]")?.getAttribute("data-y") === "3",
  );
  await editor(page).press("End");
  await page.keyboard.type(" ");
  await expectRobot(page, 1, 2, "south");
  await expect(currentLine(page)).toHaveCount(0);
  await expect(messages(page)).toHaveText("");
  await page.waitForTimeout(700);
  await expectRobot(page, 1, 2, "south");
});

test("clears an error as soon as the code is edited", async ({ page }) => {
  await runCode(page, "walk();");
  await expect(page.locator(".cm-error-underline")).toHaveCount(1);
  await editor(page).fill("walk(1);");
  await expect(page.locator(".cm-error-underline")).toHaveCount(0);
  await expect(page.locator(".cm-error-line")).toHaveCount(0);
  await expect(messages(page)).toHaveText("");
});

test("still ends at the beacon when Run is pressed twice quickly", async ({ page }) => {
  await editor(page).fill(solution);
  await runButton(page).dblclick();
  await expect(messages(page)).toContainText("You reached the beacon");
  await expectRobot(page, 7, 4, "east");
  await page.waitForTimeout(700);
  await expectRobot(page, 7, 4, "east");
});

test("plays at one speed when Run is pressed again during a run", async ({ page }) => {
  await editor(page).fill(solution);
  await runButton(page).click();
  await page.waitForTimeout(150); // Half way between two moves.
  const pressed = Date.now();
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");
  // Nine moves, 300 ms apart. A second timer would get there much sooner.
  expect(Date.now() - pressed).toBeGreaterThanOrEqual(2600);
});

async function tabTo(page: Page, target: ReturnType<typeof editor>) {
  for (let presses = 0; presses < 10; presses++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("Tab never reached the element");
}

test("can be solved with the keyboard alone", async ({ page }) => {
  await tabTo(page, editor(page));
  await page.keyboard.type("walk(2);\nturn_left();\nwalk(6);");
  await tabTo(page, runButton(page));
  await expect(editor(page).locator(".cm-line")).toHaveText(solution.split("\n"));
  await page.keyboard.press("Enter");
  await expect(messages(page)).toContainText("You reached the beacon");
});

for (const keys of ["Control+Enter", "Meta+Enter"]) {
  test(`runs the code with ${keys}`, async ({ page }) => {
    await editor(page).fill("walk(2);");
    await editor(page).press(keys);
    await expectRobot(page, 1, 4, "south");
    await expect(editor(page).locator(".cm-line")).toHaveCount(1);
  });
}

async function expectControlsInView(page: Page) {
  for (const control of [runButton(page), nextLineButton(page), docsLink(page)]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await expectNoScroll(page);
}

test("keeps the buttons and the link in view with an error showing", async ({ page }) => {
  await runCode(page, "walk(2)\nturnleft();\nwalk();\nwalk(6);\nwalk(1);\nwalk(1);");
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
  const firstLine = page.locator(".cm-error-line").first();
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

const farAway = [
  { name: "error", first: "turnleft();", mark: ".cm-error-underline" },
  { name: "unsupported code", first: "struct Rock;", mark: ".cm-unsupported-underline" },
];

for (const { name, first, mark } of farAway) {
  test(`scrolls the editor to the first ${name} when it is out of view`, async ({ page }) => {
    // Filling the editor leaves it showing the end of a long program.
    await runCode(page, [first, ...Array(40).fill("walk(1);")].join("\n"));
    await expect(page.locator(mark)).toBeInViewport({ ratio: 1 });

    // Running it again brings it back.
    const scroller = page.locator(".cm-scroller");
    await scroller.evaluate((element) => (element.scrollTop = element.scrollHeight));
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(500);
    await runButton(page).click();
    await expect(page.locator(mark)).toBeInViewport({ ratio: 1 });
    await expectControlsInView(page);
  });
}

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
  await editor(page).press("End"); // An edit.
  await page.keyboard.type(" ");
  await expectRobot(page, 1, 2, "south");
  expect(await slides()).not.toContain("1,2");
});

test("slides the robot, unless reduced motion is asked for", async ({ page }) => {
  const mover = page.locator("g.robot-mover");
  await editor(page).fill("walk(1);");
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

  await runCode(page, "turnleft();");
  await expect(messages(page)).toContainText("E0425");
  await runCode(page, "struct Rock;");
  await expect(messages(page)).toContainText("Ferro doesn’t know this yet");
  await editor(page).fill(solution);
  await nextLineButton(page).click();
  await expectRobot(page, 1, 4, "south");
  await runButton(page).click();
  await expect(messages(page)).toContainText("You reached the beacon");

  expect(requests).toEqual([]);
});
