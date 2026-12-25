// @vitest-environment jsdom
/**
 * The Deletion page never sent `force`, so a scan the engine started with no
 * run id a stop can name -- which the server deletes only when forced
 * (DELETE /api/tests/:id?force=1, and the same for a client) -- could not be
 * deleted from it: the server refused, and the page offered nothing else.
 *
 * Now, as on the Tests screen, the confirmation names each such scan the
 * delete would take with it, says that no stop can be sent for it, that only
 * the Failsafe console reaches it, and that deleting anyway sends no stop; and
 * only then is the delete sent with force. Every other delete is sent as
 * before, without force: the server sends each running scan's stop first.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import DeletionManagement from "@/pages/DeletionManagement";
import { queryClient } from "@/lib/queryClient";

const at = new Date(Date.now() - 3_600_000).toISOString();
const BASE = {
  siteId: null, testType: "vulnerability-scan", startedAt: at, completedAt: null, severity: null,
  summary: "s", vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0,
  executedBy: null, isSample: false,
};
/** Running, with no run id a stop can name. */
const UNNAMED = { ...BASE, id: "unnamed", clientId: "c1", status: "running", findings: { runId: null, target: "https://acme.example/", results: null } };
/** Running, with the id " ": no run id to the screens, but a stop still reaches it by that id. */
const BLANK = { ...BASE, id: "blank", clientId: "c2", status: "running", findings: { runId: " ", target: "https://blank.example/", results: null } };
/** Running, with a run id. */
const NAMED = { ...BASE, id: "named", clientId: "c2", status: "running", findings: { runId: "run-7", target: "https://named.example/", results: null } };

/** What is on record of each client, counted before its delete is offered. */
const HOLDINGS = {
  goes: { findings: 0, sightings: 0, checks: 0, retests: 0, tests: 1, collections: 0, sites: 0, documents: 0 },
  activityLines: 0, backendEngagementId: null, running: { scans: 0, retests: 0 },
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
});

function serve() {
  const writes: Array<{ method: string; url: string }> = [];
  const data: Record<string, unknown> = {
    "/api/tests": [UNNAMED, NAMED, BLANK],
    "/api/clients": [
      { id: "c1", name: "Acme", company: "Acme", status: "active" },
      { id: "c2", name: "Other", company: "Other", status: "active" },
    ],
    "/api/documents": [],
    "/api/clients/c1/holdings": HOLDINGS,
    "/api/clients/c2/holdings": HOLDINGS,
    "/api/sample-data": { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 },
    "/api/auth/check": { authenticated: true, user: { id: "u1", username: "admin", role: "admin" } },
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      writes.push({ method, url: String(url) });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const found = data[String(url).split("?")[0]];
    return new Response(JSON.stringify(found ?? null), {
      status: found === undefined ? 404 : 200, headers: { "Content-Type": "application/json" },
    });
  }));
  render(<QueryClientProvider client={queryClient}><DeletionManagement /></QueryClientProvider>);
  return writes;
}

describe("the Deletion page", () => {
  it("deletes a test no stop can reach only after saying no stop can be sent and only the Failsafe console reaches it, then with force", async () => {
    const writes = serve();
    fireEvent.click(await screen.findByTestId("button-delete-tests-unnamed"));
    const said = await screen.findByTestId("text-delete-no-stop");
    expect(said.textContent).toContain("A scan this deletes (https://acme.example/) may still be running");
    expect(said.textContent).toContain("no run id a stop can name, so no stop can be sent");
    expect(said.textContent).toContain("Only the Failsafe console reaches it");
    expect(said.textContent).toContain("Deleting anyway sends no stop for it.");
    const confirm = screen.getByTestId("button-confirm-delete");
    expect(confirm.textContent).toBe("Delete without a stop");
    fireEvent.click(confirm);
    await waitFor(() => expect(writes).toEqual([{ method: "DELETE", url: "/api/tests/unnamed?force=1" }]));
  });

  it("deletes a client whose scan no stop can reach the same way", async () => {
    const writes = serve();
    fireEvent.click(await screen.findByTestId("button-delete-clients-c1"));
    expect((await screen.findByTestId("text-delete-no-stop")).textContent).toContain("(https://acme.example/)");
    await screen.findByTestId("what-goes");
    fireEvent.click(screen.getByTestId("button-confirm-delete"));
    await waitFor(() => expect(writes).toEqual([{ method: "DELETE", url: "/api/clients/c1?force=1" }]));
  });

  it("deletes a named running scan, a scan whose blank id a stop still reaches, and their client without force", async () => {
    const writes = serve();
    for (const button of ["button-delete-tests-named", "button-delete-tests-blank", "button-delete-clients-c2"]) {
      fireEvent.click(await screen.findByTestId(button));
      // A client's is counted first.
      await waitFor(() => expect((screen.getByTestId("button-confirm-delete") as HTMLButtonElement).disabled).toBe(false));
      expect(screen.queryByTestId("text-delete-no-stop")).toBeNull();
      expect(screen.getByTestId("button-confirm-delete").textContent).toBe("Delete");
      fireEvent.click(screen.getByTestId("button-confirm-delete"));
      await waitFor(() => expect(screen.queryByTestId("button-confirm-delete")).toBeNull());
    }
    expect(writes).toEqual([
      { method: "DELETE", url: "/api/tests/named" },
      { method: "DELETE", url: "/api/tests/blank" },
      { method: "DELETE", url: "/api/clients/c2" },
    ]);
  });
});
