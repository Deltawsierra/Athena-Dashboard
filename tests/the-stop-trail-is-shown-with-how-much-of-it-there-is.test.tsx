// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import FailsafeTrail from "@/components/FailsafeTrail";
import { getQueryFn } from "@/lib/queryClient";

/**
 * The trail of failsafe stops, on the Failsafe console: how much of it is drawn, of how much
 * there is, and the way to the rest. Athena-Backend answers a list of at most 200 rows, and
 * says in three headers how many there are, whether any are left and where to read on
 * (athena-backend failsafe/views.py audit_log). An older one sends none of them: then the page
 * says that it shows what it was given, and never that it is all.
 */

beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const PAGE = 200;
const event = (pk: number) => ({ uuid: `e-${pk}`, timestamp: "2026-12-01T00:00:00Z", event: `event_${pk}`, commandUuid: null, actor: "alice", detail: {} });
let trail: number[] = [];
let asked: string[] = [];
/** What the server passes on beside a page, by default all three headers, as Athena-Backend answers. */
let saying: (page: { total: number; more: boolean; next: number | null }) => Record<string, string>;
let fails: (at: string) => boolean = () => false;
const all: typeof saying = ({ total, more, next }) => ({ "X-Failsafe-Total": String(total), "X-Failsafe-More": String(more), ...(next === null ? {} : { "X-Failsafe-Next": String(next) }) });

function mount(rows: number, says: typeof saying = all) {
  trail = Array.from({ length: rows }, (_, i) => rows - i);
  asked = []; saying = says; fails = () => false;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(String(url));
    if (fails(String(url))) return new Response(JSON.stringify({ error: "the store did not answer" }), { status: 502, headers: { "Content-Type": "application/json" } });
    const cursor = new URL(String(url), "http://x").searchParams.get("cursor");
    const left = cursor === null ? trail : trail.filter((pk) => pk < Number(cursor));
    const page = left.slice(0, PAGE), more = left.length > PAGE;
    return new Response(JSON.stringify(page.map(event)), { status: 200, headers: { "Content-Type": "application/json", ...saying({ total: trail.length, more, next: more ? page[page.length - 1] : null }) } });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: getQueryFn({ on401: "throw" }) } } });
  render(<QueryClientProvider client={client}><FailsafeTrail canOperate showActivity /></QueryClientProvider>);
  return client;
}
const drawn = () => screen.queryAllByTestId("trail-event").map((one) => one.getAttribute("data-event"));
const count = async (words: string | RegExp) => waitFor(() => (typeof words === "string" ? expect(screen.getByTestId("trail-count").textContent).toBe(words) : expect(screen.getByTestId("trail-count").textContent).toMatch(words)));
const press = (id: string) => fireEvent.click(screen.getByTestId(id));

describe("the trail of stops", () => {
  it("draws the newest 20, says of how many, and reads on to the last, each row once", async () => {
    mount(431);
    await count("Showing the newest 20 of 431 events.");
    expect(drawn()).toEqual(trail.slice(0, 20).map((pk) => `e-${pk}`));
    expect(asked).toEqual(["/api/failsafe/audit"]);
    press("button-trail-more");
    await count("Showing the newest 200 of 431 events.");
    expect(asked, "those were in hand").toHaveLength(1);
    press("button-trail-more");
    await count("Showing the newest 400 of 431 events.");
    expect(asked[1]).toBe("/api/failsafe/audit?cursor=232");
    press("button-trail-more");
    await count("Showing all 431 events.");
    expect(drawn()).toEqual(trail.map((pk) => `e-${pk}`));
    expect(screen.queryByTestId("button-trail-more")).toBeNull();
  });

  it("holds still while earlier events are open, says how many are newer, and goes back to them", async () => {
    const client = mount(250);
    await count("Showing the newest 20 of 250 events.");
    press("button-trail-more");
    press("button-trail-more");
    await count("Showing all 250 events.");
    trail = [253, 252, 251, ...trail];
    await client.invalidateQueries({ queryKey: ["/api/failsafe/audit"] });
    await waitFor(() => expect(screen.getByTestId("trail-newer").textContent).toMatch(/^3 newer events have been recorded since this was read/));
    // Nothing between the two pages is lost to the three that moved the first page's end.
    expect(drawn()).toEqual(trail.slice(3).map((pk) => `e-${pk}`));
    press("button-trail-newest");
    await count("Showing the newest 20 of 253 events.");
    expect(drawn()[0]).toBe("e-253");
  });

  it("an older Athena-Backend sends none of the headers: what it gave is shown, and never said to be all", async () => {
    mount(200, () => ({}));
    await count("Showing the newest 20 of the 200 events Athena-Backend gave. It did not say whether the trail holds more, so this may not be all of it.");
    press("button-trail-more");
    await count("Showing the 200 events Athena-Backend gave. It did not say whether the trail holds more, so this may not be all of it.");
    expect(screen.queryByTestId("button-trail-more")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Showing all/);
  });

  it.each<[string, number, typeof saying, RegExp]>([
    ["more are left and no way on is given", 250, ({ total }) => ({ "X-Failsafe-Total": String(total), "X-Failsafe-More": "true" }), /^Showing the newest 200 of 250 events\. More are left, and Athena-Backend gave no way to read on\.$/],
    ["how many there are is not said", 5, () => ({ "X-Failsafe-More": "false" }), /^Showing 5 events, and none are left\. How many the trail holds was not said\.$/],
    ["its count and its rows do not agree", 5, () => ({ "X-Failsafe-Total": "9", "X-Failsafe-More": "false" }), /^Showing 5 of 9 events\. Athena-Backend says none are left, so 4 of those it counts were not given\.$/],
    ["a header is no answer", 5, () => ({ "X-Failsafe-Total": "many", "X-Failsafe-More": "yes", "X-Failsafe-Next": "../x" }), /^Showing the 5 events Athena-Backend gave\. It did not say whether the trail holds more, so this may not be all of it\.$/],
    ["there is one", 1, all, /^Showing the 1 event there is\.$/],
  ])("says so where %s", async (_when, rows, says, words) => {
    mount(rows, says);
    await waitFor(() => expect(drawn().length).toBeGreaterThan(0));
    if (screen.queryByTestId("button-trail-more")) press("button-trail-more");
    await count(words);
    expect(screen.queryByTestId("button-trail-more")).toBeNull();
  });

  it("none is said only where none is counted", async () => {
    mount(0);
    await waitFor(() => expect(document.body.textContent).toMatch(/No failsafe activity recorded yet\./));
    cleanup();
    mount(0, () => ({ "X-Failsafe-Total": "3", "X-Failsafe-More": "false" }));
    await count("Athena-Backend counts 3 events and gave none of them here: what they are is not known.");
    expect(document.body.textContent).not.toMatch(/No failsafe activity recorded yet/);
  });

  it("an earlier page that cannot be read is said, takes nothing away, and is asked for again", async () => {
    mount(250);
    await count("Showing the newest 20 of 250 events.");
    press("button-trail-more");
    fails = (at) => at.includes("cursor=");
    press("button-trail-more");
    await waitFor(() => expect(screen.getByTestId("trail-page-failed").textContent).toMatch(/^Could not read the earlier events: the store did not answer/));
    expect(drawn()).toHaveLength(200);
    await count("Showing the newest 200 of 250 events.");
    fails = () => false;
    press("button-trail-again");
    await count("Showing all 250 events.");
  });
});
