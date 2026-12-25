import { expect, test } from "@playwright/test";
import { before, startWith } from "./helpers";
import { codeEditor } from "./keyboard";

// A run is worked out in full before it is shown, so an endless one must stop by itself.
for (const source of ["loop {\n  turn_left();\n}", "loop {\n}", "while true {\n  walk(1);\n}"]) {
  test(`does not freeze the page: ${source.replace(/\s+/g, " ")}`, async ({ page }) => {
    await page.clock.install();
    await startWith(page, before("4.3"));
    await codeEditor(page).fill(source);
    const started = Date.now();
    await page.getByRole("button", { name: "Run", exact: true }).click();
    // The page still answers, and the program can be changed while it plays.
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("group", { name: "Settings" })).toBeVisible();
    expect(Date.now() - started).toBeLessThan(3_000);
    // 1,000 ticks at 300 ms each.
    const told = page.getByRole("heading", { name: "Not there yet" });
    for (let turn = 0; turn < 10 && !(await told.isVisible()); turn++) {
      await page.clock.runFor(60_000);
    }
    await expect(page.getByRole("status")).toContainText("1,000");
  });
}
