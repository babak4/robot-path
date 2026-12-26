// What each level is about, for the level screen. Levels 1 to 6 are scored, and each
// ends with a Playground exercise. Level 7 is not scored, so it has no level screen: the ending comes after it.
import { exercises, type Exercise } from "./exercises";

export type { Exercise } from "./exercises";
export { exercises, PLAYGROUND_URL } from "./exercises";

export type Level = {
  level: number;
  title: string;
  ability: string; // the ability Ferro unlocks
  repaired: string; // the ship system repaired
  plural?: true; // the system is more than one thing, such as the engines
  log: string; // the crew log recovered, shown on the level screen
  docsUrl: string; // the level's parent page in the Rust Book, from the PRD
  exercise: Exercise | null;
};

const book = (page: string) => `https://doc.rust-lang.org/book/${page}`;
const exercise = (level: number) => exercises[level - 1] ?? null;

export const levels: Level[] = [
  {
    level: 1,
    docsUrl: book("ch03-00-common-programming-concepts.html"),
    title: "Crash site",
    ability: "Scanner",
    repaired: "Hatch",
    log: "Day 1. Ada here. We are all alive. The Wren will not fly, and Ferro will not wake. We have left a beacon near the ship and gone east on foot. If Ferro wakes, follow the tracks.",
    exercise: exercise(1),
  },
  {
    level: 2,
    docsUrl: book("ch03-00-common-programming-concepts.html"),
    title: "The dunes",
    ability: "Treads",
    repaired: "Fuel tank",
    log: "Day 3. Bo here. We buried half the supplies, because sand is heavy enough on its own. The hatch dial is stiff. Ferro will manage. Ferro always does.",
    exercise: exercise(2),
  },
  {
    level: 3,
    docsUrl: book("ch03-00-common-programming-concepts.html"),
    title: "Signal tower",
    ability: "Radio",
    repaired: "Radio",
    log: "Day 5. Chidi here. I have played the landing back nine times. It was no fault of ours. Something took hold of the Wren and set it down. The ship was brought down on purpose.",
    exercise: exercise(3),
  },
  {
    level: 4,
    docsUrl: book("ch04-00-understanding-ownership.html"),
    title: "Cargo drones",
    ability: "Claw",
    repaired: "Cargo bay",
    log: "Day 8. Bo here. The drones will trade, but what you give them, they keep. I asked for my spanner back. The drone looked at me as if I had asked for its arm.",
    exercise: exercise(4),
  },
  {
    level: 5,
    docsUrl: book("ch04-00-understanding-ownership.html"),
    title: "The crystal caves",
    ability: "Tether",
    repaired: "Lights",
    plural: true,
    log: "Day 12. Ada here. We are in the caves, and safe. There is a caretaker down here. It lends us light, and each morning it counts what it lent. It is missing one crystal.",
    exercise: exercise(5),
  },
  {
    level: 6,
    docsUrl: book("ch05-00-structs.html"),
    title: "Launch",
    ability: "Ship controls",
    repaired: "Engines",
    plural: true,
    log: "Day 15. Ada here. The missing crystal was in our own hold. An old survey took it, and we were carrying it. The caretaker was only asking for it back. We have put it back. The sky is open, Ferro. Take us home.",
    exercise: exercise(6),
  },
  {
    level: 7,
    docsUrl: book("ch14-00-more-about-cargo.html"),
    title: "Signal home",
    ability: "Broadcast dish",
    repaired: "Broadcast dish",
    log: "",
    exercise: null,
  },
];

export function levelInfo(level: number): Level | undefined {
  return levels.find((candidate) => candidate.level === level);
}
