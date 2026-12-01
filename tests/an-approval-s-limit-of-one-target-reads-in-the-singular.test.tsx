// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, within } from "@testing-library/react";

import { ObservedEffectsView } from "@/components/authority/ObservedEffects";
import type { ChainOutcomes } from "@shared/observed-effect";
import { standIn } from "./helpers/bad-rows";
import { APPROVAL_WINDOWED, DEP, ROUTE, servedByPath } from "./helpers/observed-effects";

/**
 * An approval's limit per window is said in the singular when it is one: "at
 * most 1 target per 60 s", never "1 targets". Any other number, and a limit
 * not served, keep the plural. The figure itself is drawn as served.
 *
 * The answer is this console's own route's (as in
 * tests/an-observed-effect-shows-its-binding-its-execution-and-what-is-keyed.test.tsx),
 * with the windowed approval's limit set before it is drawn.
 */

let served: ChainOutcomes;

beforeAll(async () => {
  const backend = await standIn();
  try {
    backend.serve(servedByPath());
    const res = await backend.user.get(ROUTE(DEP));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    served = res.body as ChainOutcomes;
  } finally {
    await backend.close();
  }
}, 120_000);
afterEach(cleanup);

const text = (element: Element | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The served answer with the windowed approval's limit and window set as given. */
function withLimit(maxTargets: number | null, windowS: number | null): ChainOutcomes {
  const copy = structuredClone(served);
  let set = 0;
  for (const row of copy.outcomes) {
    if (row.effect.served !== "reading") continue;
    for (const approval of row.effect.reading.toolBinding?.approvals ?? []) {
      if (approval.approval !== APPROVAL_WINDOWED) continue;
      approval.maxTargets = maxTargets;
      approval.windowS = windowS;
      set += 1;
    }
  }
  expect(set).toBeGreaterThan(0);
  return copy;
}

const limitOfWindowed = () => {
  const row = document.querySelector(`[data-testid="binding-approval"][data-approval="${APPROVAL_WINDOWED}"]`);
  if (!(row instanceof HTMLElement)) throw new Error("no windowed approval drawn");
  return text(within(row).getByTestId("approval-limit"));
};

describe("an approval's limit per window", () => {
  it("one target: singular", () => {
    render(<ObservedEffectsView data={withLimit(1, 60)} />);
    expect(limitOfWindowed()).toBe("at most 1 target per 60 s");
  });

  it("two targets: plural", () => {
    render(<ObservedEffectsView data={withLimit(2, 60)} />);
    expect(limitOfWindowed()).toBe("at most 2 targets per 60 s");
  });

  it("no targets: plural", () => {
    render(<ObservedEffectsView data={withLimit(0, 60)} />);
    expect(limitOfWindowed()).toBe("at most 0 targets per 60 s");
  });

  it("a limit not served beside a window that is: said as not served, the noun plural", () => {
    render(<ObservedEffectsView data={withLimit(null, 60)} />);
    expect(limitOfWindowed()).toBe("at most (not served) targets per 60 s");
  });
});
