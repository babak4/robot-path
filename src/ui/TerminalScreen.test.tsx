import { render } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import { step0 } from "../steps/step-0";
import { EndingScreen } from "./EndingScreen";
import { TerminalScreen } from "./TerminalScreen";

describe("TerminalScreen", () => {
  const html = render(
    <TerminalScreen
      step={step0}
      next={null}
      onNext={() => {}}
      onEnding={() => {}}
      status={null}
      onSolved={() => {}}
      finishesLevel={false}
    />,
  );

  it("shows the subject, the free link, the goal and the first task", () => {
    expect(html).toContain("Compiling and running");
    expect(html).toContain("Read the Rust docs (free)");
    expect(html).toContain("Build Ferro’s first program, and run it.");
    expect(html).toContain("Task 1 of 8");
    expect(html).toContain("Type <code>help</code>");
    expect(html).toContain("<code>rustup --version</code>");
  });

  it("offers its hint free, and keeps the checklist for the end", () => {
    expect(html).toContain("Hint (free)");
    expect(html).not.toContain("cell");
    expect(html).not.toContain("on your own computer");
  });
});

describe("EndingScreen", () => {
  const html = render(<EndingScreen status={null} />);

  it("has the replies, all six crew logs and both checklists for each system", () => {
    const replies = [...html.matchAll(/<dd>(.*?)<\/dd>/g)].map(([, says]) => says);
    expect(replies.at(-1)).toBe("Signal received. Going home.");
    for (const day of [1, 3, 5, 8, 12, 15]) expect(html).toContain(`Day ${day}.`);
    expect(html.match(/<summary>(macOS|Windows|Linux)<\/summary>/g)).toHaveLength(6);
  });
});
