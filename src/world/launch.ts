// The ship of the last step. It keeps account of what is done, and lets the ship go only
// when nothing is missing.
import type { TraceArg } from "../lang";
import type { MapSpec } from "./types";

type Result = { value: TraceArg | null; problem: string | null };

const COMMANDS = ["board", "read_fuel", "add_fuel", "fit", "use_spare", "close_hatch", "launch"];

export function startLaunch(
  { crew, fuel: start, fullTank }: NonNullable<MapSpec["launch"]>,
  coilInStores: boolean,
) {
  let looked = false; // whether find_part has been asked for the coil
  const aboard = new Set<string>();
  let fuel = start;
  let repaired = false;
  let closed = false;

  // The first thing that stops the launch, or null.
  function missing(): string | null {
    const left = crew.find((name) => !aboard.has(name));
    if (left) return `the Wren could not launch, because ${left} was not on board`;
    if (fuel !== fullTank) {
      return `the Wren could not launch, because the tank had ${fuel} litres and not ${fullTank}`;
    }
    if (!repaired) return "the Wren could not launch, because the engine had no coil and no spare";
    if (!closed) return "the Wren could not launch, because the hatch was open";
    return null;
  }

  // A spare is for a part that is missing, and only looking tells whether it is.
  function noSpare(): string | null {
    if (!looked) return "Ferro had not looked for the coil, and a spare is only for a missing part";
    return coilInStores ? "the coil was in the stores, so no spare was needed" : null;
  }

  function play(command: string, args: TraceArg[]): Result {
    const done: Result = { value: null, problem: null };
    const [given] = args;
    switch (command) {
      case "board": {
        const name = String(given);
        if (closed) return { ...done, problem: `the hatch was closed before ${name} could board` };
        if (!crew.includes(name)) return { ...done, problem: `nobody called "${name}" is waiting` };
        aboard.add(name);
        return done;
      }
      case "read_fuel":
        return { ...done, value: fuel };
      case "add_fuel":
        fuel += Number(given);
        return done;
      case "fit":
        repaired = true;
        return done;
      case "use_spare": {
        const problem = noSpare();
        if (!problem) repaired = true;
        return { ...done, problem };
      }
      case "close_hatch":
        closed = true;
        return done;
      default:
        return { ...done, problem: missing() };
    }
  }

  const lookedFor = (name: string) => {
    looked ||= name === "coil";
  };

  return { knows: (command: string) => COMMANDS.includes(command), lookedFor, play };
}
