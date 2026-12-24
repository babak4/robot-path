// Turns each clash that borrows.ts found into rustc's error, with words for the player.
import type { About, Access, Clash, Loan, Use } from "./borrows";
import { describePart, type Local } from "./cfg";
import type { At } from "./flow";
import type { Concerns, Found } from "./moves";
import { Unsupported } from "./lexer";
import type { Diagnostic } from "./types";

function codeAndMessage({ kind, local, path }: Access, loan: Loan): [string, string] {
  const at = describePart(local, path);
  // A variable that is gone takes the part that was lent with it.
  const name = kind === "forget" ? describePart(local, loan.point.path) : at;
  if (kind === "read") return ["E0503", `cannot use \`${name}\` because it was mutably borrowed`];
  if (kind === "move") return ["E0505", `cannot move out of \`${name}\` because it is borrowed`];
  if (kind === "write") return ["E0506", `cannot assign to \`${name}\` because it is borrowed`];
  if (kind === "forget") return ["E0597", `\`${name}\` does not live long enough`];
  const clash = "because it is also borrowed as";
  if (kind === "lend") return ["E0502", `cannot borrow \`${at}\` as immutable ${clash} mutable`];
  if (!loan.point.mutable) {
    return ["E0502", `cannot borrow \`${at}\` as mutable ${clash} immutable`];
  }
  return ["E0499", `cannot borrow \`${at}\` as mutable more than once at a time`];
}

// What cannot be done, to finish "So x cannot be".
function refused(access: Access, loan: Loan): string {
  const { kind } = access;
  if (kind === "read") return "used";
  if (kind === "move") return "given away";
  if (kind === "write") return access.path.includes("[") ? "changed" : "given a new value";
  if (kind === "lend") return "lent out to be looked at";
  return loan.point.mutable ? "lent out for changes a second time" : "lent out for changes";
}

function returns(loan: Loan, about: About): Diagnostic {
  const local = loan.point.from;
  const name = local.name ?? "";
  const span = about.returnSpan(loan);
  const lent = loan.point.span;
  const direct = span.start === lent.start && span.end === lent.end;
  const part = loan.point.path === "" || !direct ? "" : loan.point.path;
  const variable = local.origin === "parameter" ? "function parameter" : "local variable";
  const owned = part ? "local data" : variable;
  const made = local.origin === "parameter" ? "belongs to" : "is made inside";
  return {
    code: "E0515",
    message: `cannot return ${direct ? "reference to" : "value referencing"} ${owned} \`${describePart(local, part)}\``,
    plain: `${name} ${made} this function, so it is gone when the function ends. The function cannot give back a reference to it on line ${span.line}. Give back the value itself.`,
    span,
    related: [{ span: lent, label: `\`${name}\` is borrowed here` }],
  };
}

// The words for a clash, given the next use of the reference of the loan.
function words({ access, loan }: Clash, use: Use | null): string {
  const { local, path, span } = access;
  const name = local.name ?? "";
  const thing = path.startsWith("*") ? `what ${name} refers to` : name;
  const so = `So ${thing} cannot be ${refused(access, loan)} on line ${span.line}.`;
  if (!use) {
    const why = "because the function gives back a reference to it";
    return `${name} stays lent until this function ends, ${why}. ${so}`;
  }
  const holder = use.local.name;
  if (holder === null) {
    const { goes } = use.local;
    const doing = loan.point.mutable ? "changing" : "going through";
    if (goes.kind === "for") return `the for loop is still ${doing} ${thing}. ${so}`;
    const who = goes.kind === "argument" ? goes.call : "the line";
    return `${name} is already lent to ${who}, which has not run yet. ${so}`;
  }
  const doing = loan.point.mutable ? "changing" : "looking at";
  if (use.stored) return `${holder} is still ${doing} ${thing}. ${so}`;
  const again =
    use.span.start < span.start
      ? `the next time round the loop, on line ${use.span.line}`
      : `on line ${use.span.line}`;
  return `${holder} is still ${doing} ${thing}, and is used again ${again}. ${so}`;
}

function clashError(clash: Clash, about: About): Diagnostic {
  const { access, loan, at } = clash;
  const [code, message] = codeAndMessage(access, loan);
  const { local, span } = access;
  const name = local.name ?? "";
  const use = about.laterUse(loan, at);
  const lent = {
    span: loan.point.span,
    label: `\`${describePart(local, loan.point.path)}\` is borrowed here`,
  };
  const label = use?.stored ? "borrow later stored here" : "borrow later used here";
  const later = use ? [{ span: use.span, label }] : [];
  if (access.kind !== "forget") {
    return { code, message, plain: words(clash, use), span, related: [lent, ...later] };
  }
  // The variable of a for is made by the for itself, so it cannot be made anywhere else.
  const each = local.origin === "for";
  const gone = each
    ? `${name} is gone at the end of each turn of the for`
    : `${name} is gone when its curly brackets end`;
  const advice = each
    ? "Keep the value itself, not a reference to it."
    : `Make ${name} outside those brackets.`;
  const holder = use?.local.name;
  let still = "but a reference to it is still in use";
  if (holder) {
    still = `but ${holder} still borrows it`;
    if (!use.stored) still += `. ${holder} is used again on line ${use.span.line}`;
  } else if (use?.local.goes.kind === "argument") {
    still = `but it is still lent to ${use.local.goes.call}, which has not run yet`;
  }
  return {
    code,
    message,
    plain: `${gone}, ${still}. ${advice}`,
    // rustc marks the & that made the loan.
    span: loan.point.span,
    related: [{ span, label: `\`${name}\` dropped here while still borrowed` }, ...later],
  };
}

function grouped<K, V>(list: V[], key: (item: V) => K): Map<K, V[]> {
  const groups = new Map<K, V[]>();
  for (const item of list) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

// Which loans rustc comes to the end of before it comes to the & that made them. ended
// holds, for each loan, the clashes with the end of the variable that it lends. rustc marks
// the & as dealt with, so it says nothing of what is wrong there.
function endedFirst(ended: Iterable<Clash[]>, about: About): Set<Loan> {
  const early = new Set<Loan>();
  for (const list of ended) {
    const [first] = list;
    if (!first) continue;
    const made = about.position(first.loan.at);
    const before = ({ at }: Clash) => about.position(at) < made;
    if (!before(first)) continue;
    if (!list.some((clash) => before(clash) && !about.endsLater(clash.at))) {
      const what = "a reference that may be gone before or after rustc comes to it";
      throw new Unsupported(first.loan.point.span, what);
    }
    early.add(first.loan);
  }
  return early;
}

// escaped holds the loans that last until the function is left, in the order they are
// written. rustc reports each of those. Of the others it reports one at the end of each
// variable. spoiled holds the loans that already have an error where they are made.
// silenced gets where those loans are made that rustc says nothing of there, and concerns
// the variable of each error.
export function borrowErrors(
  clashes: Clash[],
  escaped: Loan[],
  spoiled: Loan[],
  about: About,
  found: Found,
  concerns: Concerns,
): { errors: Diagnostic[]; silenced: Set<number> } {
  const errors: Diagnostic[] = [];
  const add = (at: At | null, loan: Loan, error: Diagnostic) => {
    errors.push(error);
    concerns.set(error, loan.point.from);
    // Where the function is left comes after all else.
    if (at) found.set(error, about.position(at));
  };
  const giveBack = (at: At | null, loan: Loan) => add(at, loan, returns(loan, about));
  const seen = new Map<Local, number>();
  const number = (local: Local) => {
    let found = seen.get(local);
    if (found === undefined) seen.set(local, (found = seen.size));
    return found;
  };
  // As rustc: one error for each thing done to a place in one spot of the program.
  const reported = new Set<string>();
  const reserved = new Set<string>(); // places that could not even be lent in two phases
  // The loans whose value has been said to be gone too soon, by where they are made.
  const gone = new Set<string>();
  const once = (loan: Loan) => `${number(loan.point.from)}:${loan.point.span.start}`;
  // What rustc could say where the curly brackets of each variable end.
  const forgets = clashes.filter(({ access }) => access.kind === "forget");
  const ended = grouped(forgets, ({ access }) => access.local);
  // A variable may be lent more than once, and each of those & is looked at on its own.
  const early = endedFirst(grouped(forgets, ({ loan }) => loan).values(), about);
  // A function that returns from inside a loop may come before what is in the loop.
  for (const loan of escaped) {
    const at = about.returned(loan);
    if (at && about.position(at) < about.position(loan.at)) early.add(loan);
  }
  const silenced = new Set([...early].map(({ point }) => point.span.start));
  for (const loan of spoiled) if (!early.has(loan)) gone.add(once(loan));
  // Where those are made, rustc looks at nothing.
  const unsaid = new Set([...early].map(({ at }) => about.position(at)));
  for (const clash of clashes) {
    const { kind, local, path, span } = clash.access;
    if (kind === "forget") continue;
    const borrows = kind === "lend" || kind === "change" || kind === "reserve";
    if (borrows && unsaid.has(about.position(clash.at))) continue;
    const where = `${number(local)}${path}`;
    if (kind === "activate" && reserved.has(where)) continue;
    const key = `${where}:${span.start}:${span.end}`;
    if (reported.has(key)) continue;
    reported.add(key);
    if (kind === "reserve") reserved.add(where);
    add(clash.at, clash.loan, clashError(clash, about));
  }
  // The order of what follows matters where two errors mark the same text. rustc comes to
  // the ends of curly brackets first, then to the end of the function, where the
  // parameters go.
  // Where the curly brackets of a variable end, rustc says one thing of it, at whichever
  // end it comes to first, in an order that we do not copy. So there must be only one thing
  // that it could say there, unless it goes on to say them all.
  for (const list of ended.values()) {
    const [first] = list;
    if (!first || list.every(({ loan }) => gone.has(once(loan)))) continue;
    const other = list.find(({ loan }) => once(loan) !== once(first.loan));
    if (other) {
      const what = "a reference that outlives its value in more than one way";
      throw new Unsupported(other.loan.point.span, what);
    }
    const { loan } = first;
    if (gone.has(once(loan))) continue;
    gone.add(once(loan));
    if (about.escapes(loan)) giveBack(first.at, loan);
    else add(first.at, loan, clashError(first, about));
  }
  const owned = (loan: Loan) => Number(loan.point.from.origin !== "parameter");
  for (const loan of [...escaped].sort((a, b) => owned(a) - owned(b))) {
    if (gone.has(once(loan))) continue;
    gone.add(once(loan));
    giveBack(about.returned(loan), loan);
  }
  return { errors, silenced };
}
