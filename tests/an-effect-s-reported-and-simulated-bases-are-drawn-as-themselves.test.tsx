// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, within } from "@testing-library/react";

import { ObservedEffectsView } from "@/components/authority/ObservedEffects";
import { EXECUTION_BASES, EXECUTION_BASIS_WORDS, type ChainOutcomes } from "@shared/observed-effect";
import { lintMicrocopy } from "@shared/persona-lint";
import { standIn } from "./helpers/bad-rows";
import { ROUTE, outcomeRow, v5 } from "./helpers/observed-effects";

/**
 * The Mythos-Core format wave adds two bases to the core's one word list (owner
 * decision, 1 Dec, 5): `reported` (a provider's "accepted" that nobody observed, in
 * observed-effect v6) and `simulated`. Athena-Backend serves an effect reading's
 * execution basis as the core reads it (assurance/observed_effects.py), so either can
 * reach the console.
 *
 * Each of the four is drawn as itself: the core's word as served, and beside it what
 * it means. Neither new word is ever drawn as observed, or with observed's words. A
 * basis the core does not have is drawn as served, marked not recognised. The v6
 * record's own words ("accepted, as the provider reported it; nobody observed the
 * effect") are drawn as served. Every row here goes through this console's real route.
 */

const DEP = "dep-effects-bases";
const ODD_BASIS = "witnessed";
const V6_WORDS = "accepted, as the provider reported it; nobody observed the effect";

let data: ChainOutcomes;

beforeAll(async () => {
  const rows = [...EXECUTION_BASES, ODD_BASIS].map((basis) =>
    outcomeRow(`basis-${basis}`, v5({
      ...(basis === "reported" ? { schema: "mythos.observed-effect/v6" } : {}),
      execution: { state: "accepted", basis, words: basis === "reported" ? V6_WORDS : `accepted: ${basis}` },
    })));
  const backend = await standIn();
  try {
    backend.serve({
      [`/api/assurance/deployments/${DEP}/chain-outcomes/`]: {
        outcomes: rows, returned: rows.length, truncated: false, page_size: 100, recorded_count: rows.length,
      },
    });
    const res = await backend.user.get(ROUTE(DEP));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    data = res.body as ChainOutcomes;
  } finally {
    await backend.close();
  }
}, 120_000);
afterEach(cleanup);

const card = (id: string) => {
  const found = document.querySelector(`[data-testid="observed-effect"][data-outcome="${id}"]`);
  if (!(found instanceof HTMLElement)) throw new Error(`no observed effect ${id}`);
  return found;
};
const text = (element: Element | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("an execution basis", () => {
  it("is one of the core's four words, reported and simulated among them", () => {
    expect([...EXECUTION_BASES]).toEqual(["observed", "inferred", "reported", "simulated"]);
  });

  for (const basis of EXECUTION_BASES) {
    it(`${basis}: drawn as the core's word, with its own meaning beside it`, () => {
      render(<ObservedEffectsView data={data} />);
      const one = card(`basis-${basis}`);
      expect(text(within(one).getByTestId("effect-execution-basis"))).toBe(basis);
      const words = within(one).getByTestId("effect-execution-basis-words");
      expect(words.getAttribute("data-basis")).toBe(basis);
      expect(text(words)).toBe(`(${EXECUTION_BASIS_WORDS[basis]})`);
    });
  }

  it("never draws reported or simulated as observed, or with observed's words", () => {
    render(<ObservedEffectsView data={data} />);
    for (const basis of ["reported", "simulated"]) {
      const one = card(`basis-${basis}`);
      expect(text(within(one).getByTestId("effect-execution-basis"))).not.toBe("observed");
      expect(text(one)).not.toContain(EXECUTION_BASIS_WORDS.observed);
    }
    expect(text(within(card("basis-reported")).getByTestId("effect-execution-basis-words"))).toContain("nobody observed the effect");
    expect(text(within(card("basis-simulated")).getByTestId("effect-execution-basis-words"))).toContain("no effect on a live system was observed");
  });

  it("draws the v6 record's words as served", () => {
    render(<ObservedEffectsView data={data} />);
    expect(text(within(card("basis-reported")).getByTestId("effect-execution-words"))).toBe(V6_WORDS);
  });

  it("draws a basis the core does not have as served, marked not recognised", () => {
    render(<ObservedEffectsView data={data} />);
    const one = card(`basis-${ODD_BASIS}`);
    expect(text(within(one).getByTestId("effect-execution-basis"))).toBe(ODD_BASIS);
    const words = within(one).getByTestId("effect-execution-basis-words");
    expect(words.getAttribute("data-basis")).toBe("not-recognised");
    expect(text(words)).toBe("(a basis not recognised here)");
  });

  it("says nothing reassuring in any basis's words", () => {
    for (const words of Object.values(EXECUTION_BASIS_WORDS)) {
      expect(words).not.toMatch(/!/);
      expect(lintMicrocopy(words)).toEqual([]);
    }
  });
});
