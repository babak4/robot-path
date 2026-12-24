import { expect, test, type Page } from "@playwright/test";
import { before, CARGO_TOML, game, playTerminal, startWith, terminalStep } from "./helpers";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const prompt = (page: Page) => page.getByRole("textbox", { name: /^Command/ });
const output = (page: Page) => page.getByRole("log", { name: "Terminal output" });
const goTo = (page: Page) => page.getByRole("combobox", { name: "Go to step" });

async function type(page: Page, line: string) {
  await prompt(page).fill(line);
  await prompt(page).press("Enter");
}

test("a new player starts at level 0, and finishes it with the keyboard alone", async ({
  page,
}) => {
  await page.goto(game);
  await expect(heading(page)).toHaveText("Compiling and running");
  await expect(page.getByText("Level 0", { exact: true })).toBeVisible();
  await expect(page.getByTestId("cells")).toHaveCount(0);
  await playTerminal(page, terminalStep("0"));
  await expect(page.getByText("Now on your own computer")).toBeVisible();

  const next = page.getByRole("button", { name: "Next step" });
  for (let tabs = 0; tabs < 6; tabs++) {
    if (await next.evaluate((button) => button === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("Calling functions");
  await page.reload();
  await expect(heading(page)).toHaveText("Calling functions");
});

test("answers wrong, early and pasted commands", async ({ page }) => {
  await page.goto(game);
  await type(page, "cargo build");
  await expect(output(page)).toContainText("Not yet. First: Is the installer there?");
  await type(page, "  rustup   --version ");
  await expect(page.getByRole("heading", { name: "Task 2 of 8" })).toBeVisible();
  await type(page, "cargo biuld");
  await expect(output(page)).toContainText("Did you mean cargo build?");
  await type(page, "<b>sudo</b> dance");
  await expect(output(page)).toContainText("does not know that command");
  await expect(output(page)).toContainText("<b>sudo</b> dance");

  await prompt(page).press("ArrowUp");
  await expect(prompt(page)).toHaveValue("<b>sudo</b> dance");
  await prompt(page).press("ArrowUp");
  await expect(prompt(page)).toHaveValue("cargo biuld");
  await prompt(page).press("ArrowDown");
  await prompt(page).press("ArrowDown");
  await expect(prompt(page)).toHaveValue("");

  await expect(prompt(page)).toHaveAttribute("autocorrect", "off");

  await type(page, "clear");
  await expect(output(page).locator("p")).toHaveCount(0);
});

test("the hint is free, and Down brings back a half-typed line", async ({ page }) => {
  await page.goto(game);
  await page.getByRole("button", { name: "Hint (free)" }).click();
  await expect(page.getByRole("note", { name: "Hint" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hint (free)" })).toHaveCount(0);
  await prompt(page).fill("cargo n");
  await prompt(page).press("ArrowUp"); // no history yet
  await expect(prompt(page)).toHaveValue("cargo n");
  await type(page, "help");
  await prompt(page).fill("rustup --v");
  await prompt(page).press("ArrowUp");
  await expect(prompt(page)).toHaveValue("help");
  await prompt(page).press("ArrowDown");
  await expect(prompt(page)).toHaveValue("rustup --v");
});

test("the list of steps keeps the focus, whatever it opens", async ({ page }) => {
  await startWith(page, ["1.1"]);
  await goTo(page).focus();
  await goTo(page).selectOption("1.1");
  await expect(heading(page)).toHaveText("Calling functions");
  await expect(goTo(page)).toBeFocused();
  await goTo(page).selectOption("0");
  await expect(heading(page)).toHaveText("Compiling and running");
  await expect(goTo(page)).toBeFocused();
});

test("shows the task above the terminal in a small window", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(game);
  const task = await page.getByRole("heading", { name: "Task 1 of 8" }).boundingBox();
  const terminal = await prompt(page).boundingBox();
  expect(task?.y ?? Infinity).toBeLessThan(terminal?.y ?? 0);
});

test("keeps the newest line in view, and the page still, however much is typed", async ({
  page,
}) => {
  await page.goto(game);
  for (let count = 0; count < 12; count++) await type(page, "help");
  await type(page, "x".repeat(5000));
  await expect(output(page).locator("p").last()).toBeInViewport();
  const size = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.scrollHeight,
  ]);
  expect(size).toEqual([1280, 720]);
});

test("7.1 says what to change in Cargo.toml, and shows what was saved", async ({ page }) => {
  await startWith(page, before("7.1"));
  await expect(heading(page)).toHaveText("Cargo.toml");
  await type(page, "cargo new signal-home");
  await type(page, "cd signal-home");
  const form = page.getByRole("form", { name: "Cargo.toml" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("Look at name.");
  await expect(form.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await expect(form.getByRole("button", { name: "Save" })).toBeInViewport({ ratio: 1 });
  for (const [index, name] of ["name", "version", "description", "license"].entries()) {
    const value = index === 0 ? '"launch"' : (CARGO_TOML[index] ?? "");
    await form.getByRole("textbox", { name, exact: true }).fill(value);
  }
  await form.getByRole("button", { name: "Save" }).click();
  await expect(prompt(page)).toBeFocused();
  await type(page, "cargo add rand");
  const shown = page.getByRole("region", { name: "Cargo.toml" });
  await expect(shown).toContainText('name = "launch"');
  await expect(shown).toContainText('rand = "0.10.5"');
  await type(page, "cargo check");
  await expect(output(page)).toContainText("Checking launch v0.1.0");
});

test("level 7 leads to the ending, which a reload keeps", async ({ page }) => {
  test.setTimeout(60_000);
  await startWith(page, before("7.1"));
  for (const id of ["7.1", "7.2", "7.3", "7.4"]) {
    await expect(heading(page)).toHaveText(terminalStep(id).subject);
    await playTerminal(page, terminalStep(id));
    if (id !== "7.4") await page.getByRole("button", { name: "Next step" }).click();
  }
  await page.getByRole("button", { name: "Hear the replies" }).click();
  await expect(heading(page)).toHaveText("Signal home");
  await expect(page.getByText("Signal received. Going home.")).toBeVisible();
  await expect(page.locator(".crew-logs blockquote")).toHaveCount(6);
  await page.reload();
  await expect(heading(page)).toHaveText("Signal home");
  await goTo(page).selectOption({ label: "Step 7.2, done" });
  await expect(heading(page)).toHaveText("Debug and release builds");
  await goTo(page).selectOption({ label: "The ending" });
  await expect(heading(page)).toHaveText("Signal home");
});

test("a save from before level 0 carries on where it was", async ({ page }) => {
  const done = { solved: true, hintUsed: false, wonBack: false };
  await page.goto(game);
  await page.evaluate(
    (text) => localStorage.setItem("robot-path-progress", text),
    JSON.stringify({ version: 1, steps: { "1.1": done }, bonus: 0, levels: {} }),
  );
  await page.reload();
  await expect(heading(page)).toHaveText("Variables with let");
  await expect(goTo(page).locator("option")).toHaveText([
    "Step 0, done",
    "Step 1.1, done",
    "Step 1.2",
  ]);
});
