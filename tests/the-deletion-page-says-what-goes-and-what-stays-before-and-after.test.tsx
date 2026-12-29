// @vitest-environment jsdom
/**
 * "This action cannot be undone and all associated data will be lost", the page said, and a
 * client's findings stayed. It says now, counted, what a delete takes and what stays and
 * why, before it is pressed and after; it offers no client's delete before it has counted;
 * and it promises nothing of the stores this console does not write.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import DeletionManagement from "@/pages/DeletionManagement";
import { Toaster } from "@/components/ui/toaster";
import { queryClient } from "@/lib/queryClient";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });

const GOES = { findings: 12, sightings: 40, checks: 1, retests: 0, tests: 3, collections: 2, sites: 1, documents: 0 };
const NONE = { findings: 0, sightings: 0, checks: 0, retests: 0, collections: 0 };
const TOOK = "12 findings, 40 records of runs that looked for a finding, 1 retest verdict, 3 scans and tests, 2 copies of scans' records at Athena-Backend, 1 site.";
type Answer = { status?: number; body: unknown };

async function page({ holdings = {}, left = NONE, role = "admin", answers = {} }: {
  holdings?: Record<string, unknown>; left?: unknown; role?: string; answers?: Record<string, Answer>;
} = {}) {
  const at: Record<string, Answer> = {
    "GET /api/clients": { body: [{ id: "c1", name: "Acme", company: "Acme", email: "a@acme.example", status: "active" }] },
    "GET /api/tests": { body: [{ id: "t1", clientId: "c1", testType: "manual", status: "completed", findings: null, startedAt: null }] },
    "GET /api/documents": { body: [{ id: "d1", clientId: "c1", title: "Report", documentType: "report", createdAt: null }] },
    "GET /api/sample-data": { body: { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 } },
    "GET /api/auth/check": { body: { authenticated: true, user: { id: "u1", username: "somebody", role } } },
    "GET /api/left-behind": { body: left },
    "GET /api/clients/c1/holdings": { body: { goes: GOES, activityLines: 7, backendEngagementId: 31, running: { scans: 0, retests: 0 }, ...holdings } },
    ...answers,
  };
  const sent: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const line = `${init?.method ?? "GET"} ${url}`;
    sent.push(line);
    const { status = 200, body } = at[line] ?? { status: 404, body: { message: "Not found" } };
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
  render(<QueryClientProvider client={queryClient}><DeletionManagement /><Toaster /></QueryClientProvider>);
  await screen.findByTestId("button-delete-clients-c1");
  await screen.findByTestId("button-delete-documents-d1");
  return { at, sent, writes: () => sent.filter((one) => !one.startsWith("GET")) };
}
const pick = async (kind: string, id: string) => {
  fireEvent.click(await screen.findByTestId(`button-delete-${kind}-${id}`));
  return screen.findByRole("alertdialog");
};
const confirm = () => screen.getByTestId("button-confirm-delete") as HTMLButtonElement;

describe("a client's delete", () => {
  it("says beforehand what goes and what stays and why, counted, and afterwards what was done", async () => {
    const { at } = await page();
    const dialog = await pick("clients", "c1");
    expect((await screen.findByTestId("what-goes")).textContent).toBe(`The client's entry, ${TOOK}`);
    const stays = within(dialog).getByTestId("what-stays").textContent!;
    expect(stays).toContain("7 lines of the activity log. It shows who did what and when, each Stop among it");
    expect(stays).toContain("Every stop in force, and every one still owed. They belong to a deployment, not to a client, and go on being sent.");
    expect(stays).toContain("Engagement 31 at Athena-Backend. It is marked completed, which ends what it allowed, and is not deleted");
    expect(stays).toContain("The records of Athena-Backend, the scan engine and Achilles. They keep their own of each scan, finding and report. This console asks none of them to remove any.");
    expect(stays).toContain("a backup");
    expect(screen.queryByTestId("still-running")).toBeNull();
    expect(document.body.textContent).not.toMatch(/all associated data|permanent|unrecoverable/i);

    at["DELETE /api/clients/c1"] = { body: { success: true, removed: { ...GOES, findings: 13 }, activityLines: 8, backendEngagementId: 31, notRecorded: true } };
    fireEvent.click(confirm());
    // What the delete says it took, not what was counted before.
    const done = await screen.findByTestId("what-was-done");
    expect(done.textContent).toContain(`Acme is deleted from this consoleWhat went: the client's entry, ${TOOK.replace("12 findings", "13 findings")}`);
    expect(done.textContent).toContain("8 lines of the activity log.");
    expect(done.textContent).toContain("This delete could not be written into the activity log: write down who did it, and when.");
  });

  it("is not offered before it is counted, nor while that cannot be read, which it says", async () => {
    const { at, writes } = await page({ answers: { "GET /api/clients/c1/holdings": { status: 503, body: { message: "the store did not answer in time; nothing was read" } } } });
    await pick("clients", "c1");
    expect(confirm().disabled).toBe(true);
    expect((await screen.findByTestId("holdings-unread")).textContent).toContain("the store did not answer in time; nothing was read), so what would go is not known and it cannot be deleted yet.");
    expect(confirm().disabled).toBe(true);
    at["GET /api/clients/c1/holdings"] = { body: { goes: GOES, activityLines: 0, backendEngagementId: null, running: { scans: 0, retests: 0 } } };
    fireEvent.click(screen.getByTestId("button-read-holdings"));
    await waitFor(() => expect(confirm().disabled).toBe(false));
    expect(screen.getByTestId("what-stays").textContent).not.toContain("Engagement");
    expect(writes()).toEqual([]);
  });

  it("with runs that may still go, says that each is sent its stop and nothing goes until each has ended; and says the server's answer", async () => {
    const { at, writes } = await page({ holdings: { running: { scans: 2, retests: 1 } } });
    await pick("clients", "c1");
    expect((await screen.findByTestId("still-running")).textContent).toBe("2 scans and 1 retest of this client may still be running. " +
      "Pressing Delete sends each its stop, and nothing is deleted until every one has ended. Where the engine gives a stop no answer, the client goes all the same, and the stop is sent again until it is answered.");
    at["DELETE /api/clients/c1"] = { status: 409, body: { message: "Nothing is deleted yet. 3 runs of this client were sent a stop and have not been seen to end.", reason: "still_ending" } };
    fireEvent.click(confirm());
    expect((await screen.findByText("Not deleted")).parentElement!.textContent).toContain("Nothing is deleted yet. 3 runs of this client were sent a stop");
    expect(writes()).toEqual(["DELETE /api/clients/c1"]);
    expect(screen.queryByTestId("what-was-done")).toBeNull();
    expect(screen.getByTestId("item-clients-c1")).toBeTruthy();
  });
});

it("a test's delete says that its findings stay with the client; a document's what of it stays", async () => {
  await page();
  expect((await pick("tests", "t1")).textContent).toContain("Its record here goes. The findings it filed stay with its client, with each time one was seen");
  expect(confirm().disabled).toBe(false);
  fireEvent.click(screen.getByTestId("button-cancel-delete"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect((await pick("documents", "d1")).textContent).toContain("Its record here goes. The lines about it in the activity log stay.");
});

describe("what earlier deletes left behind", () => {
  const LEFT = { findings: 5, sightings: 9, checks: 0, retests: 1, collections: 0 };
  it("is named with its number, and an administrator removes it, asked once more", async () => {
    const { at, writes } = await page({ left: LEFT });
    expect((await screen.findByTestId("left-behind")).textContent).toContain("5 findings, 9 records of runs that looked for a finding, 1 record of a retest's run. " +
      "The client or the scan they belong to is gone, and no other page shows them.");
    fireEvent.click(await screen.findByTestId("button-remove-left-behind"));
    expect(writes()).toEqual([]);
    at["DELETE /api/left-behind"] = { body: { removed: LEFT } };
    at["GET /api/left-behind"] = { body: NONE };
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove 15 for good" }));
    await waitFor(() => expect(screen.queryByTestId("left-behind")).toBeNull());
    expect(writes()).toEqual(["DELETE /api/left-behind"]);
  });

  it("has no button for anybody else, is not there when there is none, and says when it could not be read", async () => {
    await page({ left: LEFT, role: "user" });
    expect((await screen.findByTestId("left-behind")).textContent).toContain("An administrator can remove them here.");
    expect(screen.queryByTestId("button-remove-left-behind")).toBeNull();
    cleanup(); queryClient.clear();
    const { sent } = await page();
    await waitFor(() => expect(sent).toContain("GET /api/left-behind"));
    expect(screen.queryByTestId("left-behind")).toBeNull();
    cleanup(); queryClient.clear();
    await page({ answers: { "GET /api/left-behind": { status: 500, body: { message: "disk I/O error" } } } });
    expect((await screen.findByTestId("left-behind")).textContent).toBe("Whether earlier deletes left rows behind could not be read: disk I/O error.");
  });
});
