import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { steps } from "../../src/steps";
import { PLAYGROUND_URL } from "../../src/steps/levels";
import { before, codeStep, game, playTerminal, startWith, terminalStep } from "./helpers";
import { codeEditor } from "./keyboard";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const complete = (page: Page) => page.getByRole("heading", { name: "Step complete" });
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const keep = (page: Page, settings: object) =>
  page.addInitScript(
    (text) => localStorage.setItem("robot-path-settings", text),
    JSON.stringify(settings),
  );

const everyId = steps.map((step) => step.id);

// ---- Labels and contrast ----

test.describe("axe finds nothing wrong", () => {
  const check = async (page: Page) => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const found = violations.map(({ id, nodes }) => ({ id, where: nodes.map((n) => n.html) }));
    expect(found).toEqual([]);
  };
  // Things that fade in must have finished, or their colours are measured half way.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("with blocks, and with an error on one", async ({ page }) => {
    await startWith(page, before("1.5"));
    await check(page);
    await page.getByRole("button", { name: /^Add walk/ }).click();
    await page.getByRole("button", { name: /^semicolon, block 1/ }).click();
    await page.getByRole("textbox", { name: "tiles, block 1" }).fill("1");
    await page.getByRole("button", { name: /^Add turn_left/ }).click();
    await run(page);
    await expect(page.locator(".rust-line").first()).toBeVisible();
    await check(page);
  });
  test("with gaps, and with an error in one", async ({ page }) => {
    await startWith(page, before("2.1"));
    await check(page);
    const gaps = page.locator("[data-gap]");
    for (let index = 0; index < (await gaps.count()); index++) await gaps.nth(index).fill("4");
    await run(page);
    await check(page);
  });
  test("when typing: an error, a line being played, and the success card", async ({ page }) => {
    await startWith(page, before("4.3"));
    await check(page);
    await codeEditor(page).fill("walk(true);");
    await run(page);
    await expect(page.locator(".rust-line").first()).toBeVisible();
    await check(page);
    await codeEditor(page).fill('println!("hello");');
    await run(page);
    await expect(page.getByText("Ferro doesn’t know this yet")).toBeVisible();
    await check(page);
    await codeEditor(page).fill(codeStep("4.3").puzzle.solution);
    await page.getByRole("button", { name: "Next line" }).click();
    await expect(page.locator(".cm-run-line")).toBeVisible();
    await check(page);
    await run(page);
    await expect(complete(page)).toBeVisible({ timeout: 30_000 });
    await check(page);
  });
  test("in the panels", async ({ page }) => {
    await startWith(page, before("4.3"));
    for (const name of ["Settings", "Save code", "Hint (1 cell)", "See the real thing"]) {
      const button = page.getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await check(page);
      if (name === "Save code") await button.click();
      else await page.keyboard.press("Escape");
      await expect(button).toHaveAttribute("aria-expanded", "false");
    }
  });
  test("on a level's screen, passed and blocked", async ({ page }) => {
    await startWith(page, before("2.1"));
    await page.getByRole("combobox").selectOption("level-1");
    await page.getByRole("button", { name: "Show one answer" }).click();
    await check(page);
  });
  test("in the terminal, and in the ending", async ({ page }) => {
    await startWith(page, before("7.1"));
    await check(page);
    await page.keyboard.type("cargo nwe signal-home");
    await page.keyboard.press("Enter");
    await check(page);
    await page.reload();
    await playTerminal(page, terminalStep("7.1"));
    await check(page);
    await startWith(page, everyId);
    await expect(heading(page)).toHaveText("Signal home");
    await page.locator("summary").first().click();
    await check(page);
  });
});

// ---- Text size ----

test("text can be 100%, 125% or 150%, and the choice is kept", async ({ page }) => {
  await page.goto(game);
  const size = () =>
    heading(page).evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  expect(await size()).toBe(25);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "125%" }).check();
  expect(await size()).toBeCloseTo(31.25);
  await page.getByRole("radio", { name: "150%" }).check();
  expect(await size()).toBe(37.5);
  await page.reload();
  expect(await size()).toBe(37.5);
  // It is not part of the progress.
  expect(await page.evaluate(() => localStorage.getItem("robot-path-progress"))).not.toContain(
    "150",
  );
});

for (const { textSize, width, height } of [
  { textSize: 100, width: 1280, height: 720 },
  { textSize: 150, width: 1280, height: 720 },
  { textSize: 100, width: 1920, height: 1080 },
])
  test(`nothing is cut off at ${textSize}%, ${width} by ${height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await keep(page, { sound: false, textSize });
    for (const id of [...everyId, "level-1", "ending"]) {
      await startWith(page, everyId);
      await page.getByRole("combobox").selectOption(id);
      const wrong = await page.evaluate(() => {
        const found: string[] = [];
        const page = document.documentElement;
        if (page.scrollWidth > innerWidth || page.scrollHeight > innerHeight)
          found.push("the page");
        const say = (element: Element) => (element.textContent || element.className).slice(0, 40);
        // What is always on screen is whole, and inside the window.
        for (const element of document.querySelectorAll(
          ".header h1, .header a, .header button, .header select, .cells, .controls > button, .map p, .terminal-side > p, .map-view",
        )) {
          const { left, right, top, bottom } = element.getBoundingClientRect();
          const outside = left < 0 || top < 0 || right > innerWidth || bottom > innerHeight;
          if (outside || element.scrollWidth > element.clientWidth + 1) found.push(say(element));
        }
        // What scrolls does so only up and down.
        for (const element of document.querySelectorAll(".code-content, .level-body, .card")) {
          if (element.closest(".gaps, .editor")) continue;
          if (element.scrollWidth > element.clientWidth + 1)
            found.push(`sideways: ${say(element)}`);
        }
        // No button cuts its own words.
        for (const button of document.querySelectorAll("button")) {
          if (button.scrollHeight > button.clientHeight + 1) found.push(`button: ${say(button)}`);
        }
        return found;
      });
      expect(wrong, id).toEqual([]);
    }
  });

// ---- Motion ----

test("with reduced motion, Ferro jumps and nothing moves by itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startWith(page, before("4.3"));
  await codeEditor(page).fill(codeStep("4.3").puzzle.solution);
  await run(page);
  await expect(page.locator(".robot-mover.sliding")).toBeVisible();
  for (let look = 0; look < 10; look++) {
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await page.waitForTimeout(150);
  }
  await expect(complete(page)).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

// ---- Sound ----

test("sounds are off until switched on, and the choice is kept", async ({ page }) => {
  // Counts the notes in place of playing them.
  await page.addInitScript(() => {
    const notes: number[] = [];
    Object.assign(window, { notes });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      notes.push(this.frequency.value);
      start.call(this, when);
    };
  });
  const notes = () => page.evaluate(() => (window as unknown as { notes: number[] }).notes.length);
  await startWith(page, before("4.3"));
  await codeEditor(page).fill("walk(true);");
  await run(page);
  await expect(page.locator(".rust-line").first()).toBeVisible();
  expect(await notes()).toBe(0);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("checkbox", { name: "Sound effects" }).check();
  await expect.poll(notes).toBe(2); // a short answer to the click
  await run(page);
  await expect.poll(notes).toBe(4); // the error
  await codeEditor(page).fill(codeStep("4.3").puzzle.solution);
  await run(page);
  await expect(complete(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(notes).toBeGreaterThan(8); // steps, turns and the success
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("checkbox", { name: "Sound effects" })).toBeChecked();
});

// ---- See the real thing ----

test("copies the program for the Playground, with a link to it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await startWith(page, before("4.3"));
  await codeEditor(page).fill("walk(2);");
  await page.getByRole("button", { name: "See the real thing" }).click();
  const panel = page.getByRole("dialog", { name: "See the real thing" });
  await expect(panel).toContainText("Copied. Paste it into the Rust Playground.");
  await expect(panel.getByRole("link")).toHaveAttribute("href", PLAYGROUND_URL);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("fn main() {\nwalk(2);\n}");
  expect(copied).toContain("fn walk(tiles: u32) {");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "See the real thing" })).toBeFocused();
});

test("shows the program when the browser will not copy", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await startWith(page, before("4.3"));
  await page.getByRole("button", { name: "See the real thing" }).click();
  const text = page.getByRole("textbox", { name: "Your program" });
  await expect(text).toBeFocused();
  await expect(text).toHaveValue(/fn main\(\) \{/);
  // The save code says so as well.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save code" }).click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText("Select the code and copy it yourself.")).toBeVisible();
});

test("asks for an empty gap to be filled before it copies", async ({ page }) => {
  await startWith(page, before("2.1"));
  await page.getByRole("button", { name: "See the real thing" }).click();
  await expect(page.getByRole("alert")).toHaveText(/^Fill gap 1/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// ---- A save that cannot be read ----

test("says that an old save cannot be read, and copies it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(game);
  await expect(page.getByRole("alert", { name: "Old save" })).toHaveCount(0);
  const newer = JSON.stringify({ version: 2, steps: {}, levels: {}, bonus: 3 });
  await page.evaluate((text) => localStorage.setItem("robot-path-progress", text), newer);
  await page.reload();
  const notice = page.getByRole("alert", { name: "Old save" });
  await expect(notice).toContainText("The game could not read your saved progress");
  await notice.getByRole("button", { name: "Copy the old save" }).click();
  await expect(notice).toContainText("Copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(newer);
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});

// ---- The picture ----

test("the ship lifts off with Ferro on board", async ({ page }) => {
  test.setTimeout(60_000);
  await startWith(page, before("6.6"));
  await codeEditor(page).fill(codeStep("6.6").puzzle.solution);
  await expect(page.locator(".ship.launched")).toHaveCount(0);
  const height = async () => (await page.locator(".ship").boundingBox())?.y ?? NaN;
  const onGround = await height();
  await run(page);
  await expect(complete(page)).toBeVisible({ timeout: 40_000 });
  await expect(page.locator(".ship.launched")).toHaveCount(1);
  await expect.poll(height).toBeLessThan(onGround - 80);
  await expect(page.getByTestId("robot")).toBeHidden();
  await expect(page.getByRole("img", { name: /the Wren is in the air/ })).toBeVisible();
});

test("the focus moves to the new heading when a button changes the screen", async ({ page }) => {
  await startWith(page, before("4.3"));
  await codeEditor(page).fill(codeStep("4.3").puzzle.solution);
  await run(page);
  await page.getByRole("button", { name: "Next step" }).click({ timeout: 30_000 });
  await expect(heading(page)).toBeFocused();
});

// ---- Panels, and where the focus goes ----

test("only one panel is open at a time, and an edit closes it", async ({ page }) => {
  await startWith(page, before("4.3"));
  const hint = page.getByRole("dialog", { name: "Use the hint?" });
  const real = page.getByRole("dialog", { name: "See the real thing" });
  await page.getByRole("button", { name: "Hint (1 cell)" }).click();
  await expect(hint).toBeVisible();
  await page.getByRole("button", { name: "See the real thing" }).click();
  await expect(real).toBeVisible();
  await expect(hint).toHaveCount(0);
  await codeEditor(page).focus(); // the panel lies over the middle of it
  await page.keyboard.type("walk(1);");
  await expect(real).toHaveCount(0);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Save code" }).click();
  await expect(page.getByRole("group", { name: "Save code" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Settings" })).toHaveCount(0);
});

test("the focus follows what a button opened, when the button goes", async ({ page }) => {
  await startWith(page, before("4.3"));
  await page.getByRole("button", { name: "Hint (1 cell)" }).click();
  await page.getByRole("button", { name: "Use the hint" }).click();
  await expect(page.getByRole("note", { name: "Hint" })).toBeFocused();
  // Not when the page opens with the hint already there.
  await page.reload();
  await expect(page.getByRole("note", { name: "Hint" })).toBeVisible();
  await expect(page.getByRole("note", { name: "Hint" })).not.toBeFocused();
  await page.getByRole("combobox").selectOption("level-1");
  await page.getByRole("button", { name: "Show one answer" }).click();
  await expect(page.getByRole("heading", { name: "One answer" })).toBeFocused();
});

for (const textSize of [100, 150]) {
  test(`the old save's card leaves the prompt and the hint clear at ${textSize}%`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", { value: undefined }),
    );
    await keep(page, { sound: false, textSize });
    await page.goto(game);
    await page.evaluate(() => localStorage.setItem("robot-path-progress", "junk"));
    await page.reload();
    const notice = page.getByRole("alert", { name: "Old save" });
    const prompt = page.getByRole("textbox", { name: /^Command/ });
    await notice.getByRole("button", { name: "Copy the old save" }).click();
    await expect(notice.getByRole("textbox")).toBeFocused();
    // These fail if the card is in the way.
    await page.getByRole("button", { name: "Hint (free)" }).click();
    await prompt.click();
    // The card does not take the focus back while the player goes on.
    await playTerminal(page, terminalStep("0"));
    await expect(notice.getByRole("textbox")).not.toBeFocused();
    await notice.getByRole("button", { name: "Close" }).click();
    await expect(prompt).toBeFocused();
  });
}
