import type { Holding } from "../lang";

// What to call an item: "Crate 2" when there is more than one of its kind.
export function itemName({ item }: Holding, all: Holding[]): string {
  const several = item.id > 1 || all.some((h) => h.item.type === item.type && h.item.id > 1);
  return several ? `${item.type} ${item.id}` : item.type;
}

// How an item is lent, such as "lent to reader, who is looking", or null if it is not.
export const borrowWords = ({ borrowedBy }: Holding): string | null =>
  borrowedBy.length === 0
    ? null
    : borrowedBy
        .map(({ name, mutable }) => `${name}, ${mutable ? "changing" : "looking"}`)
        .join("; ");
