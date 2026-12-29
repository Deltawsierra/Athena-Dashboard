// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { OWED_STOP_READ } from "@/components/OwedStop";
import { timeOf } from "@/components/OwedPauses";
import { queryClient } from "@/lib/queryClient";
import AthenaScan from "@/pages/AthenaScan";
import PentestScan from "@/pages/PentestScan";
import { saidOfRun, type RunStop } from "@shared/product-stops";

/**
 * SAFETY: a Stop that nobody answered is said to be owed on the page of its scan for as long as it is, in the words
 * /stops has for it and from the same answer: to who opens the page and pressed nothing, and after a reload.
 */
const AT = "2026-01-02T03:04:05.000Z", MINE = "t-1", RUN = "run-1";
const owed = (over: Partial<RunStop> = {}): RunStop => ({
  runId: RUN, testId: MINE, target: "https://a.invalid/", retest: false,
  last: { state: "sending_again", pressedAt: AT, since: null, count: null, timesSent: 7, why: "it answered 503", notes: [], takenBefore: null, inMemoryOnly: false }, ...over,
});
const test = { id: MINE, clientId: null, testType: "vulnerability-scan", status: "running", startedAt: AT, findings: { runId: RUN, target: "https://a.invalid/", results: [] } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let runs: RunStop[] | "fails", sent: string[];
beforeEach(() => {
  OWED_STOP_READ.everyMs = 40;
  runs = [owed()]; sent = [];
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") { sent.push(`${init.method} ${url}`); return new Promise<never>(() => undefined); }
    if (url === `/api/scans/${MINE}`) return json({ test, state: "running", engine: null });
    if (url === "/api/tests") return json([test]);
    if (url === "/api/stop-list" && runs !== "fails") {
      const none = { customer: null, notSetUp: null, last: null };
      return json({ scans: [], retests: [], deployments: null, products: { asOf: Date.now(), minotaur: none, achilles: { notSetUp: "x", customers: [] }, scans: { pressedAt: null, sent: 0, left: [], runs } } });
    }
    return json({ message: "not answered in this test" }, 503);
  });
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); window.history.pushState(null, "", "/"); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);

it("says it on the page of the scan until it is answered, and the Stop stays there", async () => {
  window.history.pushState(null, "", `/athena-scan?test=${MINE}`);
  show(<AthenaScan />);
  const line = await screen.findByTestId(`owed-stop-${MINE}`);
  expect(line.textContent).toContain(saidOfRun(owed(), timeOf));
  expect(line.textContent).toContain("sending again. Sent 7 times");
  await new Promise((over) => setTimeout(over, 300));
  expect(screen.getByTestId(`owed-stop-${MINE}`).textContent).toContain("sending again");
  fireEvent.click(await screen.findByTestId("button-stop-scan"));
  await waitFor(() => expect(sent).toEqual([`POST /api/scans/${MINE}/abort`]));

  // A read that fails takes neither the Stop nor what was last read.
  runs = "fails";
  await screen.findByTestId(`owed-stop-unread-${MINE}`);
  expect(screen.getByTestId(`owed-stop-${MINE}`).textContent).toMatch(/Not known: whether a Stop of this scan is still owed.*as read at.*sending again/);
  expect((screen.getByTestId("button-stop-scan") as HTMLButtonElement).disabled).toBe(false);

  runs = [owed({ last: { ...owed().last, state: "taken", since: AT } })];
  await waitFor(() => expect(screen.getByTestId(`owed-stop-${MINE}`).textContent).toBe(`The Stop of this scan: The engine took the stop at ${timeOf(AT)}.`));
});

it("says it in the list of running scans, where a page that was loaded again has it, by its run where its test is not said", async () => {
  runs = [owed({ testId: null }), owed({ runId: "another", testId: "t-2" })];
  show(<PentestScan />);
  expect((await screen.findByTestId(`owed-stop-${MINE}`)).textContent).toContain("sending again. Sent 7 times");
  expect(screen.queryByTestId("owed-stop-t-2")).toBeNull();
});
