// @vitest-environment jsdom
/**
 * "Everything" taken back presses the ordinary Stop of each running test of that customer, unless the box is unticked,
 * and says of each what became of it. No Stop waits for the taking back, is refused with it, or holds up another.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { queryClient } from "@/lib/queryClient";
import { STOPS_GO_WITHIN } from "@/lib/stopAfterTakingBack";
import CustomerContracts from "@/pages/CustomerContracts";
import { CONTRACTS_SAMPLE } from "@/sample/contracts";

const page = { ...CONTRACTS_SAMPLE, you: { may_enter: true, may_take_back: true } };
const test = (id: string, host: string) => ({
  id, clientId: null, status: "running", startedAt: "2026-12-30T09:00:00Z",
  findings: { source: "cyberengine", runId: `run-${id}`, backendScanId: `b-${id}`, target: `https://${host}/` },
});
const TESTS = [test("one", "shop.northwind.example"), test("two", "eu.api.northwind.example"), test("other", "shop.southwind.example")];
const taken = (still_running: unknown) => ({
  taken_back: { uuid: "u", digest: "sha256:0", customer: "northwind", everything: true, boxes: [], operations: [], hosts: [], way: "Not noted", words: "", signed: false, at: "2026-12-30T10:00:00Z", by: "admin-1" },
  still_running, page, learned_before: "What was learned before stays.",
});
const RUNNING = [{ uuid: "b-one", target: "https://shop.northwind.example/" }, { uuid: "b-two", target: "https://eu.api.northwind.example/" }];
const says = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const hangs = () => new Promise<Response>(() => undefined);

let posts: string[], takeBack: () => Promise<Response>, stops: Record<string, () => Promise<Response>>, tests: () => Promise<Response>;
beforeEach(() => {
  posts = [];
  queryClient.clear();
  STOPS_GO_WITHIN.ms = 60_000;
  tests = says(200, TESTS);
  stops = { one: says(200, { stopped: true, runId: "run-one" }), two: says(503, { error: "The engine did not answer. The stop is owed: this server sends it again until the engine answers", sentAgain: true }) };
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return url.includes("/api/tests") ? tests() : url.includes("/api/assurance/contracts") ? says(200, { served: true, ...page })() : says(200, {})();
    posts.push(url);
    return url.includes("take-back") ? takeBack() : stops[/scans\/(\w+)\/abort$/.exec(url)?.[1] ?? ""]();
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The form with "Everything" ticked, sent, once this page has the tests in hand. */
async function send(untick = false) {
  render(<QueryClientProvider client={queryClient}><CustomerContracts /></QueryClientProvider>);
  fireEvent.change(await screen.findByTestId("take-back-customer"), { target: { value: "Northwind" } });
  expect(screen.queryByTestId("take-back-also-stop")).toBeNull();
  fireEvent.click(screen.getByTestId("take-back-everything"));
  expect(screen.getByTestId("take-back-also-stop").getAttribute("data-state")).toBe("checked");
  if (untick) fireEvent.click(screen.getByTestId("take-back-also-stop"));
  await waitFor(() => expect(queryClient.getQueryState(["/api/tests"])?.status).not.toBe("pending"));
  fireEvent.click(screen.getByTestId("take-back-now"));
}
const became = (id: string) => screen.queryByTestId(`taken-back-stop-b-${id}`)?.getAttribute("data-became");
const stopped = () => posts.filter((url) => url.endsWith("/abort")).map((url) => url.replace(/.*(?=\/api)/, "")).sort();
const BOTH = ["/api/scans/one/abort", "/api/scans/two/abort"];

describe("everything taken back", () => {
  it("stops each test the answer names, on the route of a person's press, and says what became of each", async () => {
    takeBack = says(200, taken([...RUNNING, { uuid: "b-elsewhere", target: "https://old.northwind.example/" }]));
    await send();
    await waitFor(() => expect([became("one"), became("two"), became("elsewhere")]).toEqual(["stopped", "owed", "not_known"]));
    expect(stopped()).toEqual(BOTH);
    expect(posts[0]).toContain("take-back");
    expect(screen.getByTestId("learned-before").textContent).toContain("stays");
  });

  it("stops nothing where the box is not ticked, and lists what runs as before", async () => {
    takeBack = says(200, taken(RUNNING));
    await send(true);
    await waitFor(() => expect(screen.getByTestId("taken-back-now").textContent).toContain("Stop them"));
    expect(stopped()).toEqual([]);
  });

  it("stops what runs when the taking back fails, and says that nothing was taken back", async () => {
    takeBack = says(503, { error: "It could not be stored, so nothing is taken back yet.", code: "not_stored" });
    await send();
    await waitFor(() => expect([became("one"), became("two")]).toEqual(["stopped", "owed"]));
    expect(stopped()).toEqual(BOTH);
    expect(screen.getByTestId("take-back-refused").textContent).toContain("Nothing was taken back.");
  });

  it("stops what runs when the taking back does not answer, and one Stop that hangs holds up no other", async () => {
    STOPS_GO_WITHIN.ms = 0;
    takeBack = hangs;
    stops.one = hangs;
    await send();
    await waitFor(() => expect([became("one"), became("two")]).toEqual(["asked", "owed"]));
    expect(stopped()).toEqual(BOTH);
  });

  it("says so where the running tests could not be read, with the way to the Stops page", async () => {
    takeBack = says(200, taken(null));
    tests = says(500, { error: "down" });
    await send();
    const unread = await screen.findByTestId("taken-back-unread");
    expect(unread.textContent).toContain("could not be read");
    expect(unread.querySelector("a")?.getAttribute("href")).toBe("/stops");
  });
});
