// Who owns each item while a program runs, and who has borrowed it. The interpreter tells
// this what happens, and at the end it writes the holdings into every event.
import type { Variable } from "./ast";
import type { Holding, Item, RustType, TraceEvent, Value } from "./types";

// The place of an event in the list. A program can use a value before the event of its
// instruction is there, so the tick says which event was meant.
type Moment = { index: number; tick: number | null };

type Borrow = {
  item: Item;
  name: string;
  mutable: boolean;
  from: Moment;
  last: Moment; // the last use, which is where a borrow ends in Rust
  until?: number; // the last event before the function that held it returned
};
type Change = {
  item: Item;
  owner: string | null;
  given: boolean;
  variable?: Variable; // the owner, if it is one
  at: Moment;
};

const keyOf = (item: Item) => `${item.type} ${item.id}`;

// The items in a value. A tuple, an array, a Vec and an Option can hold some.
function itemsIn(value: Value | null): Item[] {
  if (typeof value !== "object" || value === null) return [];
  if ("list" in value) return value.list.flatMap(itemsIn);
  if ("option" in value) return itemsIn(value.option);
  return "id" in value ? [value] : [];
}

// How a value of this type borrows what is in it, or null if it owns it.
export function borrowKind(type: RustType | null): "shared" | "mutable" | null {
  if (type?.kind === "option") return borrowKind(type.of);
  if (type?.kind !== "ref") return null;
  return type.mutable ? "mutable" : "shared";
}

export class Holdings {
  private readonly changes: Change[] = [];
  private readonly borrows: Borrow[] = [];
  // The borrows that each variable of the function that is running holds.
  private held = new Map<Variable, Borrow[]>();
  private readonly outer: Map<Variable, Borrow[]>[] = []; // those of the functions around it
  // The name that each variable has in the table, by the function that it is in.
  private readonly names = new Map<Variable, string>();
  private within: string | null = null; // that function, or null in the main program

  constructor(private readonly events: TraceEvent[]) {}

  // The event that is being worked on, or the one just finished.
  private during = (tick: number | null): Moment => ({ index: this.events.length, tick });
  private after = (): Moment => ({ index: this.events.length - 1, tick: null });

  // Runs in a function of the player's. leave() needs what enter() gives.
  enter(name: string) {
    const outside = { held: this.held, within: this.within };
    this.outer.push(this.held);
    this.held = new Map();
    this.within = name;
    return outside;
  }

  leave({ held, within }: { held: Map<Variable, Borrow[]>; within: string | null }): void {
    // What the function borrowed is let go when it returns.
    for (const borrow of [...this.held.values()].flat()) borrow.until = this.events.length - 1;
    this.outer.pop();
    this.held = held;
    this.within = within;
  }

  // A variable is given a value. tick is that of the instruction still being worked on, or
  // null when it has ended.
  set(variable: Variable, value: Value | null, tick: number | null): void {
    const at = tick === null ? this.after() : this.during(tick);
    this.give(variable, value, at, at);
  }

  // A parameter is given what the call was given. What it owns, it owns from the call. What
  // it borrows is shown from the next event, which is inside the function: a command that
  // gave another value of the call has come before it was made.
  param(variable: Variable, value: Value | null, tick: number): void {
    this.give(variable, value, this.during(tick), { index: this.events.length, tick: null });
  }

  private give(variable: Variable, value: Value | null, at: Moment, lentAt: Moment): void {
    const items = itemsIn(value);
    const name = this.within === null ? variable.name : `${variable.name} in ${this.within}`;
    this.names.set(variable, name);
    const kind = borrowKind(variable.type);
    if (kind === null) {
      for (const item of items)
        this.changes.push({ item, owner: name, given: false, variable, at });
      return;
    }
    const made = items.map((item) => {
      return { item, name, mutable: kind === "mutable", from: lentAt, last: lentAt };
    });
    this.borrows.push(...made);
    this.held.set(variable, made);
  }

  // A variable, or a part of one, is given a new value, maybe through a &mut that a variable
  // holds. That one then borrows what is new there too.
  replace(
    variable: Variable,
    before: Value | null,
    value: Value | null,
    through: boolean,
    tick: number | null,
  ): void {
    const owner = this.names.get(variable);
    // The first value of a variable, or a new reference in one.
    if (owner === undefined || borrowKind(variable.type) !== null) {
      return this.set(variable, value, tick);
    }
    const at = tick === null ? this.after() : this.during(tick);
    const old = new Set(itemsIn(before).map(keyOf));
    const made = itemsIn(value).filter((item) => !old.has(keyOf(item)));
    for (const item of made) this.changes.push({ item, owner, given: false, variable, at });
    if (!through) return;
    for (const held of [...this.outer, this.held]) {
      for (const borrows of held.values()) {
        const [first] = borrows.filter(({ item, mutable }) => mutable && old.has(keyOf(item)));
        if (!first) continue;
        const { name, mutable } = first;
        const more = made.map((item) => ({ item, name, mutable, from: at, last: at }));
        this.borrows.push(...more);
        borrows.push(...more);
      }
    }
  }

  // A variable is read.
  use(variable: Variable, tick: number | null): void {
    for (const borrow of this.held.get(variable) ?? []) borrow.last = this.during(tick);
  }

  // A command is given a value to keep, or is lent one for as long as it runs.
  pass(value: Value | null, type: RustType, to: string, tick: number): void {
    const at = this.during(tick);
    const kind = borrowKind(type);
    for (const item of itemsIn(value)) {
      if (kind === null) this.changes.push({ item, owner: to, given: true, at });
      else {
        this.borrows.push({ item, name: to, mutable: kind === "mutable", from: at, last: at });
      }
    }
  }

  // An item comes to its end.
  drop(value: Value | null, tick: number): void {
    const at = this.during(tick);
    for (const item of itemsIn(value)) this.changes.push({ item, owner: null, given: false, at });
  }

  private indexOf({ index, tick }: Moment): number {
    const there = tick === null || this.events[index]?.tick === tick;
    return Math.min(Math.max(there ? index : index - 1, 0), this.events.length - 1);
  }

  // Writes what was held into every event, once the program has ended.
  finish(): void {
    const starting = new Map<number, (() => void)[]>();
    const plan = (index: number, work: () => void) => {
      const list = starting.get(index);
      if (list) list.push(work);
      else starting.set(index, [work]);
    };
    const owners = new Map<string, Change>();
    const lent = new Map<string, Set<Borrow>>();
    const first = new Map<string, Variable>(); // the variable that owned each item first
    const moved = new Set<string>();
    for (const change of this.changes) {
      plan(this.indexOf(change.at), () => {
        const key = keyOf(change.item);
        const { variable } = change;
        if (variable && !first.has(key)) first.set(key, variable);
        if (variable && first.get(key) !== variable) moved.add(key);
        if (change.owner === null) owners.delete(key);
        else owners.set(key, change);
      });
    }
    for (const borrow of this.borrows) {
      const key = keyOf(borrow.item);
      const { until = this.events.length } = borrow;
      // Nothing happened between the borrow and the return.
      if (borrow.from.tick === null && borrow.from.index > until) continue;
      const start = this.indexOf(borrow.from);
      const end = Math.min(Math.max(this.indexOf(borrow.last), start), Math.max(until, start));
      plan(start, () => lent.set(key, (lent.get(key) ?? new Set()).add(borrow)));
      plan(end + 1, () => lent.get(key)?.delete(borrow));
    }
    let now: Holding[] = [];
    this.events.forEach((event, index) => {
      const work = starting.get(index);
      if (work) {
        for (const step of work) step();
        now = [...owners].map(([key, { item, owner, given }]) => ({
          item,
          owner: owner ?? "",
          given,
          moved: moved.has(key),
          borrowedBy: inUse([...(lent.get(key) ?? [])]),
        }));
      }
      event.holdings.push(...now);
    });
  }
}

// A &mut that has been lent on waits until that borrow ends, so only the newest is shown.
function inUse(borrows: Borrow[]): Holding["borrowedBy"] {
  const from = borrows.map(({ mutable }) => mutable).lastIndexOf(true);
  const active = from === borrows.length - 1 ? borrows.slice(-1) : borrows.slice(from + 1);
  return active.map(({ name, mutable }) => ({ name, mutable }));
}
