// Run and Next line wait until every gap, and every slot that must be filled, has
// something in it. The player is told which, not shown an error about code they did not write.
import { emptySlot, firstEmpty, fromSource, gapCount, valuesFrom } from "../blocks";
import type { Puzzle } from "../steps";

export type Empty = { message: string; selector: string };

// gapValues: what is in each gap, as the editor holds it. Reading them back from the
// source could shift them when a gap holds the template's own fixed text.
export function emptyPart(puzzle: Puzzle, source: string, gapValues?: string[]): Empty | null {
  if (puzzle.gaps !== undefined) {
    const values =
      gapValues ?? valuesFrom(source, puzzle.gaps) ?? Array<string>(gapCount(puzzle.gaps)).fill("");
    const index = firstEmpty(values);
    if (index === null) return null;
    return { message: `Fill gap ${index + 1} first.`, selector: `[data-gap="${index + 1}"]` };
  }
  if (puzzle.blocks) {
    const nodes = fromSource(source, puzzle.blocks);
    const empty = nodes && emptySlot(nodes, puzzle.blocks);
    if (!empty) return null;
    return {
      message: `Fill the empty space in block ${empty.block} first.`,
      selector: `[data-block-number="${empty.block}"] > div > .block-row [data-slot="${empty.slot}"]`,
    };
  }
  return null;
}
