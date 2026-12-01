// @vitest-environment jsdom
/**
 * A reading has an age, and past its stated bound it is shown as not current,
 * never as the state now (item 57; components/ReadingAge.tsx).
 *
 * A poll that hangs does not fail: the query keeps its last answer. So the
 * backend's "ok" on the strip, and the failsafe's governor, went on reading as
 * current for as long as a read hung or the window slept. Here:
 *   - the bound itself: exactly at it is current, a millisecond past it is not;
 *     no read time is "not read yet", one ahead of this machine's clock cannot
 *     be aged and is not current;
 *   - the backend health strip: an "ok" read past its bound reads unknown, says
 *     its age and what it was last read as; inside the bound it reads ok;
 *   - the engine's list of live runs (beside every retest's Stop) says its age.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";

import ReadingAge, { STALE_AFTER_MS, ageWords, readingAgeOf } from "@/components/ReadingAge";
import { BackendHealthPanel } from "@/components/BackendHealthStrip";
import RunningScans from "@/components/RunningScans";
import type { BackendHealthView } from "@shared/backend-health";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const NOW = Date.parse("2026-12-01T12:00:00Z");

describe("the bound", () => {
  it("is current up to and at the bound, and not current a millisecond past it", () => {
    expect(readingAgeOf(NOW - 30_000, NOW, 30_000)).toEqual({ state: "current", ageMs: 30_000 });
    expect(readingAgeOf(NOW - 30_001, NOW, 30_000)).toEqual({ state: "stale", ageMs: 30_001 });
    expect(readingAgeOf(new Date(NOW - 5_000).toISOString(), NOW, 30_000)).toEqual({ state: "current", ageMs: 5_000 });
  });

  it("reads no read time as not read, and one ahead of this clock as not current", () => {
    for (const none of [null, undefined, 0, -1, Number.NaN, "not a time"]) {
      expect(readingAgeOf(none as never, NOW, 30_000).state, String(none)).toBe("not-read");
    }
    expect(readingAgeOf(NOW + 60_000, NOW, 30_000)).toEqual({ state: "ahead", ageMs: null });
    // A second of skew between this machine and a server is not "ahead".
    expect(readingAgeOf(NOW + 900, NOW, 30_000).state).toBe("current");
  });

  it("states each bound as a few of its own polls", () => {
    expect(STALE_AFTER_MS.backendHealth).toBe(60_000);
    expect(STALE_AFTER_MS.engineRuns).toBe(30_000);
    expect(STALE_AFTER_MS.failsafeState).toBe(30_000);
  });

  it("says the age, and past the bound says so in words", () => {
    render(<ReadingAge readAt={NOW - 4_000} staleAfterMs={30_000} now={NOW} testId="a" />);
    expect(screen.getByTestId("a").getAttribute("data-reading")).toBe("current");
    expect(screen.getByTestId("a").textContent).toMatch(/^read .+, 4 s ago$/);
    cleanup();
    render(<ReadingAge readAt={NOW - 180_000} staleAfterMs={30_000} now={NOW} testId="a" />);
    expect(screen.getByTestId("a").getAttribute("data-reading")).toBe("stale");
    expect(screen.getByTestId("a").textContent).toMatch(/^not current: read .+, 3 min ago, past the 30 s a reading is shown as current$/);
    expect(ageWords(7_200_000)).toBe("2 h");
  });
});

function okView(readAt: string): BackendHealthView {
  return {
    state: "ok", backendStatus: "ok", message: null, reasons: [], countsReported: true, counts: [], odd: [],
    workers: [], unknownWorkers: [], unrecognized: [], readAt, reading: false,
  } as unknown as BackendHealthView;
}

describe("the backend health strip", () => {
  it("reads an ok inside its bound as ok, with its age", () => {
    render(<BackendHealthPanel view={okView(new Date(Date.now() - 10_000).toISOString())} />);
    expect(screen.getByTestId("backend-health-strip").getAttribute("data-state")).toBe("ok");
    expect(screen.getByTestId("backend-health-read-at").getAttribute("data-reading")).toBe("current");
    expect(screen.queryByTestId("backend-health-last-state")).toBeNull();
  });

  it("never reads an ok past its bound as ok: unknown, its age, and what it was last read as", () => {
    render(<BackendHealthPanel view={okView(new Date(Date.now() - 5 * 60_000).toISOString())} />);
    expect(screen.getByTestId("backend-health-strip").getAttribute("data-state")).toBe("unknown");
    expect(screen.getByTestId("backend-health-state").textContent).toBe("unknown");
    expect(screen.getByTestId("backend-health-read-at").textContent).toMatch(/^not current: read .+, 5 min ago/);
    expect(screen.getByTestId("backend-health-last-state").textContent).toBe("(last read as ok)");
  });

  it("turns not current on this page's clock, with no new read", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(NOW);
    render(<BackendHealthPanel view={okView(new Date(NOW - 50_000).toISOString())} />);
    expect(screen.getByTestId("backend-health-strip").getAttribute("data-state")).toBe("ok");
    act(() => { vi.advanceTimersByTime(11_000); });
    expect(screen.getByTestId("backend-health-strip").getAttribute("data-state")).toBe("unknown");
  });
});

describe("the engine's list of live runs", () => {
  it("says its age beside every retest's Stop", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
      queryFn: async () => { throw new Error("unseeded"); } } } });
    client.setQueryData(["/api/tests"], []);
    client.setQueryData(["/api/clients"], []);
    client.setQueryData(["/api/engine/runs"], { configured: true, runs: [
      { runId: "rt-1", stopId: "rt-1", target: "https://acme.example/", state: "running", kind: "retest" },
    ] });
    render(<QueryClientProvider client={client}><RunningScans exclude={null} /></QueryClientProvider>);
    expect(screen.getByTestId("running-retests-read-age").getAttribute("data-reading")).toBe("current");
    expect(screen.getByTestId("running-retests-read-age").textContent).toMatch(/^read .+, \d+ s ago$/);
    expect(screen.getByTestId("button-stop-retest-run-rt-1")).toBeTruthy();
  });
});
