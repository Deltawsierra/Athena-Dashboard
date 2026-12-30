// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

import AthenaScan from "@/pages/AthenaScan";
import { getQueryFn } from "@/lib/queryClient";

/**
 * A scan opened by its link (the page loaded with `?test=<id>`, nothing typed
 * into the form) shows the target the scan's record names. The heading used to
 * read the form's own field, so a linked scan read "—" although its record
 * named a target.
 *
 *   - The record names a target: that target is the heading.
 *   - The record names none: "—", never a target from elsewhere.
 *   - A target typed into the form afterwards is not this scan's: the heading
 *     stays the recorded one.
 *
 * (The Penetration Testing page draws no target heading for its scan; the
 * recorded target reaches only the backend record panel, as here.)
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.pushState({}, "", "/"); });

const ENGINE = { configured: true, reachable: true, authorized: true, url: "http://engine", detail: "" };
const scanOf = (findings: Record<string, unknown>) => ({
  test: {
    id: "t-linked", clientId: "c1", siteId: null, testType: "athena", status: "completed",
    startedAt: new Date("2026-11-01T10:00:00Z").toISOString(), completedAt: new Date("2026-11-01T10:05:00Z").toISOString(),
    summary: null, findings, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, infoCount: 0,
  },
  state: "completed",
  engine: { findings: [] },
  backend: null,
});

function mount(scan: unknown) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (u.startsWith("/api/engine/status")) return ok(ENGINE);
    if (u.startsWith("/api/clients")) return ok([{ id: "c1", name: "Engagement One" }]);
    if (u.startsWith("/api/sites")) return ok([]);
    if (u.startsWith("/api/scans/t-linked")) return ok(scan);
    return new Response(JSON.stringify({ message: "Not found" }), { status: 404 });
  }));
  window.history.pushState({}, "", "/athena?test=t-linked");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: getQueryFn({ on401: "throw" }) } } });
  render(<QueryClientProvider client={client}><AthenaScan /></QueryClientProvider>);
}

/** The heading under "Scan Target" in the scan's card. */
const targetHeading = () => screen.queryByText("Scan Target")?.closest("div")?.parentElement?.querySelector("h2") ?? null;
const heading = async () => {
  await waitFor(() => expect(targetHeading()).not.toBeNull());
  return targetHeading()!.textContent;
};

describe("a scan opened by its link shows the target its record names", () => {
  it("the record names a target: the heading is that target, not a dash", async () => {
    mount(scanOf({ runId: "run-1", target: "https://app.example.test/" }));
    expect(await heading()).toBe("https://app.example.test/");
  });

  it("the record names no target: the heading reads a dash", async () => {
    mount(scanOf({ runId: "run-1" }));
    expect(await heading()).toBe("—");
  });

  it("the client is the one the record names, and one that is not listed is said to be that, never a dash", async () => {
    const scan = scanOf({ runId: "run-1", target: "https://app.example.test/" });
    mount(scan);
    await waitFor(() => expect(screen.getByTestId("text-scan-client").textContent).toBe("Engagement One"));
    cleanup();
    mount({ ...scan, test: { ...scan.test, clientId: "c9" } });
    await waitFor(() => expect(screen.getByTestId("text-scan-client").textContent).toBe("Its client is not among the clients listed here."));
  });

  it("a target typed into the form afterwards does not replace the recorded one", async () => {
    mount(scanOf({ runId: "run-1", target: "https://app.example.test/" }));
    expect(await heading()).toBe("https://app.example.test/");
    fireEvent.change(screen.getByTestId("input-target"), { target: { value: "https://other.example.test/" } });
    expect(targetHeading()!.textContent).toBe("https://app.example.test/");
  });
});
