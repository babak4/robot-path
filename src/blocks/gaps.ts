// "____" is one gap. "for i in ____ {" has one.
const GAP = "____";

export function gapCount(template: string): number {
  return template.split(GAP).length - 1;
}

export function fillGaps(
  template: string,
  values: string[],
): { source: string; spans: { start: number; end: number }[] } {
  const pieces = template.split(GAP);
  const spans: { start: number; end: number }[] = [];
  let source = pieces[0] ?? "";
  for (let i = 1; i < pieces.length; i++) {
    const value = values[i - 1] ?? "";
    spans.push({ start: source.length, end: source.length + value.length });
    source += value + (pieces[i] ?? "");
  }
  return { source, spans };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// null: the fixed text differs, so this source cannot be made from the template.
export function valuesFrom(source: string, template: string): string[] | null {
  const pattern = template.split(GAP).map(escape).join("([^\\n]*?)");
  const found = new RegExp(`^${pattern}$`).exec(source);
  return found ? found.slice(1) : null;
}

// The first gap left empty, or null when all are filled.
export function firstEmpty(values: string[]): number | null {
  const index = values.findIndex((value) => value.trim() === "");
  return index < 0 ? null : index;
}
