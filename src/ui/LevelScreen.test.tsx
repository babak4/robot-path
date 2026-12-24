import { render } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import type { Settlement } from "../progress";
import { step11 } from "../steps/step-1-1";
import { LevelScreen } from "./LevelScreen";

const perfect: Settlement = { passed: true, earned: 12, perfect: true, spent: 0, bonusAfter: 1 };
const blocked: Settlement = { passed: false, earned: 8, perfect: false, spent: 0, bonusAfter: 0 };

const html = (settled: Settlement, nextStart: string | null = "2.1") =>
  render(
    <LevelScreen
      level={1}
      settled={settled}
      status={null}
      nextStart={nextStart}
      winBack={[step11]}
      onStart={() => {}}
      onReplay={() => {}}
    />,
  );

describe("LevelScreen", () => {
  it("shows the cells, the crew log, the ability and the exercise", () => {
    const text = html(perfect);
    expect(text).toContain("Level 1: Crash site");
    expect(text).toContain("12 of 12 cells");
    expect(text).toContain("A perfect level, with no hints.");
    expect(text).toContain("Day 1. Ada here.");
    expect(text).toContain("New ability: Scanner");
    expect(text).toContain("The hatch is repaired.");
    expect(text).toContain('href="https://play.rust-lang.org/?edition=2024"');
    expect(text).toContain("Show one answer</button>");
    expect(text).not.toContain("fn main()");
    expect(text).toContain("Start level 2</button>");
    expect(text).toContain("Read the Rust docs (free)");
  });

  it("names the level it starts, which may not be the next one", () => {
    expect(html(perfect, "4.3")).toContain("Start level 4</button>");
  });

  it("says when the next level is not built yet", () => {
    expect(html(perfect, null)).toContain("Level 2 is not built yet.");
  });

  it("lists the steps that can win a cell back in place of the next level", () => {
    const text = html(blocked);
    expect(text).not.toContain("Start level 2");
    expect(text).toContain("Replay step 1.1: Calling functions</button>");
  });
});
