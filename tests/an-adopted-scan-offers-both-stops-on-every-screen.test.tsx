// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import RunningScans from "@/components/RunningScans";
import StopList from "@/components/StopList";
import AthenaScan from "@/pages/AthenaScan";
import Tests from "@/pages/Tests";
import { queryClient } from "@/lib/queryClient";

/**
 * SAFETY: a scan adopted from Athena-Backend's record has the backend's Stop and the direct
 * one beside it wherever it is shown, whatever the backend answers: here no stop is ever
 * answered, and the pages' other reads are not either. Each press leaves at once, and
 * pressed again it leaves again.
 */

const FINDINGS = { runId: "run-a", target: "https://acme.example/", results: [], backendScanId: "s1", backendEngagementId: 9, source: "backend", adoptedAt: "2026-12-29T10:00:00.000Z" };
const row = (over: Record<string, unknown>) => ({
  id: "t-a", clientId: null, siteId: null, testType: "penetration_test", severity: null, startedAt: "2026-12-29T10:00:00.000Z", completedAt: null, vulnerabilitiesFound: 0,
  criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false, status: "running", summary: "s", findings: { ...FINDINGS, ...over },
});

let sent: string[];
let test: ReturnType<typeof row>;
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (init?.method === "POST") sent.push(String(url));
    else if (String(url) === "/api/tests") return json([test]);
    else if (String(url) === "/api/scans/t-a") return json({ test, state: "running" });
    else if (String(url) === "/api/stop-list") {
      return json({ scans: [{ testId: "t-a", runId: "run-a", atBackend: true, target: null, status: "running", startedAt: null }], retests: [], deployments: null });
    } else if (/^\/api\/(clients|sites)$/.test(String(url))) return json([]);
    return new Promise<Response>(() => undefined);
  }));
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

const SCREENS: Array<[string, () => JSX.Element, string]> = [
  ["the row in Tests", () => <Tests />, "button-stop-t-a"],
  ["the scan page", () => <AthenaScan />, "button-stop-scan"],
  ["the running scans", () => <RunningScans exclude={null} />, "button-stop-scan-t-a"],
  ["the page of the stops", () => <StopList admin={false} />, "button-stop-scan-t-a"],
];

describe.each([["not read yet by this console", { stop: "backend" }], ["read by it since", {}]])("an adopted scan, %s", (_what, over) => {
  it.each(SCREENS)("has both Stops on %s, and each is sent at once and again", async (where, Screen, directId) => {
    test = row(over);
    if (where === "the scan page") window.history.replaceState(null, "", "/?test=t-a");
    render(<QueryClientProvider client={queryClient}><Screen /></QueryClientProvider>);
    const atBackend = (await screen.findByTestId("button-backend-stop-t-a")) as HTMLButtonElement;
    const direct = screen.getByTestId(directId) as HTMLButtonElement;
    expect([direct.textContent, atBackend.textContent]).toEqual(["Stop directly at the engine", "Stop at Athena-Backend"]);
    for (const one of [direct, atBackend, direct]) fireEvent.click(one);
    await waitFor(() => expect(sent.filter((one) => one.startsWith("/api/scans/"))).toEqual(["/api/scans/t-a/abort", "/api/scans/t-a/backend-stop", "/api/scans/t-a/abort"]));
    expect([direct.disabled, atBackend.disabled]).toEqual([false, false]);
  });
});
