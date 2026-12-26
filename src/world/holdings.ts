import type { Holding, Item, Value } from "../lang";
import type { MapSpec } from "./types";

// The items in a value, such as the part in an Option.
function itemsIn(value: Value): Item[] {
  if (typeof value !== "object") return [];
  if ("list" in value) return value.list.flatMap(itemsIn);
  if ("option" in value) return value.option === null ? [] : itemsIn(value.option);
  return "id" in value ? [value] : [];
}

// Whether the puzzle has more than one item of this one's kind. It is asked of the map, and
// not of what is held just now, so that a name never changes during a run.
export function oneOfSeveral({ crates, inputs, answers }: MapSpec, { type, id }: Item): boolean {
  const given = [
    ...Object.values(inputs ?? {}).flat(),
    ...Object.values(answers ?? {}).flatMap((byKey) => Object.values(byKey)),
  ];
  // The crates of a map have the ids 1, 2 and so on.
  if (type === "Crate" && (crates?.length ?? 0) > 1) return true;
  return id > 1 || given.flatMap(itemsIn).some((other) => other.type === type && other.id > 1);
}

// What to call an item: "Crate 2" when the puzzle has more than one of its kind.
export const itemName = ({ item }: Holding, map: MapSpec): string =>
  oneOfSeveral(map, item) ? `${item.type} ${item.id}` : item.type;

// How an item is lent, such as "lent to reader, who is looking", or null if it is not.
export const borrowWords = ({ borrowedBy }: Holding): string | null =>
  borrowedBy.length === 0
    ? null
    : borrowedBy
        .map(({ name, mutable }) => `${name}, ${mutable ? "changing" : "looking"}`)
        .join("; ");
