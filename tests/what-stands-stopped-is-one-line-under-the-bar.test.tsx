// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import HeldLine, { HELD_TIMING } from "@/components/HeldLine";
import { queryClient } from "@/lib/queryClient";

/**
 * What stands stopped is one line under the bar of every page: what, since when, by whom, and where it is read. It
 * comes as a page arrives and never pushes a page somebody has touched, says what it could not read, never says that
 * nothing is stopped, and reads nothing on the page of the stops.
 */
const AT = new Date(Date.now() - 3_600_000).toISOString();
const DEPLOYMENT = "00000000-0000-4000-8000-0000000000a4";
const stopped = (over: Record<string, unknown> = {}) => ({ readAt: AT, killSwitch: { state: "not_engaged" }, achilles: [], deployments: false, ...over });
const engaged = { state: "engaged", at: AT, atIs: "pressed", by: "a.kim" };
const PAUSED = [{ uuid: DEPLOYMENT, name: "Invoice reader", decision: "paused" }, { uuid: "b", name: "Order desk", decision: "ready" }];

let says: Record<string, () => unknown>, asked: string[], refused: Set<string>;
beforeEach(() => {
  says = {}; asked = []; refused = new Set();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(url);
    return refused.has(url) || !(url in says) ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(says[url]()), { headers: { "Content-Type": "application/json" } });
  }));
});
const every = { ...HELD_TIMING };
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); Object.assign(HELD_TIMING, every); });

function open(path: string) {
  const place = memoryLocation({ path });
  render(<Router hook={place.hook}><HeldLine between={null} health={<p className="strip">health</p>} /></Router>);
  return place.navigate;
}
const line = () => screen.queryByTestId("held-line"), later = () => screen.queryByTestId("held-meanwhile");

describe("the line under the bar", () => {
  it("says of the kill switch what, since when and by whom, with the way to where it is read, also on the start page", async () => {
    says["/api/stopped"] = () => stopped({ killSwitch: engaged });
    for (const path of ["/tests", "/dashboard"]) {
      open(path);
      await waitFor(() => expect(line()?.textContent).toMatch(/^The kill switch is engaged since .*\d:\d\d.*, by a\.kim, until an administrator lifts it\./));
      expect(screen.getByTestId("link-held").getAttribute("href")).toBe("/ai-control");
      cleanup();
    }
  });

  it("says of a paused deployment since when, from the record's own change, and names each stop when there are several", async () => {
    says["/api/stopped"] = () => stopped({ deployments: true });
    says["/api/assurance/deployments"] = () => PAUSED;
    says[`/api/assurance/deployments/${DEPLOYMENT}/decision-history`] = () => ({ deployment: DEPLOYMENT, transitions: [{ toDecision: "paused", createdAt: AT }] });
    open("/tests");
    await waitFor(() => expect(line()?.textContent).toMatch(/^Invoice reader is paused since .*, until a person ends it\./));
    says["/api/stopped"] = () => stopped({ deployments: true, killSwitch: engaged, achilles: [{ customer: "Harbor", state: "sending_again", since: null, pressedAt: AT }] });
    await act(() => queryClient.invalidateQueries({ queryKey: ["/api/stopped"] }));
    await waitFor(() => expect(line()?.textContent).toContain("Also: Invoice reader is paused; A stop was sent to Achilles for Harbor."));
    expect(line()?.getAttribute("title")).toContain("is not known to be in force");
    expect(screen.getByTestId("link-held").getAttribute("href")).toBe("/stops");
  });

  it("says once what it could not read, and never that nothing is stopped", async () => {
    open("/tests");
    await waitFor(() => expect(line()?.textContent).toContain("Not known: whether the kill switch is engaged"));
    cleanup(); queryClient.clear();
    says["/api/stopped"] = () => stopped({ deployments: true, killSwitch: { state: "not_read", why: "x" } });
    open("/tests");
    await waitFor(() => expect(line()?.textContent).toBe("Not known: whether the kill switch is engaged, and which deployments are paused. It could not be read."));
    cleanup(); queryClient.clear();
    says["/api/stopped"] = () => stopped();
    open("/tests");
    await waitFor(() => expect(asked.filter((one) => one === "/api/stopped")).toHaveLength(3));
    await act(async () => { await new Promise((done) => setTimeout(done, 30)); });
    expect(document.body.textContent).toBe("health");
  });

  it("pushes no page that somebody touched: what is learned then stands beside the health, and in the line on the next page", async () => {
    let answer: (body: unknown) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((done) => { answer = (body) => done(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })); })));
    const go = open("/tests");
    fireEvent.pointerDown(document.body);
    await act(async () => answer(stopped({ killSwitch: engaged })));
    await waitFor(() => expect(later()?.textContent).toBe("Something is stopped"));
    expect(line()).toBeNull();
    act(() => go("/clients"));
    expect(line()?.textContent).toContain("The kill switch is engaged");
    expect(later()).toBeNull();
    // It keeps its place while the page is open, also when the switch is lifted.
    await act(async () => answer(stopped()));
    await waitFor(() => expect(line()?.textContent).toContain("is not on the last answer any more"));
  });

  it("reads nothing on the page of the stops, and lets go of what was being read for the page before", async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal("fetch", vi.fn((_: string, init: RequestInit) => { signals.push(init.signal!); return new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new DOMException("", "AbortError")))); }));
    const go = open("/tests");
    await waitFor(() => expect(signals).toHaveLength(1));
    act(() => go("/stops"));
    await waitFor(() => expect(signals[0].aborted).toBe(true));
    expect(signals).toHaveLength(1);
  });
});
