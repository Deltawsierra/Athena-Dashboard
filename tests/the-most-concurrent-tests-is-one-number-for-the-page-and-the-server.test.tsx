// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import AIControlPanel from "@/pages/AIControlPanel";
import { MAX_CONCURRENT_TESTS, MIN_CONCURRENT_TESTS } from "@shared/ai-systems";
import { makeApp, signIn } from "./helpers";

/**
 * Max Concurrent Tests: the server took 1 to 1000, and the page's number box
 * said 20 was the most, so a limit set through the API read as out of range on
 * the page that shows it. Both take the one bound (shared/ai-systems.ts).
 */
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(cleanup);

it("the page offers the range the server takes, and a limit at its top is not out of it", () => {
  const settings = {
    id: "s", systemStatus: "operational", killSwitchEnabled: false, overrideMode: false, activeSystems: ["penetration-testing"],
    maxConcurrentTests: MAX_CONCURRENT_TESTS, autoShutdownThreshold: 90, lastModifiedBy: null, lastModifiedAt: new Date().toISOString(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: async () => settings } } });
  client.setQueryData(["/api/ai-control"], settings);
  render(<QueryClientProvider client={client}><AIControlPanel /></QueryClientProvider>);
  const box = screen.getByTestId("input-max-tests") as HTMLInputElement;
  expect([Number(box.min), Number(box.max)]).toEqual([MIN_CONCURRENT_TESTS, MAX_CONCURRENT_TESTS]);
  expect(box.validity.rangeOverflow).toBe(false);
});

it("the server takes both ends of it, and refuses one past either", async () => {
  const admin = await signIn(await makeApp());
  const set = async (maxConcurrentTests: number) => (await admin.patch("/api/ai-control").send({ maxConcurrentTests })).status;
  expect(await set(MAX_CONCURRENT_TESTS)).toBe(200);
  expect(await set(MAX_CONCURRENT_TESTS + 1)).toBe(400);
  expect(await set(MIN_CONCURRENT_TESTS)).toBe(200);
  expect(await set(MIN_CONCURRENT_TESTS - 1)).toBe(400);
});
