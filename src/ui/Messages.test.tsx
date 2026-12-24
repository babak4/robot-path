import { render } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import { run } from "../lang";
import type { Step } from "../steps";
import { step11 as step } from "../steps/step-1-1";
import { step43 } from "../steps/step-4-3";
import { Messages } from "./Messages";
import type { Showing } from "./runState";

const nothing: Showing = {
  robot: step.puzzle.map.robot,
  crates: [],
  holdings: [],
  scanning: false,
  line: null,
  diagnostics: [],
  unsupported: null,
  outcome: null,
  said: null,
};

const html = (showing: Partial<Showing>, next: Step | null = null) =>
  render(
    <Messages
      showing={{ ...nothing, ...showing }}
      solution={step.puzzle.solution}
      success={step.successText}
      next={next}
      onNext={() => {}}
    />,
  );

function errorsFor(source: string) {
  const result = run(source, step.puzzle.commands);
  if (result.kind !== "error") throw new Error("expected an error");
  return result.diagnostics;
}

describe("Messages", () => {
  it("is an empty status region before anything happens", () => {
    expect(html({})).toBe('<div class="messages" role="status"></div>');
  });

  it("writes an error code as rustc does, keeping the backticks", () => {
    const text = html({ diagnostics: errorsFor("turnleft();") });
    expect(text).toContain("error[E0425]: cannot find function `turnleft` in this scope");
    expect(text).toContain("there is no function called turnleft.");
  });

  it("leaves out the code for a syntax error and for a lint", () => {
    expect(html({ diagnostics: errorsFor("walk(1)\nwalk(1);") })).toContain(
      "error: expected `;`, found `walk`",
    );
    expect(html({ diagnostics: errorsFor("walk(4294967296);") })).toContain(
      "error: literal out of range for `u32`",
    );
  });

  it("puts the plain words after their label, as the PRD shows", () => {
    const source = "let crate_a = pick_up();\ngive_to_drone(crate_a);\nscan(&crate_a);";
    const result = run(source, step43.puzzle.commands);
    if (result.kind !== "error") throw new Error("expected an error");
    const text = html({ diagnostics: result.diagnostics });
    expect(text).toContain("error[E0382]: borrow of moved value: `crate_a`");
    expect(text).toContain(
      "<strong>In plain words:</strong> you gave crate_a to the drone on line 2, " +
        "so the robot no longer has it on line 3.",
    );
  });

  it("uses the step's own words on success", () => {
    const text = render(
      <Messages
        showing={{ ...nothing, outcome: { reached: true } }}
        solution={step43.puzzle.solution}
        success={step43.successText}
        next={null}
        onNext={() => {}}
      />,
    );
    expect(text).toContain(`<p>${step43.successText}</p>`);
    expect(text).not.toContain("beacon");
  });

  it("offers to win a cell back only when told to, with the level's summary", () => {
    const shown = (onRemix: (() => void) | null) =>
      render(
        <Messages
          showing={{ ...nothing, outcome: { reached: true } }}
          solution={step.puzzle.solution}
          success={step.successText}
          summary="Level 1 earned 8 cells out of 12."
          onRemix={onRemix}
          next={null}
          onNext={() => {}}
        />,
      );
    expect(shown(() => {})).toContain("Win a cell back</button>");
    expect(shown(null)).not.toContain("Win a cell back");
    expect(shown(null)).toContain('<p class="summary">Level 1 earned 8 cells out of 12.</p>');
  });

  it("lists every error", () => {
    const text = html({ diagnostics: errorsFor("turnleft();\nwalk();") });
    expect(text).toContain("error[E0425]");
    expect(text).toContain("error[E0061]");
  });

  it("says what Ferro does not know yet", () => {
    const text = html({ unsupported: { span: { start: 0, end: 3, line: 1 }, what: "a macro" } });
    expect(text).toContain("Ferro doesn’t know this yet");
    expect(text).toContain(
      "This step does not cover a macro. Ferro cannot tell whether it is right.",
    );
  });

  const cannotTell = "Ferro cannot tell whether it is right.";
  const hash = ["the character #", "In Rust, a comment starts with //."] as const;
  const brackets = [
    "brackets that do not pair up",
    "Check that every opening bracket has a closing one.",
  ] as const;
  const comment = ["a comment with no end", "Close the comment with */."] as const;
  const dot = [
    "a dot after a name",
    "Here, you call a function by its name alone, without a dot.",
  ] as const;
  const main = [
    "the keyword fn",
    "You do not need main here. Write the instructions on their own.",
  ] as const;
  const noBrackets = ["a name with no brackets after it", cannotTell] as const;

  it.each([
    ["# go to the corner", ...hash],
    ["walk(2); # go", ...hash],
    ["walk(3;", ...brackets],
    ["walk(3));", ...brackets],
    ["walk(1); /* go to the corner", ...comment],
    ["ferro.walk(2);", ...dot],
    ["walk(1)\nferro.turn_left();", ...dot],
    ["fn main() {\n    walk(2);\n}", ...main],
    ["walk;", ...noBrackets],
    ["walk as;", ...noBrackets],
    ["struct Rock;", "the keyword struct", cannotTell],
  ])("says exactly this about %j", (source, what, then) => {
    const result = run(source, step.puzzle.commands);
    if (result.kind !== "unsupported") throw new Error(`expected unsupported, got ${result.kind}`);
    const paragraph = /<p>(.*?)<\/p>/s.exec(html({ unsupported: result }))?.[1];
    expect(paragraph).toBe(`This step does not cover ${what}. ${then}`);
  });

  it("says how a run missed the goal", () => {
    const text = html({ outcome: { reached: false, message: "Ferro did not move." } });
    expect(text).toContain("Not there yet");
    expect(text).toContain("Ferro did not move.");
    expect(text).not.toContain("One way to write it");
  });

  it("shows the sample solution after success, and says when no step follows", () => {
    const text = html({ outcome: { reached: true } });
    expect(text).toMatch(/<h2><svg[^>]* aria-hidden="true"[^>]*>.*<\/svg>Step complete<\/h2>/s);
    expect(text).toContain("<p>You reached the beacon.</p>");
    expect(text).toContain("One way to write it");
    expect(text).toContain(step.puzzle.solution);
    expect(text).toContain("That is the last step built so far.");
    expect(text).not.toContain("Next step");
  });

  it("offers the next step when there is one", () => {
    const text = html({ outcome: { reached: true } }, { ...step, id: "1.2" });
    expect(text).toContain("Next step</button>");
    expect(text).not.toContain("last step built");
  });

  it("after a level's last step, offers the level screen in place of the next step", () => {
    const text = render(
      <Messages
        showing={{ ...nothing, outcome: { reached: true } }}
        solution={step.puzzle.solution}
        success={step.successText}
        seeLevel={{ level: 1, open: () => {} }}
        next={{ ...step, id: "2.1" }}
        onNext={() => {}}
      />,
    );
    expect(text).toContain("See how level 1 went</button>");
    expect(text).not.toContain("Next step");
  });
});
