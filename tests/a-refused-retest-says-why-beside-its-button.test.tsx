// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import RetestPanel from "@/components/RetestPanel";
import { queryClient } from "@/lib/queryClient";

/**
 * A retest the server did not send (server/retest-authority.ts) says why on the page, beside
 * the finding it was pressed for, and keeps saying it: a notice that goes away by itself is not
 * where a person looks for what to do. The next press takes it away and asks again. A retest
 * that may be running is never said to be refused.
 */
const REFUSED = "Not started: Engagement #7 is paused at Athena-Backend, so testing is not authorised. Nothing was sent. Set it to running there first.";
const twin = (id: number) => ({ id, runId: "run-1", findingType: "sql_injection", target: "https://acme.example/", endpoint: "https://acme.example/login", severity: "high", detail: "", capturedAt: null });
let answer: [number, unknown] = [409, { error: REFUSED, reason: "engagement_not_running" }];

afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });

function mount() {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const [status, body] = init?.method === "POST" ? answer : String(url).endsWith("/decisions") ? [200, { decisions: [twin(7), twin(8)], truncated: false, detail: "" }] : [200, { retests: [] }];
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
  render(<QueryClientProvider client={queryClient}><RetestPanel testId="t1" /></QueryClientProvider>);
}
const beside = (id: number) => within(screen.getByTestId(`decision-${id}`)).queryByTestId(`text-retest-refused-${id}`);

describe("a retest that was not sent", () => {
  it("says why and what to do beside its own button, until it is pressed again", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("button-retest-7"));
    await waitFor(() => expect(beside(7)?.textContent).toBe(REFUSED));
    expect(beside(7)?.getAttribute("role")).toBe("status");
    expect(beside(8)).toBeNull();
    expect((screen.getByTestId("button-retest-7") as HTMLButtonElement).disabled).toBe(false);
    answer = [200, { answer: "verdict", twinId: 7, verdict: "closed", detail: "not reported again", engineRunId: "rt-1" }];
    fireEvent.click(screen.getByTestId("button-retest-7"));
    await waitFor(() => expect(beside(7)).toBeNull());
  });

  it("one that may be running is not said to be refused", async () => {
    answer = [503, { error: "the engine did not answer in time", reason: "retest_unanswered", mayStillBeRunning: true }];
    mount();
    fireEvent.click(await screen.findByTestId("button-retest-7"));
    await waitFor(() => expect((screen.getByTestId("button-retest-7") as HTMLButtonElement).disabled).toBe(false));
    expect(beside(7)).toBeNull();
  });
});
