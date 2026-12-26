import { expect, test, type Page } from "@playwright/test";
import { fromSource, valuesFrom, type BlockNode, type BlockTemplate } from "../../src/blocks";
import { emptyProgress, levelOf, solve, useHint, type Progress } from "../../src/progress";
import { codeSteps, steps, type CodeStep, type Puzzle } from "../../src/steps";
import { fillGaps, game } from "./helpers";

// Every step in the game, its puzzle and its changed puzzle (the remix), entered through
// the step's own editor as a player would: each solution must succeed, and each mistake
// must show its error code on its line. It reads the steps, so a new step is tested here
// as soon as it is added to `steps`.

const messages = (page: Page) => page.getByRole("status");
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

// ---- Reaching a step through a save made with src/progress ----

// Levels 1 to 6 are scored and settle once their sixth step is solved, so the save is made
// as if every scored level had its six steps, even those not in the game yet. Levels 0
// and 7 are not scored, so only their steps in the game count.
const allIds = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((level) =>
  level >= 1 && level <= 6
    ? [1, 2, 3, 4, 5, 6].map((n) => `${level}.${n}`)
    : steps.filter((step) => levelOf(step.id) === level).map((step) => step.id),
);

function play(start: Progress, ids: string[], hinted: string[] = []): Progress {
  return ids.reduce((progress, id) => {
    const helped = hinted.includes(id) ? useHint(progress, id) : progress;
    return solve(helped, id, allIds);
  }, start);
}

// Each level before the step's own passed with 3 hints: 9 cells and no bonus cell, so a
// level later on can be blocked.
function levelsBefore(level: number): Progress {
  const before = allIds.filter((id) => levelOf(id) < level);
  const hinted = before.filter((id) => /\.[123]$/.test(id));
  return play(emptyProgress(), before, hinted);
}

// The save is put in place before the game starts, so the page is loaded only once.
async function openWith(page: Page, progress: Progress) {
  await page.addInitScript(
    (text) => localStorage.setItem("robot-path-progress", text),
    JSON.stringify(progress),
  );
  await page.goto(game);
}

// The step as it opens: the steps before it solved, so the game starts on it.
async function openPuzzle(page: Page, step: CodeStep) {
  const level = levelOf(step.id);
  const earlier = allIds.filter((id) => levelOf(id) === level && id < step.id);
  await openWith(page, play(levelsBefore(level), earlier));
  await expect(heading(page)).toHaveText(step.subject);
  await expect(page.getByRole("note", { name: "Changed puzzle" })).toHaveCount(0);
}

// The remix, as the player reaches it: the step's level is blocked (four hints, this step's
// among them), and the level screen offers the step's changed puzzle to win a cell back.
async function openRemix(page: Page, step: CodeStep) {
  const level = levelOf(step.id);
  const own = allIds.filter((id) => levelOf(id) === level);
  const hinted = [step.id, ...own.filter((id) => id !== step.id).slice(0, 3)];
  await openWith(page, play(levelsBefore(level), own, hinted));
  await page
    .getByRole("combobox", { name: "Go to step" })
    .selectOption({ label: `How level ${level} went` });
  await page.getByRole("button", { name: `Replay step ${step.id}: ${step.subject}` }).click();
  await expect(heading(page)).toHaveText(step.subject);
  await expect(page.getByRole("note", { name: "Changed puzzle" })).toBeVisible();
}

// ---- Entering a program into each kind of editor ----

// What a block says in its label, as the block editor writes it.
function words(template: BlockTemplate, node?: BlockNode): string {
  return template.parts
    .map((part) => {
      if (part.kind === "text") return part.text;
      if (part.kind === "slot") return node?.slots[part.id] || "▢";
      if (part.kind === "toggle") return (node?.toggles[part.id] ?? true) ? part.text : "";
      return " … ";
    })
    .join("");
}

const templateOf = (templates: BlockTemplate[], node: BlockNode) => {
  const template = templates.find((t) => t.id === node.template);
  if (!template) throw new Error(`No block template "${node.template}"`);
  return template;
};

// Each block in the order it is written, with where it goes: after a block before it in the
// same list, or first in a body of another block. Numbers count from 0 down the program.
type Placed = {
  node: BlockNode;
  template: BlockTemplate;
  depth: number;
  place:
    | { kind: "top" }
    | { kind: "after"; sibling: number }
    | { kind: "body"; parent: number; upFromEnd: number };
};

function placeBlocks(nodes: BlockNode[], templates: BlockTemplate[]): Placed[] {
  const out: Placed[] = [];
  const visit = (list: BlockNode[], depth: number, first: Placed["place"]) => {
    let previous: number | null = null;
    for (const node of list) {
      const template = templateOf(templates, node);
      const place: Placed["place"] =
        previous === null ? first : { kind: "after", sibling: previous };
      const index = out.length;
      out.push({ node, template, depth, place });
      previous = index;
      const bodies = template.parts.flatMap((part) => (part.kind === "body" ? [part.id] : []));
      bodies.forEach((body, b) =>
        visit(node.bodies[body] ?? [], depth + 1, {
          kind: "body",
          parent: index,
          upFromEnd: bodies.length - b,
        }),
      );
    }
  };
  visit(nodes, 0, { kind: "top" });
  return out;
}

const blockItem = (page: Page, number: number) =>
  page.locator(`li.block[data-block-number="${number}"]`);

// Builds the program block by block with the palette and the buttons on each block. A new
// block goes after the chosen one, in its list; to go first in a body, it is added after
// the block that holds the body and moved up into it, one body at a time.
async function enterBlocks(page: Page, puzzle: Puzzle, source: string) {
  const templates = puzzle.blocks ?? [];
  const nodes = fromSource(source, templates);
  if (!nodes) throw new Error(`The blocks cannot make:\n${source}`);
  const remove = page.getByRole("button", { name: "Remove block 1", exact: true });
  while ((await remove.count()) > 0) await remove.click();
  await expect(page.locator(".block")).toHaveCount(0);

  const placed = placeBlocks(nodes, templates);
  for (const [index, { node, template, place }] of placed.entries()) {
    const number = index + 1;
    const choose =
      place.kind === "after" ? place.sibling : place.kind === "body" ? place.parent : null;
    if (choose !== null) {
      await blockItem(page, choose + 1)
        .locator("[data-handle]")
        .first()
        .click();
      await expect(blockItem(page, choose + 1)).toHaveClass(/\bchosen\b/);
    }
    await page.getByRole("button", { name: `Add ${words(template)}`, exact: true }).click();
    await expect(page.locator(".block")).toHaveCount(number);
    if (place.kind === "body") {
      for (let up = 0; up < place.upFromEnd; up++) {
        await page.getByRole("button", { name: `Move block ${number} up`, exact: true }).click();
      }
    }
    for (const part of template.parts) {
      if (part.kind === "slot" && node.slots[part.id]) {
        await page
          .getByRole("textbox", { name: `${part.label}, block ${number}`, exact: true })
          .fill(node.slots[part.id] ?? "");
      }
      if (part.kind === "toggle" && node.toggles[part.id] === false) {
        const toggle = page.getByRole("button", {
          name: `${part.label}, block ${number}`,
          exact: true,
        });
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-pressed", "false");
      }
    }
  }

  // Every block says what it should, at the depth it should have.
  const expected = placed.map(({ node, template, depth }, index) => ({
    label: `Block ${index + 1}: ${words(template, node)}`,
    depth,
  }));
  await expect
    .poll(() =>
      page.locator(".program li.block").evaluateAll((items) =>
        items.map((item) => {
          let depth = 0;
          for (let at = item.parentElement; at; at = at.parentElement) {
            if (at.matches("ol.block-body")) depth++;
          }
          const handle = item.querySelector("[data-handle]");
          return { label: handle?.getAttribute("aria-label") ?? "", depth };
        }),
      ),
    )
    .toEqual(expected);
}

// The block, counted from 1, that wrote each line of the source, as the editor marks it.
function blockOfLine(nodes: BlockNode[], templates: BlockTemplate[]): number[] {
  const lines: number[] = [0];
  let count = 0;
  const write = (list: BlockNode[]) => {
    for (const node of list) {
      const number = ++count;
      lines.push(number);
      for (const part of templateOf(templates, node).parts) {
        if (part.kind !== "body") continue;
        write(node.bodies[part.id] ?? []);
        lines.push(number);
      }
    }
  };
  write(nodes);
  return lines;
}

async function enterGaps(page: Page, puzzle: Puzzle, source: string) {
  const values = valuesFrom(source, puzzle.gaps ?? "");
  if (!values) throw new Error(`The gaps cannot make:\n${source}`);
  await fillGaps(page, values);
}

const codeEditor = (page: Page) => page.getByRole("textbox", { name: "Your Rust code" });

async function enterTyped(page: Page, source: string) {
  await codeEditor(page).fill(source);
  await expect
    .poll(() => codeEditor(page).locator(".cm-line").allTextContents())
    .toEqual(source.split("\n"));
}

async function enter(page: Page, step: CodeStep, puzzle: Puzzle, source: string) {
  if (step.mode === "blocks") return enterBlocks(page, puzzle, source);
  if (step.mode === "gaps") return enterGaps(page, puzzle, source);
  if (step.mode === "typed") return enterTyped(page, source);
  throw new Error(`No way yet to enter a program into a ${step.mode} step`);
}

// The line that the editor marks as wrong.
function errorLine(page: Page, step: CodeStep, puzzle: Puzzle, source: string, line: number) {
  if (step.mode === "blocks") {
    const templates = puzzle.blocks ?? [];
    const block = blockOfLine(fromSource(source, templates) ?? [], templates)[line];
    return page.locator(`li.block-error[data-block-number="${block}"]`);
  }
  if (step.mode === "gaps") return page.locator(".gap-lines > li").nth(line - 1);
  return codeEditor(page)
    .locator(".cm-line")
    .nth(line - 1);
}

const errorClass = { blocks: /\bblock-error\b/, gaps: /\bgap-error\b/, typed: /\bcm-error-line\b/ };

// ---- The tests ----

const kinds = [
  { name: "puzzle", open: openPuzzle, of: (step: CodeStep) => step.puzzle },
  { name: "remix", open: openRemix, of: (step: CodeStep) => step.remix },
] as const;

for (const step of codeSteps) {
  for (const kind of kinds) {
    const puzzle = kind.of(step);
    if (!puzzle) continue;

    test.describe(`step ${step.id}, ${kind.name}`, () => {
      test("is solved by its solution", async ({ page }) => {
        // A long program plays one tick each 300 ms, so the page's own clock is moved on.
        // The tests of 1.1 and of the editors watch a run at its real speed.
        await page.clock.install();
        await kind.open(page, step);
        await enter(page, step, puzzle, puzzle.solution);
        await page.getByRole("button", { name: "Run" }).click();
        const done = page.getByRole("heading", { name: "Step complete" });
        for (let turn = 0; turn < 20 && !(await done.isVisible()); turn++) {
          await page.clock.runFor(5_000);
        }
        await expect(done).toBeVisible();
        await expect(messages(page)).toContainText(step.successText);
      });

      for (const [index, mistake] of puzzle.mistakes.entries()) {
        const what = mistake.code ?? "a syntax error";
        test(`mistake ${index + 1} shows ${what} on line ${mistake.line}`, async ({ page }) => {
          await kind.open(page, step);
          await enter(page, step, puzzle, mistake.source);
          await page.getByRole("button", { name: "Run" }).click();
          const first = messages(page).locator(".rust-line").first();
          if (mistake.code && /^E\d+$/.test(mistake.code)) {
            await expect(first).toHaveText(new RegExp(`^error\\[${mistake.code}\\]: `));
          } else {
            // A syntax error or a lint: rustc gives no code in brackets.
            await expect(first).toHaveText(/^error: /);
          }
          const mode = step.mode as keyof typeof errorClass;
          await expect(errorLine(page, step, puzzle, mistake.source, mistake.line)).toHaveClass(
            errorClass[mode],
          );
        });
      }
    });
  }
}
