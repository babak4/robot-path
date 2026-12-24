import { expect, test } from "@playwright/test";
import { h } from "preact";
import { render } from "preact-render-to-string";
import { BlockEditor } from "../../src/ui/BlockEditor";
import { emptyPart } from "../../src/ui/emptyGap";
import { emptyInner, ifBlocks, ifPuzzle } from "../../src/ui/emptySlotFixture";

// No step has a block with a slot that must be filled yet, so this draws the block
// editor alone, with such a program, rather than opening the game. It checks that the
// focus goes where the screen sends it when Run finds the slot empty: the slot of the
// block that the message names, not a slot of a block around it or inside it.
test("sends the focus to the empty slot that the message names", async ({ page }) => {
  const editor = h(BlockEditor, {
    templates: ifBlocks,
    starter: emptyInner,
    marks: { line: null, errors: [], unsupported: null },
    onChange: () => {},
    onRun: () => {},
  });
  await page.setContent(`<main>${render(editor)}</main>`);
  const empty = emptyPart(ifPuzzle, emptyInner);
  expect(empty?.message).toBe("Fill the empty space in block 3 first.");
  if (!empty) return;
  await expect(page.locator(empty.selector)).toHaveCount(1);
  await page.evaluate(
    (selector) => document.querySelector<HTMLElement>(selector)?.focus(),
    empty.selector,
  );
  await expect(page.getByRole("textbox", { name: "test, block 3" })).toBeFocused();
});
