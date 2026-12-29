// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { Outages } from "@/components/asked/Parts";
import DefenseNumbers, { DefenseNumbersView } from "@/components/authority/DefenseNumbers";
import { queryClient } from "@/lib/queryClient";
import { DEFENSE_NUMBERS_SAMPLE, OWN_ORDERS_SAMPLE } from "@/sample/measures";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const orders = OWN_ORDERS_SAMPLE as { outages: Array<Record<string, unknown> & { from_orders: { says: string; missing: { reads: string }; limits: Array<{ says: string }> } }> };

it("shows the backend's words with each limit beside its figure, an hour not counted as a gap, and no orders where an older backend serves none", () => {
  const made = orders.outages[0].from_orders;
  show(<Outages answer={orders} />);
  expect(screen.getByTestId("own-says").textContent).toBe(made.says);
  const missing = screen.getByTestId("own-missing");
  expect(within(missing).getByText(made.missing.reads)).toBeTruthy();
  expect(missing.textContent).toContain("Nothing here says that the outage caused it.");
  for (const limit of made.limits) expect(screen.getByTestId("own-orders").textContent).toContain(limit.says);
  expect(screen.getByTestId("gap").textContent).toBe("not counted");
  cleanup();
  const { from_orders: _from, ...older } = orders.outages[0];
  show(<Outages answer={{ ...orders, outages: [older, older] }} />);
  expect(screen.getAllByTestId("no-own-orders-here")).toHaveLength(1);
  expect(screen.queryByText("In the customer's own orders")).toBeNull();
});

it("shows every figure with what it does not prove, keeps 'not measured' apart from 0, and says an older backend once", async () => {
  show(<DefenseNumbersView answer={DEFENSE_NUMBERS_SAMPLE} />);
  const cards = screen.getAllByTestId("defense-figure"), lines = screen.getAllByTestId("unmeasured-figure");
  const all = [...cards, ...lines], of = (key: string) => all.find((one) => one.dataset.figure === key)!;
  expect([cards.length, lines.length, new Set(all.map((one) => one.dataset.figure)).size]).toEqual([6, 15, 21]);
  expect(screen.getByTestId("defense-count").textContent).toBe("6 of 21 measured");
  for (const figure of all) expect(within(figure).getByTestId("does-not-prove")).toBeTruthy();
  expect(within(screen.getByTestId("not-countable")).getByText(/propose/).parentElement!.textContent).toContain("not measured here");
  expect(of("unsafe_proposals").textContent).not.toContain("Count:");
  expect(screen.getByTestId("nothing-recorded").textContent).toContain("still in doubt");
  expect(of("stale_evidence").textContent).toContain("0 of 12 claims in force");
  expect(within(of("unauthorized_effect_by_campaign")).getByTestId("simulated")).toBeTruthy();
  cleanup();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "not_served", error: "no such route at this backend version" }), { status: 404, headers: { "Content-Type": "application/json" } })));
  show(<DefenseNumbers deployment="00000000-0000-4000-8000-00000000d001" />);
  expect((await screen.findByTestId("no-defense-numbers")).textContent).toContain("does not serve");
  expect(screen.queryByTestId("defense-section")).toBeNull();
});
