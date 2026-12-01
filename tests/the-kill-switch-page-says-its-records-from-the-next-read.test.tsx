// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

import AIControlPanel from "@/pages/AIControlPanel";

/**
 * The kill switch answers once every stop is answered, before its records are
 * written (the owner's ruling of 1 Dec). Its answer says how many records are
 * being written and carries no record failure; what the records came to is
 * served on every read of the switch's state (GET /api/ai-control:
 * `killSwitchRecordsBeingWritten`, `writeFailures`, `writeFailuresNotListed`).
 *
 * The AI Control page says that read as it is: records still being written are
 * said as being written, never as written, and the page reads the state again
 * until they are; each record that could not be written is said, by count and
 * in the server's words; a value it cannot read is said as not known. With
 * none of these fields it says nothing about the records.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SETTINGS = {
  id: "s", systemStatus: "operational", killSwitchEnabled: false, overrideMode: false,
  activeSystems: ["penetration-testing"], maxConcurrentTests: 5, autoShutdownThreshold: 90,
  lastModifiedBy: null, lastModifiedAt: new Date().toISOString(),
};
const ENGAGED = { ...SETTINGS, killSwitchEnabled: true, systemStatus: "shutdown", activeSystems: [] };

/** The page over a first read of the switch's state; each later read answers the next of `then`, and the last again. */
function mount(first: unknown, then: unknown[] = []) {
  let reads = 0;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
    queryFn: async () => {
      if (then.length === 0) throw new Error("not read again");
      reads += 1;
      return then[Math.min(reads, then.length) - 1];
    } } } });
  client.setQueryData(["/api/ai-control"], first);
  render(<QueryClientProvider client={client}><AIControlPanel /></QueryClientProvider>);
  return { reads: () => reads };
}

const text = (testId: string) => (screen.queryByTestId(testId)?.textContent ?? null)?.replace(/\s+/g, " ").trim() ?? null;

describe("the AI Control page says what the kill switch's records came to, from the read of its state", () => {
  it("records still being written: said as being written, never as written or failed", () => {
    mount({ ...ENGAGED, killSwitchRecordsBeingWritten: 3 });
    expect(text("text-kill-switch-records-being-written")).toBe(
      "3 records of the kill switch are still being written: each is said here once it is written or could not be.",
    );
    expect(text("text-kill-switch-write-failures")).toBeNull();
  });

  it("one record being written is said in the singular", () => {
    mount({ ...ENGAGED, killSwitchRecordsBeingWritten: 1 });
    expect(text("text-kill-switch-records-being-written")).toBe(
      "1 record of the kill switch is still being written: it is said here once it is written or could not be.",
    );
  });

  it("records that could not be written: each said, in the server's words, after the stops", () => {
    mount({ ...ENGAGED, writeFailures: [
      "the record of the stop sent to run r1 could not be written: database is locked",
      "the record of engaging the kill switch could not be written: database is locked",
    ] });
    expect(text("text-kill-switch-write-failures")).toBe(
      "Every stop was sent first; 2 records of the kill switch could not be written " +
      "(the record of the stop sent to run r1 could not be written: database is locked; " +
      "the record of engaging the kill switch could not be written: database is locked).",
    );
    expect(text("text-kill-switch-records-being-written")).toBeNull();
  });

  it("failures past the ones listed are counted, never dropped", () => {
    mount({ ...ENGAGED, writeFailures: ["the record of the stop sent to run r1 could not be written: disk full"], writeFailuresNotListed: 4 });
    expect(text("text-kill-switch-write-failures")).toBe(
      "Every stop was sent first; 5 records of the kill switch could not be written " +
      "(the record of the stop sent to run r1 could not be written: disk full; 4 more, not listed here).",
    );
  });

  it("both at once: some still being written, some failed", () => {
    mount({ ...ENGAGED, killSwitchRecordsBeingWritten: 2, writeFailures: ["the note x could not be written: disk full"] });
    expect(text("text-kill-switch-records-being-written")).toMatch(/^2 records of the kill switch are still being written/);
    expect(text("text-kill-switch-write-failures")).toMatch(/^Every stop was sent first; 1 record of the kill switch could not be written/);
  });

  it("a value the page cannot read is said as not known, never as written", () => {
    mount({ ...ENGAGED, killSwitchRecordsBeingWritten: "several", writeFailures: "disk" });
    expect(text("text-kill-switch-records-not-known")).toBe(
      "Whether the kill switch's records were written is not known: the server's account of them could not be read.",
    );
    expect(text("text-kill-switch-records-being-written")).toBeNull();
    expect(text("text-kill-switch-write-failures")).toBeNull();
  });

  it("none of these fields: nothing is said about the records", () => {
    mount(ENGAGED);
    expect(text("text-kill-switch-records-being-written")).toBeNull();
    expect(text("text-kill-switch-write-failures")).toBeNull();
    expect(text("text-kill-switch-records-not-known")).toBeNull();
  });

  it("while records are being written the page reads the state again, until they are, and then says what they came to", async () => {
    const page = mount({ ...ENGAGED, killSwitchRecordsBeingWritten: 2 }, [
      { ...ENGAGED, killSwitchRecordsBeingWritten: 1 },
      { ...ENGAGED, writeFailures: ["the record of the stop sent to run r9 could not be written: disk full"] },
    ]);
    await waitFor(() => expect(text("text-kill-switch-write-failures")).toMatch(/run r9 could not be written: disk full/), { timeout: 5_000 });
    expect(text("text-kill-switch-records-being-written")).toBeNull();
    const reads = page.reads();
    expect(reads).toBeGreaterThanOrEqual(2);
    // Nothing is being written any more: the page stops reading.
    await new Promise((r) => setTimeout(r, 1_500));
    expect(page.reads()).toBe(reads);
  }, 15_000);

  it("the kill switch's own answer, which says only that its records are being written, draws its stops and no record failure", async () => {
    mount(SETTINGS, [ENGAGED]);
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.killSwitchEnabled !== true) return new Promise<Response>(() => {});
      return new Response(JSON.stringify({ ...ENGAGED, stops: { listed: true, scans: [] }, recordsBeingWritten: 1 }),
        { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    fireEvent.click(screen.getByTestId("button-kill-switch"));
    fireEvent.click(screen.getByTestId("button-confirm-kill-switch"));
    await waitFor(() => screen.getByTestId("text-kill-switch-stops"));
    expect(document.body.textContent).not.toMatch(/could not be written/);
  });
});
