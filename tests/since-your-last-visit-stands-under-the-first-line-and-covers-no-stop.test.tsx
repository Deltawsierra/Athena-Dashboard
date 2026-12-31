// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import Overview from "@/pages/Overview";
import Risks from "@/pages/Risks";
import Tests from "@/pages/Tests";
import { chooseVoice } from "@/lib/athenaVoice";
import { findingNewsQuery, scanNewsQuery, type SinceLastVisit } from "@shared/since-last-visit";
import { VOICES } from "@shared/athena-words";

/** The panel on the start page: equal facts in three positions, plain with a stop in force, and in the way of no stop. */
const NEWS: SinceLastVisit = {
  show: true, since: "2026-03-02T08:00:00.000Z", newBySeverity: { critical: 0, high: 2, unrated: 0 },
  findings: { new: [{ clientId: "c1", clientName: "Northwind", count: 3 }], confirmed: [], back: [{ clientId: "c1", clientName: "Northwind", count: 1 }] },
  scans: { ended: 4, amiss: 1, unknown: 0, notDated: 0 },
  hands: { title: `A reply named another customer ${"and went on ".repeat(12)}`, name: "first-owner", openHours: 80 },
};
const NONE = { total: 0, critical: 0, high: 0, medium: 0, low: 0, info: 0, unrated: 0 };
function mount({ news = NEWS as unknown, stopped = false, page = <Overview />, more = {} as Record<string, unknown> } = {}) {
  const answers: Record<string, unknown> = {
    "/api/auth/check": { authenticated: true, user: { id: "p1", role: "admin" } }, "/api/athena-voice": { allowed: true, because: null, changed: null },
    "/api/ai-control": { killSwitchEnabled: stopped }, "/api/stop-list": { scans: [], retests: [], deployments: [], products: { asOf: 0, minotaur: { customer: null, notSetUp: null, last: null }, achilles: { notSetUp: null, customers: [] } } },
    "/api/clients": [], "/api/sites": [], "/api/tests": [], "/api/assurance/deployments": [], "/api/engine/runs": { runs: [], configured: true },
    "/api/findings/summary": { open: NONE, byClient: [], byMonth: [], byEnvironment: [], topOpen: [], total: 0 },
    "/api/since-last-visit": news, ...more,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async ({ queryKey }) => {
    const answer = answers[String(queryKey[0])];
    if (answer === undefined || answer instanceof Error) throw answer ?? new Error("none");
    return answer;
  } } } });
  render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
  return client;
}
beforeEach(() => { window.localStorage.clear(); act(() => { chooseVoice("p1", "full"); }); });
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

it("says the same facts in all three positions, and is plain with a stop in force", async () => {
  mount();
  const hands: string[] = [], heads: string[] = [], lines = new Set<string | null>();
  await screen.findByText(/^While you were away, since /);
  for (const voice of VOICES) {
    act(() => { chooseVoice("p1", voice); });
    heads.push(screen.getByTestId("since-last-visit-head").textContent!.replace(/since .*|visit, .*/, ""));
    hands.push(screen.getByTestId("since-hands").textContent!);
    lines.add(screen.getByTestId("since-last-visit-lines").innerHTML);
  }
  expect(heads).toEqual(["While you were away, ", "While you were away, ", "Since your last "]);
  expect(lines.size).toBe(1);
  expect(hands[1]).toMatch(/^"A reply named another customer and went on .*…" was in first-owner's hands\. Open for 3 days\.$/);
  expect(hands).toEqual([`${hands[1]} You may want to say thank you.`, hands[1], hands[1]]);
  expect(screen.getByTestId("since-last-visit-lines").textContent).toBe("3 new findings, 2 high: Northwind 31 finding came back: Northwind 14 scans ended, 1 of them not as it should.");
  cleanup();
  act(() => { chooseVoice("p1", "full"); });
  const client = mount({ stopped: true });
  await screen.findByTestId("since-last-visit");
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.getByTestId("since-last-visit-head").textContent).toMatch(/^Since your last visit, /);
});

it("is part of the page and no window over it, with the way to the stops beneath it; Read puts it away until the next return", async () => {
  mount();
  const panel = await screen.findByTestId("since-last-visit");
  const stops = screen.getByTestId("link-start-stops");
  expect(panel.compareDocumentPosition(stops) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (let one: HTMLElement | null = panel; one; one = one.parentElement) expect(one.className).not.toMatch(/\b(fixed|absolute|sticky|z-\d+|inset-)/);
  expect(document.querySelector("[role=dialog], [aria-modal]")).toBeNull();
  fireEvent.click(screen.getByTestId("button-since-read"));
  expect(screen.queryByTestId("since-last-visit")).toBeNull();
  expect(screen.getByTestId("link-start-stops").getAttribute("href")).toBe("/stops");
  cleanup();
  const client = mount();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByTestId("since-last-visit")).toBeNull();
  cleanup();
  mount({ news: { ...NEWS, since: "2026-03-09T08:00:00.000Z", findings: { new: [], confirmed: [], back: [] }, scans: { ended: 0, amiss: 0, unknown: 0, notDated: 0 } } });
  expect((await screen.findByTestId("since-last-visit")).textContent).toContain("Nothing new since then.");
});

it.each([["there is nothing to show", { show: false }], ["it could not be read", new Error("no answer")]])("shows nothing when %s", async (_why, news) => {
  const client = mount({ news });
  await screen.findByTestId("start-stopped");
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByTestId("since-last-visit")).toBeNull();
});

it("leads to a list that shows those rows alone, and says so", async () => {
  const since = NEWS.show ? NEWS.since : "", before = "2026-03-01T08:00:00.000Z", later = "2026-03-04T08:00:00.000Z";
  const finding = (id: string, firstSeenAt: string, severity: string) => ({ id, type: "header", severity, message: `Finding ${id}`, target: "a", endpoint: null, status: "open", ownerId: null, firstSeenAt });
  const scan = (id: string, completedAt: string) => ({ id, clientId: "c1", siteId: null, testType: "agent-scan", status: "completed", startedAt: before, completedAt, summary: `Scan ${id}`, findings: null, vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0 });
  const more = { "/api/clients": [{ id: "c1", name: "Northwind", status: "active", lastTestDate: null }], "/api/findings": { findings: [finding("old", before, "low"), finding("fresh", later, "high")], counts: {} }, "/api/tests": [scan("old", before), scan("fresh", later)] };
  for (const [href, page, what] of [[`/findings?${findingNewsQuery("new", "c1", since)}`, <Risks />, "Finding"], [`/tests?${scanNewsQuery("ended", since)}`, <Tests />, "Scan"]] as const) {
    window.history.replaceState(null, "", href);
    mount({ page, more });
    expect((await screen.findAllByText(new RegExp(`${what} fresh`))).length).toBeGreaterThan(0);
    expect(screen.queryByText(new RegExp(`${what} old`))).toBeNull();
    fireEvent.click(screen.getByText("Show all"));
    expect(screen.getAllByText(new RegExp(`${what} old`)).length).toBeGreaterThan(0);
    cleanup();
  }
});
