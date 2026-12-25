import { expect, type Locator, type Page } from "@playwright/test";
import { fromSource, valuesFrom, type BlockNode, type BlockTemplate } from "../../src/blocks";
import type { CodeStep } from "../../src/steps";

// Enters programs with the keyboard alone: Tab, arrows, Enter, Space and typing.

// Tab, or Shift+Tab when the target comes earlier in the page, until the focus is there.
export async function focusOn(page: Page, target: Locator, most = 150) {
  // On a Mac, Safari goes to buttons and links with Option+Tab, unless a setting is on.
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  const option = webkit && process.platform === "darwin" ? "Alt+" : "";
  for (let presses = 0; presses < most; presses++) {
    const way = await target.evaluate((element) => {
      const from = document.activeElement;
      if (from === element) return "there";
      if (!from || from === document.body) return "Tab";
      const earlier = from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING;
      return earlier ? "Shift+Tab" : "Tab";
    });
    if (way === "there") return;
    await page.keyboard.press(`${option}${way}`);
  }
  throw new Error(`Tab never reached ${String(target)}`);
}

export async function pressButton(page: Page, name: string | RegExp) {
  await focusOn(page, page.getByRole("button", { name }).first());
  await page.keyboard.press("Enter");
}

const label = (template: BlockTemplate) =>
  template.parts
    .map((part) => (part.kind === "slot" ? "▢" : part.kind === "body" ? " … " : part.text))
    .join("");

async function typeBlocks(page: Page, templates: BlockTemplate[], source: string) {
  const nodes = fromSource(source, templates);
  if (!nodes) throw new Error(`The blocks cannot make:\n${source}`);
  const handle = (number: number) =>
    page.locator(`li.block[data-block-number="${number}"] [data-handle]`).first();

  // Take away what is there.
  let left = await page.locator(".block").count();
  if (left > 0) await focusOn(page, page.locator('[data-handle][tabindex="0"]'));
  while (left > 0) {
    await page.keyboard.press("Delete");
    left = await page.locator(".block").count();
  }

  let count = 0;
  const add = async (node: BlockNode, after: number | null, up: number) => {
    const template = templates.find(({ id }) => id === node.template);
    if (!template) throw new Error(`No block ${node.template}`);
    if (after !== null) {
      await focusOn(page, page.locator('[data-handle][tabindex="0"]'));
      for (let presses = 0; presses < 60; presses++) {
        const at = await page.evaluate(() =>
          Number(document.activeElement?.closest("li.block")?.getAttribute("data-block-number")),
        );
        if (at === after) break;
        await page.keyboard.press(at < after ? "ArrowDown" : "ArrowUp");
      }
      await expect(handle(after)).toBeFocused();
    }
    await focusOn(page, page.getByRole("button", { name: `Add ${label(template)}`, exact: true }));
    await page.keyboard.press("Enter");
    count += 1;
    const number = count;
    await expect(page.locator(".block")).toHaveCount(count);
    await focusOn(page, handle(number));
    for (let moves = 0; moves < up; moves++) await page.keyboard.press("Alt+ArrowUp");
    await expect(handle(number)).toBeFocused();
    const item = page.locator(`li.block[data-block-number="${number}"]`);
    for (const part of template.parts) {
      const value = part.kind === "slot" ? node.slots[part.id] : undefined;
      if (part.kind === "slot" && value) {
        await focusOn(page, item.locator(`[data-slot="${part.id}"]`).first());
        await page.keyboard.type(value);
      }
      if (part.kind === "toggle" && node.toggles[part.id] === false) {
        await focusOn(page, item.getByRole("button", { name: new RegExp(`^${part.label}, `) }));
        await page.keyboard.press("Space");
      }
    }
    const bodies = template.parts.flatMap((part) => (part.kind === "body" ? [part.id] : []));
    for (const [index, body] of bodies.entries()) {
      await addAll(node.bodies[body] ?? [], number, bodies.length - index);
    }
    return number;
  };
  // The first goes into a body of the block before it, by moving up into it.
  const addAll = async (list: BlockNode[], parent: number | null, up: number) => {
    let previous: number | null = null;
    for (const node of list) {
      previous = await add(node, previous ?? parent, previous === null ? up : 0);
    }
  };
  await addAll(nodes, null, 0);
}

export const codeEditor = (page: Page) => page.getByRole("textbox", { name: "Your Rust code" });

// Types the program into the step's own editor and runs it.
export async function playWithKeyboard(page: Page, step: CodeStep) {
  const { puzzle } = step;
  const { solution } = puzzle;
  if (step.mode === "blocks") {
    await typeBlocks(page, puzzle.blocks ?? [], solution);
    await pressButton(page, "Run");
  } else if (step.mode === "gaps") {
    const values = valuesFrom(solution, puzzle.gaps ?? "");
    if (!values) throw new Error(`The gaps cannot make:\n${solution}`);
    for (const [index, value] of values.entries()) {
      await focusOn(page, page.locator(`[data-gap="${index + 1}"]`));
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type(value);
    }
    await page.keyboard.press("Enter");
  } else {
    await focusOn(page, codeEditor(page));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    // The editor indents each new line, so only what follows the spaces is typed.
    for (const [index, line] of solution.split("\n").entries()) {
      if (index > 0) await page.keyboard.press("Enter");
      await page.keyboard.type(line.trim());
    }
    await expect
      .poll(async () =>
        (await codeEditor(page).locator(".cm-line").allTextContents()).map((line) => line.trim()),
      )
      .toEqual(solution.split("\n").map((line) => line.trim()));
    await page.keyboard.press("Control+Enter");
  }
}
