// @vitest-environment jsdom
/**
 * A scan's Stop is never disabled while its own request is pending (the
 * lead's ruling on #120). A stop request that hangs must not take the Stop
 * away: pressed again, it sends the stop again, as the retest Stop always has.
 *
 * Before: the Stop on the running-scans list (both scan screens), on the Tests
 * list and on each scan screen's own scan was `disabled` while its first
 * request was pending, so a request that never answered left no Stop on that
 * row or screen to send again.
 *
 * Here, on each: the first abort request never answers; the button stays
 * enabled; a second press sends a second request; and, where the row keeps a
 * StopReport, it shows the second press.
 *
 * Still disabled for other reasons, and left so: none. A scan with no run id,
 * or one only the backend's Stop reaches, has no Stop button at all
 * (NoStopPanel says what stops it).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import RunningScans from "@/components/RunningScans";
import Tests from "@/pages/Tests";
import AthenaScan from "@/pages/AthenaScan";
import PentestScan from "@/pages/PentestScan";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const at = new Date(Date.now() - 600_000).toISOString();
const RUNNING = {
  id: "t-run", clientId: "c1", siteId: "s1", testType: "vulnerability-scan", severity: null, startedAt: at, completedAt: null,
  vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false,
  status: "running", summary: "s", findings: { runId: "run-7", target: "https://acme.example/", results: [] },
};
const SEED: Array<[unknown[], unknown]> = [
  [["/api/engine/status"], { configured: true, reachable: true, authorized: true, url: "http://engine.test", detail: "" }],
  [["/api/clients"], [{ id: "c1", name: "Acme", company: "Acme", email: "a@a.test", status: "active" }]],
  [["/api/sites"], [{ id: "s1", clientId: "c1", name: "Checkout", url: "https://acme.example" }]],
  [["/api/tests"], [RUNNING]],
  [["/api/sample-data"], { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
  [["/api/auth/check"], { authenticated: true, user: null }],
];

function mount(ui: React.ReactElement, seed = SEED, hang: string[] = []) {
  const data = new Map(seed.map(([k, v]) => [JSON.stringify(k), v]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
    queryFn: ({ queryKey }) => {
      if (hang.includes(String(queryKey[0]))) return new Promise(() => {});
      const v = data.get(JSON.stringify(queryKey));
      return v === undefined ? Promise.reject(new Error("unseeded")) : Promise.resolve(v);
    } } } });
  for (const [k, v] of seed) client.setQueryData(k, v);
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** Every abort request hangs, never answered; anything else answers `other`. */
function abortsHang(other: unknown = {}) {
  const aborts: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (String(url).endsWith("/abort")) {
      aborts.push(`${init?.method ?? "GET"} ${url}`);
      return new Promise(() => {});
    }
    return Promise.resolve(new Response(JSON.stringify(other), { status: 201, headers: { "Content-Type": "application/json" } }));
  }));
  return aborts;
}

const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;

describe("a scan's Stop is never disabled while its own request hangs", () => {
  for (const [name, ui, stopId, reportId] of [
    ["the running-scans list", <RunningScans exclude={null} />, "button-stop-scan-t-run", "stop-report-scan-t-run"],
    ["the Tests list", <Tests />, "button-stop-t-run", "stop-report-t-run"],
  ] as const) {
    it(`${name}: stays enabled, sends again when pressed again, and reports the second press`, async () => {
      const aborts = abortsHang();
      const first = Date.parse("2026-12-01T09:00:00Z");
      const second = Date.parse("2026-12-01T11:30:00Z");
      const now = vi.spyOn(Date, "now").mockReturnValue(first);
      mount(ui);
      fireEvent.click(button(stopId));
      await waitFor(() => expect(aborts).toEqual(["POST /api/scans/t-run/abort"]));
      expect(button(stopId).disabled).toBe(false);
      now.mockReturnValue(second);
      fireEvent.click(button(stopId));
      await waitFor(() => expect(aborts).toEqual(["POST /api/scans/t-run/abort", "POST /api/scans/t-run/abort"]));
      expect(button(stopId).disabled).toBe(false);
      expect(screen.getByTestId(`${reportId}-press`).textContent).toBe(`sent from this page at ${new Date(second).toLocaleTimeString(undefined, { timeZoneName: "short" })}`);
      expect(screen.getByTestId(`${reportId}-engine`).getAttribute("data-engine")).toBe("pending");
    });
  }

  for (const [name, Page] of [["Athena", AthenaScan], ["Penetration testing", PentestScan]] as const) {
    it(`${name}: the scan screen's own Stop stays enabled and sends again when pressed again`, async () => {
      mount(<Page />, SEED.filter(([key]) => key[0] !== "/api/tests").concat([[["/api/tests"], []]]), ["/api/scans/t1"]);
      const aborts = abortsHang({ test: { id: "t1" }, runId: "run-1", state: "running" });
      fireEvent.change(document.querySelectorAll("select")[0], { target: { value: "c1" } });
      fireEvent.change(screen.getByTestId("input-target"), { target: { value: "https://acme.test" } });
      fireEvent.click(screen.getByTestId("checkbox-consent"));
      fireEvent.click(screen.getByTestId("button-start-scan"));
      await waitFor(() => expect(screen.getByTestId("button-stop-scan")).toBeTruthy());
      fireEvent.click(button("button-stop-scan"));
      await waitFor(() => expect(aborts).toEqual(["POST /api/scans/t1/abort"]));
      expect(button("button-stop-scan").disabled).toBe(false);
      fireEvent.click(button("button-stop-scan"));
      await waitFor(() => expect(aborts).toEqual(["POST /api/scans/t1/abort", "POST /api/scans/t1/abort"]));
      expect(button("button-stop-scan").disabled).toBe(false);
    });
  }
});
