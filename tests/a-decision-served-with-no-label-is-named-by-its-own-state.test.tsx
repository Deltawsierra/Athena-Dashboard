// @vitest-environment jsdom
/**
 * A deployment decision served with no label beside it is named by its own
 * state, for every state the backend has.
 *
 * DecisionPill had no word for `audit_incomplete`, so a deployment held there
 * with no label served read "Not assessed": the words for a deployment with no
 * decision at all. Its vocabulary is held here to the release gate's
 * (components/authority/parts.tsx DECISION_LABELS), so a state added to one and
 * not the other fails. A state neither has is not "Not assessed" either: the
 * deployment has a decision, and this console does not know the word for it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";

import { DECISION_LABELS } from "@/components/authority/parts";
import { DecisionPill, type Decision } from "@/components/mythos/atoms";

afterEach(cleanup);

function pill(decision: Decision, label?: string) {
  const { container } = render(<DecisionPill decision={decision} label={label} />);
  return container.firstElementChild as HTMLElement;
}

describe("a decision with no label served", () => {
  for (const state of Object.keys(DECISION_LABELS)) {
    it(`${state}: is named, and never read as a deployment with no decision`, () => {
      const words = pill(state as Decision).textContent ?? "";
      expect(words).not.toBe("");
      expect(words).not.toBe("Not assessed");
    });
  }

  it("audit_incomplete says so, and is not drawn in the green of a ready decision", () => {
    const shown = pill("audit_incomplete");
    expect(shown.textContent).toBe("Audit incomplete");
    expect(shown.className).not.toMatch(/emerald/);
    expect(shown.className).not.toBe(pill(null).className);
  });

  it("a state this console does not know is named by its own word, said to be unknown here, and never drawn as good", () => {
    const shown = pill("held_for_review" as Decision);
    expect(shown.textContent).toBe("held_for_review (not known here)");
    expect(shown.className).toBe(pill(null).className);
    // With the backend's own label beside it, the label is the word.
    expect(pill("held_for_review" as Decision, "Held for review").textContent).toBe("Held for review (not known here)");
  });

  it("no decision at all still reads as not assessed, and a label the backend served is drawn as served", () => {
    expect(pill(null).textContent).toBe("Not assessed");
    expect(pill("audit_incomplete", "Audit not finished").textContent).toBe("Audit not finished");
  });
});
