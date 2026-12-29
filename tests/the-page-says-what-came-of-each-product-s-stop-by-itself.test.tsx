// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { STOP_LIST_TIMING } from "@/components/StopList";
import { timeOf } from "@/components/OwedPauses";
import { _resetOwedPausesForTests } from "@/lib/owedPauses";
import { _resetProductStopsForTests } from "@/lib/productStops";
import { queryClient } from "@/lib/queryClient";
import Emergency from "@/pages/Emergency";
import Stops from "@/pages/Stops";
import StopsOnly from "@/pages/StopsOnly";
import type { StopPressed } from "@shared/product-stops";

/** The part of each product on the pages of the stops (components/ProductStops.tsx): one press for all, and an outcome for each. */
const AT = "2026-01-02T03:04:05.000Z";
const last = (over: Partial<StopPressed>): StopPressed =>
  ({ state: "taken", pressedAt: AT, since: AT, count: null, timesSent: 1, why: null, notes: [], takenBefore: null, inMemoryOnly: false, ...over });
const one = (customer: string | null, pressed: StopPressed | null = null, notSetUp: string | null = null) => ({ customer, notSetUp, last: pressed });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let products: Record<string, unknown> | null;
let sent: string[];
let answers: Record<string, () => Promise<Response>>;

beforeEach(() => {
  _resetProductStopsForTests();
  STOP_LIST_TIMING.everyMs = 40;
  products = { minotaur: one(null), achilles: { notSetUp: null, customers: [one("acme"), one("Harbor Bank")] } };
  sent = [];
  answers = {};
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") { sent.push(`${init.method} ${url}`); return (answers[url] ?? (() => new Promise<never>(() => undefined)))(); }
    if (url === "/api/stop-list" && products !== null) return json({ scans: [], retests: [], deployments: [], products: { asOf: Date.now(), ...products } });
    return json({ message: "not answered in this test" }, 503);
  }));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const said = (id: string) => screen.getByTestId(id).textContent;

describe("the stops of all three products", () => {
  it.each([
    ["Stops", () => <Stops admin />], ["Emergency", () => <Emergency holder="The night lead" onLogout={() => undefined} />],
    ["StopsOnly", () => <StopsOnly why="silent" username="ann" admin onLogout={() => undefined} />],
  ])("go by one press on %s with nothing read, and one that hangs holds no other", async (_name, page) => {
    products = null;
    answers["/api/ai-control"] = async () => json({ killSwitchEnabled: true });
    show(page());
    fireEvent.click(screen.getByTestId("button-stop-all-three"));
    expect(sent).toEqual(["POST /api/replicas/stop-all", "POST /api/achilles/stop-all", "POST /api/scans/stop-all", "PATCH /api/ai-control"]);
    expect((await screen.findByTestId("text-change-password-kill-switch")).textContent).toContain("The kill switch is engaged");
    expect(said("text-minotaur-stop")).toBe("Sent, no answer yet.");
    // Pressed again, they go again.
    fireEvent.click(screen.getByTestId("button-stop-all-three"));
    expect(sent).toHaveLength(8);
  });

  it("are each said in the words of their own answer", async () => {
    products = {
      minotaur: one(null, last({ state: "sending_again", timesSent: 4, why: "it answered 503" })),
      achilles: { notSetUp: null, customers: [
        one("acme", last({ notes: ["It was in force already."] })), one("Harbor Bank", last({ state: "refused", why: "the engine does not know this customer's key" })),
        one("Lakeside", null, "ATHENA_ACHILLES_STOP_KEY_LAKESIDE is not set"),
      ] },
    };
    show(<Stops admin />);
    await waitFor(() => expect(said("text-stop-customer-acme")).toBe(`In force since ${timeOf(AT)}. It was in force already.`));
    expect(said("text-stop-customer-Harbor Bank")).toBe("Nothing was stopped by this press: the engine does not know this customer's key.");
    expect(said("text-stop-customer-Lakeside")).toBe("Not set up here: ATHENA_ACHILLES_STOP_KEY_LAKESIDE is not set. Nothing was sent and nothing was stopped.");
    expect(screen.queryByTestId("button-stop-customer-Lakeside")).toBeNull();
    expect(said("text-minotaur-stop")).toBe(`Sent, no answer that it was taken, sending again. Sent 4 times since ${timeOf(AT)}. Last: it answered 503.`);
    products.minotaur = one(null, last({ count: 1 }));
    await waitFor(() => expect(said("text-minotaur-stop")).toBe(`Taken at ${timeOf(AT)}: 1 job stopped.`));
    fireEvent.click(screen.getByTestId("button-stop-customer-Harbor Bank"));
    expect(sent).toEqual(["POST /api/achilles/customers/Harbor%20Bank/stop"]);
  });

  it("say what is not set up here, and leave Athena's own to an administrator", async () => {
    products = { minotaur: one(null, null, "ATHENA_REPLICA_URL is not set, or is no address"), achilles: { notSetUp: "ATHENA_ACHILLES_STOP_URL is not set", customers: [] } };
    show(<Stops admin={false} />);
    await waitFor(() => expect(said("text-not-reached")).toContain("Achilles and Minotaur are not set up here"));
    expect(said("text-achilles-stop")).toContain("nothing was stopped");
    expect(said("text-athena-needs-admin")).toContain("Only an administrator");
    fireEvent.click(screen.getByTestId("button-stop-all-three"));
    expect(sent).toEqual(["POST /api/replicas/stop-all", "POST /api/achilles/stop-all", "POST /api/scans/stop-all"]);
  });
});
