// @vitest-environment jsdom
/**
 * A deletion is permanent, so each row of the Deletion page, and the confirmation it
 * opens, say which one it is: a test its target, its client and when it started; a
 * document its client and when it was added; a client its company, its address and when
 * it was added; and each its id, cut short where the short form is its alone.
 *
 * Two tests of one site read "penetration-test, completed" and nothing else, so a person
 * could not tell which one they were deleting. Where two still read alike but for the
 * id, the row and the confirmation say so. Nothing is refused or held back for it: the
 * deletion, and the stop it sends first for a running scan, go as they did.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import DeletionManagement from "@/pages/DeletionManagement";
import { queryClient } from "@/lib/queryClient";

const started = (minute: number) => new Date(Date.UTC(2026, 10, 2, 10, minute, 7)).toISOString();
/** A time as the page draws it, in the reader's own zone. */
const drawn = (iso: string) => new Date(iso).toLocaleString(undefined, { timeZoneName: "short" });
const test_ = (id: string, over: Record<string, unknown> = {}) => ({
  id, clientId: "c1", siteId: null, testType: "penetration-test", status: "completed", severity: null, startedAt: started(1), completedAt: started(9),
  summary: null, findings: { runId: "r", target: "https://acme.example/", results: [] }, vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0,
  lowCount: 0, executedBy: null, isSample: false, ...over,
});
const A = "1a2b3c4d-0000-4000-8000-000000000001", B = "5e6f7a8b-0000-4000-8000-000000000002", C = "9c0d1e2f-0000-4000-8000-000000000003";
const TWIN = "9c0d1e2f-1111-4000-8000-000000000004";
const DATA: Record<string, unknown> = {
  "/api/tests": [
    test_(A),
    test_(B, { startedAt: started(2), findings: { runId: "r2", target: "https://acme.example/admin", results: [] } }),
    // The same in every word, and their ids start alike too.
    test_(C, { clientId: "c2", startedAt: started(3) }),
    test_(TWIN, { clientId: "c2", startedAt: started(3) }),
    test_("bare", { clientId: null, startedAt: null, findings: null }),
  ],
  "/api/clients": [
    { id: "c1", name: "Acme", company: "Acme Holdings", email: "ops@acme.example", status: "active", createdAt: started(0) },
    { id: "c2", name: "Northwind", company: "Northwind", email: "ops@northwind.example", status: "active", createdAt: started(0) },
  ],
  "/api/documents": [
    { id: "d1", clientId: "c1", title: "Retest summary", documentType: "report", description: null, fileUrl: null, createdAt: started(4), createdBy: null },
    { id: "d2", clientId: "gone", title: "Retest summary", documentType: "report", description: null, fileUrl: null, createdAt: started(4), createdBy: null },
  ],
  "/api/sample-data": { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 },
  "/api/auth/check": { authenticated: true, user: { id: "u1", username: "admin", role: "admin" } },
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });

async function page() {
  const writes: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "GET") writes.push(`${init?.method} ${url}`);
    return new Response(JSON.stringify(DATA[String(url).split("?")[0]] ?? { success: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  render(<QueryClientProvider client={queryClient}><DeletionManagement /></QueryClientProvider>);
  await screen.findByTestId(`item-tests-${A}`);
  await screen.findByTestId("item-documents-d1");
  await screen.findByTestId("item-clients-c1");
  return writes;
}
/** What a row, or the confirmation, says of the thing: each of its lines. */
const lines = (from: HTMLElement) => within(from).getAllByTestId("which-one").map((one) => one.textContent);
const row = (kind: string, id: string) => screen.getByTestId(`item-${kind}-${id}`);
const confirming = async (kind: string, id: string) => {
  fireEvent.click(screen.getByTestId(`button-delete-${kind}-${id}`));
  return screen.findByTestId("deleting-which");
};

describe("which one a deletion is of", () => {
  it("two tests of one kind and status are told apart on their rows and in the confirmation", async () => {
    await page();
    const said = {
      [A]: ["Target https://acme.example/", "Client Acme", `Started ${drawn(started(1))}`, "Status completed", "Id 1a2b3c4d"],
      [B]: ["Target https://acme.example/admin", "Client Acme", `Started ${drawn(started(2))}`, "Status completed", "Id 5e6f7a8b"],
    };
    for (const id of [A, B]) {
      expect(row("tests", id).textContent).toContain("penetration-test");
      expect(lines(row("tests", id)), id).toEqual(said[id]);
      const dialog = await confirming("tests", id);
      expect(dialog.textContent).toContain("penetration-test");
      expect(lines(dialog), id).toEqual(said[id]);
      fireEvent.click(screen.getByTestId("button-cancel-delete"));
      await waitFor(() => expect(screen.queryByTestId("deleting-which")).toBeNull());
    }
    expect(within(row("tests", A)).queryByTestId("reads-alike")).toBeNull();
  });

  it("a client and a document say theirs, on the row and in the confirmation", async () => {
    await page();
    const client = ["Company Acme Holdings", "Email ops@acme.example", `Added ${drawn(started(0))}`, "Id c1"];
    expect(lines(row("clients", "c1"))).toEqual(client);
    expect(lines(await confirming("clients", "c1"))).toEqual(client);
    fireEvent.click(screen.getByTestId("button-cancel-delete"));
    await waitFor(() => expect(screen.queryByTestId("deleting-which")).toBeNull());
    const document = ["Type report", "Client Acme", `Added ${drawn(started(4))}`, "Id d1"];
    expect(lines(row("documents", "d1"))).toEqual(document);
    expect(lines(await confirming("documents", "d1"))).toEqual(document);
  });

  it("two that read alike but for the id say so, and give the whole id where its short form is shared", async () => {
    await page();
    for (const [id, other] of [[C, TWIN], [TWIN, C]]) {
      expect(lines(row("tests", id))).toContain(`Id ${id}`);
      expect(lines(row("tests", id)).join()).not.toContain(other);
      expect(within(row("tests", id)).getByTestId("reads-alike").textContent).toBe("1 other test reads the same but for its id.");
    }
    const dialog = await confirming("tests", C);
    expect(lines(dialog)).toContain(`Id ${C}`);
    expect(within(dialog).getByTestId("reads-alike").textContent).toBe("1 other test reads the same but for its id. Check the id before deleting.");
  });

  it("what is not recorded is said to be, never left out", async () => {
    await page();
    expect(lines(row("tests", "bare"))).toEqual(["Target not recorded", "Client not linked to one", "Started at a time not recorded", "Status completed", "Id bare"]);
    // A document of a client this page does not list: which one is not known, and its id is what is on record.
    expect(lines(row("documents", "d2"))).toContain("Client not listed here (gone)");
  });

  it("each delete button names what it deletes, and the deletion goes as it did", async () => {
    const writes = await page();
    expect(screen.getByRole("button", { name: "Delete penetration-test, id 1a2b3c4d" })).toBe(screen.getByTestId(`button-delete-tests-${A}`));
    await confirming("tests", C);
    // Reading alike refuses nothing: the button is enabled and one press deletes the one that was picked.
    const confirm = screen.getByTestId("button-confirm-delete") as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(writes).toEqual([`DELETE /api/tests/${C}`]));
  });
});
