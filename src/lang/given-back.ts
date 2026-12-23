// A function that gives back a reference to a variable of its own, or to a parameter, gets
// E0515. Which return rustc blames then, and what else it says, hang on parts of rustc that
// we do not copy. So we judge such a function only in the forms on the list below, and say
// unsupported to all others.
import type { Graph, Local } from "./cfg";
import { Unsupported } from "./lexer";
import type { Concerns } from "./moves";
import type { Diagnostic, Span } from "./types";

// A & of a variable or parameter, whose reference the function can give back.
export type GivenBack = {
  places: Span[]; // every place where the reference is put into the result, or may be
  holders: Local[]; // the variables and values that may hold it, but for the result
  inner: boolean; // the variable is made in inner curly brackets
  oneWay: boolean; // each holder passes it on once, and is used for nothing else
};

// linked: all that references link to the result, taking them either way.
export type Lending = { givenBack: GivenBack[]; linked: Set<Local> };

const range = ({ start, end }: Span) => `${start}:${end}`;
const overlap = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

// The list. A function with an E0515 is judged only if all of these hold. "Such a &" is one
// that lends a variable or parameter itself, and whose reference the function can give back.
//
// 1. Each such & has its reference put into the result in one place.
// 2. Two or more such &s each have their own place, and no variable may hold both.
// 3. If the variable of such a & is made in inner curly brackets, that & is the only one,
//    and its reference goes one way: each variable that holds it passes it on once and is
//    used for nothing else.
// 4. If such a place is inside brackets, in what a return gives or the body ends with, then
//    every return but the one that the place is in gives back a parameter and nothing else.
// 5. If the result is a &mut, and such a place is in what a return gives, and that is more
//    than a name or a &, then the function has no other return.
// 6. Every other ownership error is about a variable that no reference links to what is
//    given back, and marks none of the same text.
//
// errors holds all the ownership errors of the body, and concerns the variable of each.
export function checkGivenBack(
  { returns, wholes, changing }: Graph,
  lending: () => Lending,
  errors: Diagnostic[],
  concerns: Concerns,
): void {
  const given = errors.filter(({ code }) => code === "E0515");
  const [first] = given;
  if (!first) return;
  const refuse = (what: string, span = first.span): never => {
    throw new Unsupported(span, what);
  };
  const { givenBack, linked } = lending();

  const seen = new Set<string>();
  const holders = new Set<Local>();
  for (const loan of givenBack) {
    const [place, another] = new Set(loan.places.map(range));
    if (place === undefined || another !== undefined) {
      refuse("a reference given back in more than one place");
    } else if (seen.has(place) || loan.holders.some((holder) => holders.has(holder))) {
      refuse("two references given back that are not kept apart");
    } else seen.add(place);
    for (const holder of loan.holders) holders.add(holder);
  }

  const [only, ...others] = givenBack;
  if (givenBack.some(({ inner }) => inner) && (others.length > 0 || !only?.oneWay)) {
    refuse("a reference from inner curly brackets that goes more than one way");
  }

  const holds = (span: Span, place: Span) => span.start <= place.start && place.end <= span.end;
  const inside = (place: Span) =>
    wholes.some((whole) => whole.start < place.start && place.end <= whole.end);
  const beside = (place: Span) => returns.some(({ span, plain }) => !plain && !holds(span, place));
  // Here rustc may put its error otherwise than we would.
  const among = (place: Span) =>
    changing &&
    returns.length > 1 &&
    returns.some(({ span, whole }) => whole && holds(span, place));
  const places = givenBack.flatMap((loan) => loan.places);
  if (places.some((place) => (inside(place) && beside(place)) || among(place))) {
    refuse("a reference given back from inside brackets beside a return");
  }

  for (const other of errors) {
    if (other.code === "E0515") continue;
    const local = concerns.get(other);
    if (!local || linked.has(local) || given.some(({ span }) => overlap(span, other.span))) {
      refuse("a reference given back beside a mistake that may be linked to it", other.span);
    }
  }
}
