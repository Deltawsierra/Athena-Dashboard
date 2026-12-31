// @vitest-environment jsdom
/**
 * A reading the server relays is aged from when the SERVER read it, where it
 * says (its `readAt`), and from when this page's read came back only where it
 * does not (components/ReadingAge.tsx servedReadTime). A reading the server
 * took 45 s ago and this page received just now is 45 s old: past the 30 s
 * bound of the failsafe state and of the engine's runs, it is not current.
 * An answer without readAt (an older server) is aged as before. A stop's
 * answer says when the server read it, beside when this page received it.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

import { servedReadTime } from "@/components/ReadingAge";
import RunningScans from "@/components/RunningScans";
import Failsafe, { failsafeStateKey } from "@/pages/Failsafe";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const NOW = Date.parse("2026-12-01T12:00:00Z");

describe("servedReadTime", () => {
  it("is the server's read time where it serves one, and when this page's read came back where it does not", () => {
    expect(servedReadTime({ readAt: new Date(NOW - 45_000).toISOString() }, NOW)).toBe(NOW - 45_000);
    expect(servedReadTime({ runs: [] }, NOW)).toBe(NOW);
    expect(servedReadTime(undefined, NOW)).toBe(NOW);
    expect(servedReadTime(null, 0)).toBe(0);
    // A read time that cannot be read is not one: aged as before.
    for (const odd of ["not a time", 12345, null, ""]) expect(servedReadTime({ readAt: odd }, NOW), String(odd)).toBe(NOW);
  });
});

function mount(ui: ReactElement, seed: Array<[readonly unknown[], unknown]>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
    queryFn: async ({ queryKey }) => { throw new Error(`unseeded ${JSON.stringify(queryKey)}`); } } } });
  for (const [key, value] of seed) client.setQueryData(key, value);
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const run = { runId: "rt-1", stopId: "rt-1", target: "https://acme.example/", state: "running", kind: "retest" };

describe("the engine's list of live runs", () => {
  it("read by the server 45 s ago and received just now: not current, with its age", () => {
    mount(<RunningScans exclude={null} />, [
      [["/api/tests"], []], [["/api/clients"], []],
      [["/api/engine/runs"], { configured: true, runs: [run], readAt: new Date(Date.now() - 45_000).toISOString() }],
    ]);
    const age = screen.getByTestId("running-retests-read-age");
    expect(age.getAttribute("data-reading")).toBe("stale");
    expect(age.textContent).toMatch(/^not current: read .+, 45 s ago, past the 30 s a reading is shown as current$/);
    // The Stop is there all the same: an age gates nothing.
    expect(screen.getByTestId("button-stop-retest-run-rt-1")).toBeTruthy();
  });

  it("an answer without readAt is aged from when this page received it, as before", () => {
    mount(<RunningScans exclude={null} />, [
      [["/api/tests"], []], [["/api/clients"], []],
      [["/api/engine/runs"], { configured: true, runs: [run] }],
    ]);
    expect(screen.getByTestId("running-retests-read-age").getAttribute("data-reading")).toBe("current");
  });
});

const FAILSAFE_STATUS = { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" };
const failsafeSeed = (state: Record<string, unknown>): Array<[readonly unknown[], unknown]> => [
  [["/api/failsafe/status"], FAILSAFE_STATUS],
  [failsafeStateKey("athena-1"), {
    engineId: "athena-1", engineState: "running", engineStateAvailable: true, engineHold: { said: "not_held", waiting: [] }, awaitingSignatures: [], ready: [], recent: [], ...state,
  }],
  [["/api/failsafe/audit"], []],
];
const governor = () => screen.getByText("Engine governor").parentElement?.textContent ?? "";

describe("the failsafe governor", () => {
  it("read by the server 45 s ago and received just now: not current, never 'running'", () => {
    mount(<Failsafe />, failsafeSeed({ readAt: new Date(Date.now() - 45_000).toISOString() }));
    expect(governor()).toMatch(/Not current/);
    expect(screen.getByTestId("text-governor-last").textContent).toMatch(/^last read as running; not current: read .+, 45 s ago/);
    expect(screen.getByTestId("text-governor-read-age").getAttribute("data-reading")).toBe("stale");
  });

  it("read by the server just now: the state, current", () => {
    mount(<Failsafe />, failsafeSeed({ readAt: new Date(Date.now() - 1_000).toISOString() }));
    expect(governor()).toBe("Engine governorrunning");
    expect(screen.getByTestId("text-governor-read-age").getAttribute("data-reading")).toBe("current");
  });

  it("an answer without readAt is aged from when this page received it, as before", () => {
    mount(<Failsafe />, failsafeSeed({}));
    expect(governor()).toBe("Engine governorrunning");
  });
});

describe("a retest's Stop", () => {
  it("says when the server read the engine's answer, beside when this page received it; the stop went first", async () => {
    const servedAt = new Date(Date.now() - 2_000);
    const asked: string[] = [];
    let answer!: (body: unknown) => void;
    const answered = new Promise<unknown>((resolve) => { answer = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? "GET"} ${url}`);
      const body = await answered;
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    mount(<RunningScans exclude={null} />, [
      [["/api/tests"], []], [["/api/clients"], []],
      [["/api/engine/runs"], { configured: true, runs: [run], readAt: new Date(Date.now() - 10_000).toISOString() }],
    ]);
    fireEvent.click(screen.getByTestId("button-stop-retest-run-rt-1"));
    await waitFor(() => expect(asked).toEqual(["POST /api/retests/rt-1/abort"]));
    // What the engine's list last said, read by the server before the press: said as before it.
    expect(screen.getByTestId("stop-report-retest-rt-1-reported").textContent).toMatch(/^the engine lists it as running · read at .+, before the press$/);
    await act(async () => { answer({ stopped: true, runId: "rt-1", readAt: servedAt.toISOString() }); });
    await waitFor(() => expect(screen.getByTestId("stop-report-retest-rt-1-engine").getAttribute("data-engine")).toBe("accepted"));
    expect(screen.getByTestId("stop-report-retest-rt-1-served").textContent)
      .toBe(`answer read by this console's server at ${servedAt.toLocaleTimeString(undefined, { timeZoneName: "short" })}; `);
    expect(screen.getByTestId("stop-report-retest-rt-1-engine").textContent).toMatch(/answer received here at .+ · The engine's answer states no time of its own\.$/);
  });

  it("an answer without readAt says only when this page received it, as before", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ stopped: true, runId: "rt-1" }),
      { status: 200, headers: { "Content-Type": "application/json" } })));
    mount(<RunningScans exclude={null} />, [
      [["/api/tests"], []], [["/api/clients"], []],
      [["/api/engine/runs"], { configured: true, runs: [run] }],
    ]);
    fireEvent.click(screen.getByTestId("button-stop-retest-run-rt-1"));
    await waitFor(() => expect(screen.getByTestId("stop-report-retest-rt-1-engine").getAttribute("data-engine")).toBe("accepted"));
    expect(screen.queryByTestId("stop-report-retest-rt-1-served")).toBeNull();
    expect(screen.getByTestId("stop-report-retest-rt-1-engine").textContent).toMatch(/· answer received here at .+ · The engine's answer states no time of its own\.$/);
  });
});
