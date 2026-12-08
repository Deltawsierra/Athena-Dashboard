// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, within } from "@testing-library/react";

import { ObservedEffectsView } from "@/components/authority/ObservedEffects";
import { EXECUTION_BASIS_WORDS, executionStandingWords, type ChainOutcomes } from "@shared/observed-effect";
import { lintMicrocopy } from "@shared/persona-lint";
import { standIn } from "./helpers/bad-rows";
import { ROUTE, outcomeRow, v5 } from "./helpers/observed-effects";

/**
 * Observed-effect v6 (Athena-Backend 5f42643, pin 13d721c) signs an execution a
 * provider accepted and nobody observed as state `accepted`, basis `reported`. Its
 * standing is said in this console's words beside the backend's own: "accepted, as the
 * provider reported it; nobody observed the effect", whatever the served words read,
 * so a reported acceptance is never read as an observed one. Each pair of a state and
 * a basis the core has reads the same way; where either is not one the core has, or
 * was not served, nothing is said in its place. Every row goes through this console's
 * real route.
 */

const DEP = "dep-effects-standing";
const V6 = "accepted, as the provider reported it; nobody observed the effect";
const ROWS: [string, Record<string, unknown>][] = [
  ["v6-reported", { schema: "mythos.observed-effect/v6", execution: { state: "accepted", basis: "reported", words: "words the backend served" } }],
  ["v5-observed", { execution: { state: "accepted", basis: "observed", words: "as signed" } }],
  ["committed-simulated", { execution: { state: "committed", basis: "simulated", words: "w" } }],
  ["odd-basis", { execution: { state: "accepted", basis: "witnessed", words: "w" } }],
  ["odd-state", { execution: { state: "mostly_done", basis: "reported", words: "w" } }],
  ["no-basis", { execution: { state: "accepted", basis: null, words: "w" } }],
];

let data: ChainOutcomes;

beforeAll(async () => {
  const rows = ROWS.map(([id, over]) => outcomeRow(id, v5(over)));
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
const standing = (id: string) => within(card(id)).queryByTestId("effect-execution-standing");

describe("an execution's standing", () => {
  it("v6, accepted and reported: said as accepted, as the provider reported it, and that nobody observed the effect", () => {
    render(<ObservedEffectsView data={data} />);
    expect(text(standing("v6-reported"))).toBe(`Standing: ${V6}`);
    expect(text(within(card("v6-reported")).getByTestId("effect-execution-words"))).toBe("words the backend served");
  });

  it("every other pair the core has reads its state, then its basis's own words", () => {
    render(<ObservedEffectsView data={data} />);
    expect(text(standing("v5-observed"))).toBe(`Standing: accepted, ${EXECUTION_BASIS_WORDS.observed}`);
    expect(text(standing("committed-simulated"))).toBe(`Standing: committed, ${EXECUTION_BASIS_WORDS.simulated}`);
  });

  it("is not said where the state or the basis is not one the core has, or was not served", () => {
    render(<ObservedEffectsView data={data} />);
    expect(standing("odd-basis")).toBeNull();
    expect(standing("odd-state")).toBeNull();
    expect(standing("no-basis")).toBeNull();
    expect(executionStandingWords(null, "reported")).toBeNull();
  });

  it("says nothing the copy rules refuse", () => {
    expect(lintMicrocopy(V6)).toEqual([]);
    expect(executionStandingWords("accepted", "reported")).toBe(V6);
  });
});
