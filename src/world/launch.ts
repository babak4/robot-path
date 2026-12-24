// The ship of the last step. It keeps account of what is done, and lets the ship go only
// when nothing is missing.
import type { TraceArg } from "../lang";
import type { MapSpec } from "./types";

type Result = { value: TraceArg | null; problem: string | null };

const COMMANDS = ["board", "read_fuel", "add_fuel", "fit", "use_spare", "close_hatch", "launch"];

export function startLaunch({ crew, fuel: start, fullTank }: NonNullable<MapSpec["launch"]>) {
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
      case "use_spare":
        repaired = true;
        return done;
      case "close_hatch":
        closed = true;
        return done;
      default:
        return { ...done, problem: missing() };
    }
  }

  return { knows: (command: string) => COMMANDS.includes(command), play };
}
