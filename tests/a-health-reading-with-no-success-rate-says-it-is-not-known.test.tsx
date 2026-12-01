// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, cleanup } from "@testing-library/react";

import AIHealth from "@/pages/AIHealth";

/**
 * The Health screen's "Scans that completed" tile, when the reading carries no
 * rate, says what is known and no more. A null rate has more than one cause:
 * the sampler records none until a scan has completed or failed, but a row
 * written another way (an admin's POST, an older row) can carry none too, and
 * nothing on this page counts the scans that have finished. So it never says
 * "no scan has finished yet": it says the rate is not known, and why the
 * sampler leaves one out. A rate the server did not serve at all is said as
 * not served, never drawn as an empty figure. A served rate is drawn as it is.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => cleanup());

const BASE: Record<string, unknown> = {
  id: "m1", timestamp: "2026-11-29T05:01:00Z", cpuUsage: 41, memoryUsage: 63, activeScans: 0,
  totalScansToday: 4, successRate: null, averageResponseTime: 120, detectionAccuracy: null,
  falsePositiveRate: null, modelsLoaded: [], lastTrainingDate: null, guardsChecked: 40, guardsFailing: 0,
  benchmark: null, benchmarkUnmeasured: "not measured",
};

function mount(reading: Record<string, unknown>) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false, staleTime: Infinity, gcTime: Infinity,
        queryFn: async ({ queryKey }) => { throw new Error(`unexpected ${JSON.stringify(queryKey)}`); },
      },
    },
  });
  client.setQueryData(["/api/ai-health/latest"], reading);
  client.setQueryData(["/api/ai-health"], [reading]);
  render(<QueryClientProvider client={client}><AIHealth /></QueryClientProvider>);
}

const tile = () => (screen.getByTestId("reading-success").textContent ?? "").replace(/\s+/g, " ").trim();

describe("the success-rate tile with no rate in the reading", () => {
  it("a null rate: not known, with the sampler's rule; never 'no scan has finished yet', never a figure", () => {
    mount({ ...BASE, successRate: null });
    const said = tile();
    expect(said).toBe(
      "Scans that completed—not known: this reading carries no rate (the sampler records one once a scan has completed or failed)",
    );
    expect(said).not.toMatch(/no scan has finished/i);
    expect(said).not.toMatch(/%/);
  });

  it("a rate not served at all: said as not served, never an empty figure", () => {
    const { successRate: _unserved, ...rest } = BASE;
    mount(rest);
    const said = tile();
    expect(said).toBe("Scans that completed—not known: the server did not serve a rate with this reading");
    expect(said).not.toMatch(/no scan has finished/i);
    expect(said).not.toMatch(/%/);
  });

  it("control: a served rate is drawn as it is", () => {
    mount({ ...BASE, successRate: 75 });
    expect(tile()).toBe("Scans that completed75%");
  });

  it("control: a served rate of zero is drawn as zero, not as absent", () => {
    mount({ ...BASE, successRate: 0 });
    expect(tile()).toBe("Scans that completed0%");
  });
});
