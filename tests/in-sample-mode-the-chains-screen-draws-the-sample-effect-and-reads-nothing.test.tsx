// @vitest-environment jsdom
/**
 * In a sample build the chains screen draws the sample's one observed effect, with the
 * approvals behind it and the chains that cite it, marked as sample on the page and on
 * the card, and reads no record. Outside one, nothing of the sample can be reached.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { getQueryFn, queryClient as appQueryClient } from "@/lib/queryClient";
import Authority from "@/pages/Authority";
import { SAMPLE_LABEL, effectsSample } from "@/sample";

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** The page at the chains screen, over a server that answers these; every address it asked for. */
function mount(answer: (url: string) => [number, unknown] = () => [503, { error: "no control plane is configured" }], path = "/authority/chains") {
  const reads: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    reads.push(String(url));
    const [status, body] = answer(String(url));
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  }));
  const client = new QueryClient({
    defaultOptions: { ...appQueryClient.getDefaultOptions(), queries: { ...appQueryClient.getDefaultOptions().queries, queryFn: getQueryFn({ on401: "throw" }) } },
  });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook} searchHook={location.searchHook}><Authority params={{ screen: "chains" }} /></Router>
    </QueryClientProvider>,
  );
  return reads;
}

describe("the chains screen in a sample build", () => {
  it("draws one effect with one tied and one older approval, marked as sample on the page and on the card", () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    mount();
    expect(screen.getByTestId("sample-mode-banner").textContent).toContain(SAMPLE_LABEL);
    const [card, ...others] = screen.getAllByTestId("observed-effect");
    expect(others).toEqual([]);
    // On the card itself, so a crop of it keeps the label.
    expect(within(card).getByTestId("sample-panel-label").textContent).toBe(SAMPLE_LABEL);
    expect(within(card).getAllByTestId("approval-recipient").map((one) => one.getAttribute("data-tied"))).toEqual(["tied", "untied"]);
    expect(screen.getByTestId("sample-effects-scope").textContent).toBe(
      "The sample holds one observed effect and the chains that cite it. The list of recorded chains has no sample, and the reach map draws its one sample path for either chain.",
    );
  });

  it("lists the two chains that cite it on a press, one superseded, inside the marked card", () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    mount();
    expect(screen.queryByTestId("citing-chain")).toBeNull();
    fireEvent.click(screen.getByTestId("button-citing-chains"));
    const chains = within(screen.getByTestId("observed-effect")).getAllByTestId("citing-chain");
    expect(chains.map((one) => one.textContent)).toEqual([
      expect.stringMatching(/Proven.*In force for its effect/), expect.stringMatching(/Unproven.*Superseded by a later chain/),
    ]);
    fireEvent.click(screen.getByTestId("button-citing-chains"));
    expect(screen.queryByTestId("citing-chain")).toBeNull();
  });

  it("reads no chain, no outcome and no citing chain for it", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const reads = mount(undefined, "/authority/chains?deployment=dep-1");
    fireEvent.click(screen.getByTestId("button-citing-chains"));
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await new Promise((done) => setTimeout(done, 0));
    expect(reads.filter((url) => /authority-chains|chain-outcomes|citing-chains/.test(url))).toEqual([]);
  });

  it("outside a sample build nothing is marked or drawn as sample, and the figures cannot be asked for", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "");
    const reads = mount();
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    expect(screen.queryByTestId("sample-mode-banner")).toBeNull();
    expect(screen.queryByTestId("observed-effect")).toBeNull();
    expect(() => effectsSample()).toThrow(/sample mode is off/);
  });
});
