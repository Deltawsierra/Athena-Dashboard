// @vitest-environment jsdom
/**
 * Which recorded chains cite an observed effect, on the effect's own card.
 *
 * A chain names the effect it cites, and nothing said the other direction: a person
 * looking at an effect could not see whether any chain rests on it. The chain list
 * stops at the newest hundred, so it is asked of the backend, one effect at a time, on
 * a press (client/src/components/authority/CitingChains.tsx).
 *
 * Nothing is asked before the press and one press asks once; one effect's chains are
 * open at a time, and opening another's cancels the first. No chain is said only when
 * the backend says none: a failed read, a backend that does not serve it and a list
 * that could not be read are each said as that.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import AuthorityChainsScreen from "@/components/authority/AuthorityChains";
import { CitingChainsView } from "@/components/authority/CitingChains";
import { getQueryFn, queryClient as appQueryClient } from "@/lib/queryClient";
import type { CitingChain, CitingChains } from "@shared/citing-chains";
import type { ChainOutcomes } from "@shared/observed-effect";
import { NOT_A_LIST } from "@shared/unreadable-rows";
import { CITING_ROUTE, DEP, EFFECT, OTHER_EFFECT } from "./helpers/citing-chains";
import { hostileText } from "./helpers/observed-effects";

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const chain = (uuid: string, over: Partial<CitingChain> = {}): CitingChain => ({
  uuid, workflow: "refunds", effect: "refund issued", verdict: "proven", standing: true, recordedAt: "2026-11-02T10:05:00+00:00", ...over,
});
const answer = (chains: CitingChain[], over: Partial<CitingChains> = {}): CitingChains => ({
  effectOutcomeId: EFFECT, effectRecorded: true, matchingCount: chains.length, standingCount: chains.filter((one) => one.standing).length,
  returned: chains.length, truncated: false, pageSize: 100, chains, ...over,
});
const view = (data: CitingChains) => {
  render(<CitingChainsView data={data} deployment={DEP} />);
  return screen.getByTestId("citing-chains");
};

describe("the chains that cite an effect, as the backend answered them", () => {
  it("each names its workflow, its effect, its verdict, whether it is in force and when it was recorded, and links to the reach map", () => {
    const shown = view(answer([chain("ch-2"), chain("ch-1", { standing: false, verdict: "unproven" }), chain("ch-0", { standing: null, verdict: "odd" })]));
    const rows = within(shown).getAllByTestId("citing-chain");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toMatch(/refunds.*refund issued.*Proven.*In force for its effect.*2026-11-02T10:05:00/);
    expect(rows[1].textContent).toMatch(/Unproven.*Superseded by a later chain/);
    expect(rows[2].textContent).toMatch(/verdict not recognised here: odd.*whether it is in force was not said/);
    expect(within(rows[0]).getByRole("link").getAttribute("href")).toBe(`/authority/reach?deployment=${DEP}&chain=ch-2`);
    expect(shown.textContent).toContain("A chain that cites the same gate decision and not this effect is not listed.");
  });

  it("two chains in force on one effect say neither is proven by it", () => {
    expect(view(answer([chain("ch-2"), chain("ch-1")])).textContent).toContain(
      "2 chains in force cite this effect. One observation proves one chain, so neither is proven by it.",
    );
    cleanup();
    expect(view(answer([chain("ch-3"), chain("ch-2"), chain("ch-1")])).textContent).toContain(
      "3 chains in force cite this effect. One observation proves one chain, so none of them is proven by it.",
    );
    cleanup();
    // One in force beside a superseded one: nothing to warn of.
    expect(view(answer([chain("ch-2"), chain("ch-1", { standing: false })])).textContent).not.toContain("One observation proves one chain");
  });

  it("more in force than the page shows is said from the backend's count, not from the rows", () => {
    const shown = view(answer([chain("ch-9")], { matchingCount: 140, standingCount: 2, truncated: true }));
    expect(shown.textContent).toContain("Showing the newest 1 of 140.");
    expect(shown.textContent).toContain("2 chains in force cite this effect.");
  });

  it("an effect nothing cites says so, and only when the backend says none", () => {
    expect(view(answer([])).textContent).toContain("No recorded chain cites this effect.");
    for (const over of [
      { matchingCount: null }, { matchingCount: 3 }, { matchingCount: 0, unreadable: { chains: 2 } }, { matchingCount: null, unreadable: { chains: NOT_A_LIST } },
    ] as Array<Partial<CitingChains>>) {
      cleanup();
      const shown = view(answer([], over));
      expect(shown.textContent, JSON.stringify(over)).not.toContain("No recorded chain cites this effect.");
      expect(shown.textContent, JSON.stringify(over)).toMatch(/could not be read|did not say how many|counts 3/);
    }
  });

  it("an id the deployment holds no effect under is said beside the chains that cite it", () => {
    const shown = view(answer([chain("ch-1")], { effectRecorded: false }));
    expect(shown.textContent).toContain("Athena-Backend holds no observed effect under this id for this deployment.");
    expect(within(shown).getAllByTestId("citing-chain")).toHaveLength(1);
    cleanup();
    expect(view(answer([], { effectRecorded: null })).textContent).toContain("did not say whether it holds this effect");
  });

  it("a name longer than its line wraps inside the card, whatever the backend serves", () => {
    const shown = view(answer([chain("ch-1", { workflow: "w".repeat(300), effect: "e".repeat(300) })]));
    for (const name of ["w".repeat(300), "e".repeat(300)]) {
      expect(within(shown).getByText(name, { exact: false }).closest(".break-all"), name.slice(0, 3)).not.toBeNull();
    }
  });

  it("what a chain names is text", () => {
    const shown = view(answer([chain(`ch"><img src=x>`, { workflow: hostileText("workflow"), effect: hostileText("effect") })]));
    expect(shown.querySelector("script, img")).toBeNull();
    expect(within(shown).getByRole("link").getAttribute("href")).toBe(`/authority/reach?deployment=${DEP}&chain=${encodeURIComponent(`ch"><img src=x>`)}`);
  });
});

describe("the control on each effect", () => {
  const row = (outcomeId: string | null) => ({
    uuid: `row-${outcomeId}`, outcomeId, workflow: "refunds", status: "held", statusLabel: "Held", evidenceKind: "observed_effect",
    evidenceKindLabel: "Observed effect", observerEngine: "achilles-effect", basisInForce: "demonstrated", signed: true,
    observedAt: null, recordedAt: null, effect: { served: "none" as const }, recipients: null,
  });
  const EFFECTS: ChainOutcomes = {
    outcomes: [row(EFFECT), row(OTHER_EFFECT), row(null)], returned: 3, truncated: false, pageSize: 100, recordedCount: 3, matchingCount: 3, next: null,
  };
  interface Asked { url: string; signal?: AbortSignal; answer: (status: number, body: unknown) => Promise<void> }

  /** The chains screen, its two own reads answered; each citing read waits for the test to answer it. */
  async function mount(deployment = DEP) {
    const asked: Asked[] = [];
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (String(url).endsWith("/authority-chains")) return Promise.resolve(json(503, { error: "not read in this test" }));
      if (String(url).endsWith("/chain-outcomes")) return Promise.resolve(json(200, EFFECTS));
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        asked.push({ url: String(url), signal: init?.signal ?? undefined, answer: (status, body) => act(async () => { resolve(json(status, body)); }) });
      });
    }));
    const defaults = appQueryClient.getDefaultOptions();
    const client = new QueryClient({ defaultOptions: { ...defaults, queries: { ...defaults.queries, queryFn: getQueryFn({ on401: "throw" }) } } });
    const mounted = render(<QueryClientProvider client={client}><AuthorityChainsScreen deployment={deployment} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getAllByTestId("observed-effect")).toHaveLength(3));
    const card = (at: number) => screen.getAllByTestId("observed-effect")[at];
    const press = (at: number) => fireEvent.click(within(card(at)).getByTestId("button-citing-chains"));
    return { asked, card, press, mounted };
  }

  it("asks nothing until it is pressed, asks once for a press, and draws the answer on that card alone", async () => {
    const { asked, card, press } = await mount();
    expect(asked).toEqual([]);
    expect(within(card(0)).getByTestId("button-citing-chains").textContent).toBe("Show the chains that cite this effect");
    press(0);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].url).toBe(CITING_ROUTE(DEP, EFFECT));
    expect(within(card(0)).getByTestId("read-loading").textContent).toBe("Reading the chains that cite this effect…");
    await asked[0].answer(200, answer([chain("ch-2"), chain("ch-1", { standing: false })]));
    await waitFor(() => expect(within(card(0)).getAllByTestId("citing-chain")).toHaveLength(2));
    expect(within(card(1)).queryByTestId("citing-chains")).toBeNull();
    expect(asked).toHaveLength(1);
    // Closed again, and nothing is asked for that.
    press(0);
    expect(within(card(0)).queryByTestId("citing-chains")).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("one effect's chains are open at a time: opening another's cancels the read still going", async () => {
    const { asked, card, press, mounted } = await mount();
    press(0);
    await waitFor(() => expect(asked).toHaveLength(1));
    press(1);
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1].url).toBe(CITING_ROUTE(DEP, OTHER_EFFECT));
    await waitFor(() => expect(asked[0].signal!.aborted).toBe(true));
    expect(asked[1].signal!.aborted).toBe(false);
    expect(within(card(0)).queryByTestId("citing-chains-section")).toBeNull();
    // Leaving the screen cancels the one still going.
    mounted.unmount();
    await waitFor(() => expect(asked[1].signal!.aborted).toBe(true));
  });

  it("a read that failed is unknown, never no chain, and is asked again only on a press", async () => {
    const { asked, card, press } = await mount();
    press(0);
    await waitFor(() => expect(asked).toHaveLength(1));
    await asked[0].answer(503, { error: "the Athena control plane answered 500: this is unknown, and not empty" });
    const said = await within(card(0)).findByTestId("read-error");
    expect(said.textContent).toContain("Could not read the chains that cite this effect: the Athena control plane answered 500: this is unknown, and not empty");
    expect(card(0).textContent).toContain("Whether any chain cites it is not known.");
    expect(card(0).textContent).not.toContain("No recorded chain cites this effect.");
    expect(asked).toHaveLength(1);
    fireEvent.click(within(card(0)).getByTestId("button-citing-again"));
    await waitFor(() => expect(asked).toHaveLength(2));
    await asked[1].answer(200, answer([]));
    await waitFor(() => expect(card(0).textContent).toContain("No recorded chain cites this effect."));
  });

  it("a backend without the read is said not to serve it, never as no chains; a deployment not shown to this person is said as that", async () => {
    const { asked, card, press } = await mount();
    press(0);
    await waitFor(() => expect(asked).toHaveLength(1));
    await asked[0].answer(404, { code: "citing_chains_not_served", error: "Athena-Backend does not serve this read yet." });
    const said = await within(card(0)).findByTestId("citing-not-served");
    expect(said.textContent).toContain("Athena-Backend does not serve this read yet");
    expect(card(0).textContent).not.toContain("No recorded chain cites this effect.");
    press(1);
    await waitFor(() => expect(asked).toHaveLength(2));
    await asked[1].answer(404, { code: "deployment_not_found", error: "Athena-Backend shows you no such deployment: No Deployment matches the given query." });
    expect((await within(card(1)).findByTestId("read-error")).textContent).toContain("Athena-Backend shows you no such deployment");
    expect(within(card(1)).queryByTestId("citing-not-served")).toBeNull();
  });

  it("an answer that is not one is said to be unreadable, never as none", async () => {
    const { asked, card, press } = await mount();
    press(0);
    await waitFor(() => expect(asked).toHaveLength(1));
    await asked[0].answer(200, ["ch-1"]);
    await waitFor(() => expect(card(0).textContent).toContain("The answer could not be read"));
    expect(card(0).textContent).not.toContain("No recorded chain cites this effect.");
  });

  it("an effect with no id says its chains cannot be looked up, and offers no press", async () => {
    const { card } = await mount();
    expect(within(card(2)).queryByTestId("button-citing-chains")).toBeNull();
    expect(card(2).textContent).toContain("no id served, so its chains cannot be looked up");
  });
});
