// @vitest-environment jsdom
/**
 * A step in a claim's history is a machine's only when Athena-Backend says so.
 *
 * The history drew every step with no actor as "machine". The backend says in
 * another field whose a step is (ClaimEventSerializer.get_attribution):
 * `attribution.kind` is "machine" for a derive, an invalidation or the evidence
 * audit, and "account" for a move an account made, whose name it keeps when the
 * account is removed and then says `account_removed`. This server dropped the
 * field. A step from a backend that does not serve it, or an account's whose
 * name was not kept, has no actor on record: nobody says it was a machine.
 *
 * The answers go through the real route, then the panel draws what it gave.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import { ClaimEventLedger } from "@/pages/Assurance";
import { getQueryFn } from "@/lib/queryClient";
import { standIn } from "./helpers/bad-rows";

const step = (over: Record<string, unknown>) => ({
  uuid: "ev", from_status: "unknown", from_status_label: "Unknown", to_status: "supported", to_status_label: "Supported",
  actor: null, cause: "", note: "", created_at: "2026-11-02T00:00:00Z", ...over,
});
const MACHINE = { kind: "machine", account: null, human: null, personal_intent: "not_established" };
const account = (name: string | null, removed: boolean) => ({
  kind: "account", account: name, account_removed: removed, carried_from_event: null, human: null, personal_intent: "not_established",
});

let backend: Awaited<ReturnType<typeof standIn>>;
beforeAll(async () => { backend = await standIn(); }, 120_000);
afterAll(async () => { await backend.close(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Whose each step is, as the claim's history draws it for what the backend served. */
async function drawn(events: unknown[]): Promise<string[]> {
  backend.serve({ "/api/assurance/claims/c-1/events/": events });
  const answer = await backend.user.get("/api/assurance/claims/c-1/events");
  expect(answer.status).toBe(200);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(answer.body), { status: 200, headers: { "Content-Type": "application/json" } })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: getQueryFn({ on401: "throw" }) } } });
  render(<QueryClientProvider client={client}><ClaimEventLedger claimUuid="c-1" /></QueryClientProvider>);
  return (await screen.findAllByTestId("claim-event-actor")).map((one) => one.textContent ?? "");
}

describe("whose step it is, in a claim's history", () => {
  it("is the machine's where the backend says so, and the account's by its name", async () => {
    expect(await drawn([
      step({ uuid: "e1", attribution: MACHINE }),
      step({ uuid: "e2", actor: "alex", attribution: account("alex", false) }),
    ])).toEqual(["machine", "alex"]);
  });

  it("names an account that was removed since, and says it was", async () => {
    expect(await drawn([step({ actor: "sam", attribution: account("sam", true) })])).toEqual(["sam (account removed)"]);
  });

  it("is not recorded, and never the machine's, where no name was kept, none is served, or the field cannot be read", async () => {
    expect(await drawn([
      step({ uuid: "e1", attribution: account(null, true) }),
      step({ uuid: "e2" }),
      step({ uuid: "e3", attribution: "machine" }),
    ])).toEqual(["actor not recorded", "actor not recorded", "actor not recorded"]);
  });
});
