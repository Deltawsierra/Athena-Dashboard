// @vitest-environment jsdom
/**
 * A reading the server relays is aged from when the SERVER read it, where it
 * says (its `readAt`), and from when this page's read came back only where it
 * does not (components/ReadingAge.tsx servedReadTime). A reading the server
 * took 45 s ago and this page received just now is 45 s old: past the 30 s
 * bound of the failsafe state and of the engine's runs, it is not current.
 * An answer without readAt (an older server) is aged as before.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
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
afterEach(() => { cleanup(); });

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
    engineId: "athena-1", engineState: "running", engineStateAvailable: true, awaitingSignatures: [], ready: [], recent: [], ...state,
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
