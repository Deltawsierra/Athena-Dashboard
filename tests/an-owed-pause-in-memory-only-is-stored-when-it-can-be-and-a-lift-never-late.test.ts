import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

import { MemStorage } from "../server/storage";
import { OwedPauses, owedPauseTiming, type OwedPauseStore, type OwedPauseView, type PauseAnswer, type PauseOwed } from "../server/owed-pauses";
import { _resetStoreHealthForTests, noteStoreAnswer } from "../server/store-health";

/**
 * A pause this console owes while the store takes no write is in its memory only: a
 * restart would forget it, and nothing said so. It is stored as soon as the store
 * saves anything again, and each page says which of the two it is.
 *
 * Never the reverse: a pause that was lifted while the store took no write is ended
 * on the record once it can be -- a console that starts must not send it again --
 * but that late end ends nothing that was sent since. Another console's press of the
 * same deployment, made after the lift, was ended by it.
 */

const FULL = Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" });
const OWED: PauseOwed = { ok: false, owed: true, status: 503, detail: "Not paused. Send it again.", decision: "ready", retryAfterMs: 100 };
const WHO = { userId: "user-1", ipAddress: "127.0.0.1" };
const was = { ...owedPauseTiming };

/** The store the consoles share, as each reaches it: one whose `full` is set takes none of its writes. */
let shared: MemStorage;
function reached() {
  const state = { full: false };
  const write = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => (...args: A): Promise<R> => (state.full ? Promise.reject(FULL) : call(...args));
  const store: OwedPauseStore = {
    getOwedPauses: () => shared.getOwedPauses(),
    saveOwedPause: write((row) => shared.saveOwedPause(row)), noteOwedPause: write((uuid, note) => shared.noteOwedPause(uuid, note)),
    endOwedPause: write((...args: Parameters<MemStorage["endOwedPause"]>) => shared.endOwedPause(...args)),
  };
  return Object.assign(state, { store });
}
const consoles: OwedPauses[] = [];
function aConsole(at: ReturnType<typeof reached>, send: () => Promise<PauseAnswer> = async () => OWED) {
  const ended: OwedPauseView[] = [];
  const sent = vi.fn(send);
  const pauses = new OwedPauses({ store: at.store, send: sent, ended: (view) => { ended.push(view); } });
  consoles.push(pauses);
  return { pauses, sent, ended, one: (uuid: string) => pauses.list().find((view) => view.deploymentUuid === uuid) };
}
const onRecord = async (uuid: string) => (await shared.getOwedPauses()).find((row) => row.deploymentUuid === uuid);

beforeEach(() => {
  shared = new MemStorage();
  Object.assign(owedPauseTiming, { retryMs: 30, leastMs: 30, storeRetryMs: 30, storeRetryMostMs: 30 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  for (const one of consoles.splice(0)) one.halt();
  Object.assign(owedPauseTiming, was);
  _resetStoreHealthForTests();
  vi.restoreAllMocks();
});

describe("a pause owed while the store takes no write", () => {
  it("is said to be in memory only, and why; and from when it was stored on, by itself", async () => {
    const store = reached();
    store.full = true;
    const { pauses, one } = aConsole(store);
    const uuid = randomUUID();
    pauses.owe(uuid, new Date(), WHO, OWED);
    await vi.waitFor(() => expect(one(uuid)).toMatchObject({ state: "owed", notStored: "database or disk is full", storedAt: null }));
    store.full = false;
    await vi.waitFor(() => expect(one(uuid)).toMatchObject({ state: "owed", notStored: null, storedAt: expect.stringMatching(/^\d{4}-/) }));
    expect(await onRecord(uuid)).toMatchObject({ state: "owed", presses: 1, userId: "user-1" });
  });

  it("is stored as soon as the store saves anything, not when its own next try is due", async () => {
    Object.assign(owedPauseTiming, { storeRetryMs: 3_600_000, storeRetryMostMs: 3_600_000 });
    const store = reached();
    store.full = true;
    const { pauses, one } = aConsole(store);
    const uuid = randomUUID();
    noteStoreAnswer("createActivityLog", true, FULL);
    pauses.owe(uuid, new Date(), WHO, OWED);
    await vi.waitFor(() => expect(one(uuid)?.notStored).toBe("database or disk is full"));
    store.full = false;
    noteStoreAnswer("createActivityLog", true, null);
    await vi.waitFor(() => expect(one(uuid)?.storedAt).toMatch(/^\d{4}-/));
  });

  it("one stored at once says neither", async () => {
    const { pauses, one } = aConsole(reached());
    const uuid = randomUUID();
    pauses.owe(uuid, new Date(), WHO, OWED);
    await vi.waitFor(async () => expect(await onRecord(uuid)).toBeDefined());
    expect(one(uuid)).toMatchObject({ notStored: null, storedAt: null });
  });
});

describe("a lift the store did not take", () => {
  /** Two consoles on one store; a pause owed on the first and kept; lifted there while its writes fail. */
  async function liftedUnstored() {
    const store = reached();
    const first = aConsole(store);
    const uuid = randomUUID();
    first.pauses.owe(uuid, new Date(), WHO, OWED);
    await vi.waitFor(async () => expect(await onRecord(uuid)).toBeDefined());
    store.full = true;
    first.pauses.lifted(uuid);
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    return { store, first, uuid };
  }

  it("is ended on the record once it can be: no console that starts sends it again", async () => {
    const { store, uuid } = await liftedUnstored();
    expect(await onRecord(uuid)).toBeDefined();
    store.full = false;
    await vi.waitFor(async () => expect(await onRecord(uuid)).toBeUndefined());
  });

  it("ends no pause pressed on another console since: that one goes on being sent", async () => {
    const { store, uuid } = await liftedUnstored();
    await new Promise((later) => setTimeout(later, 20));
    const second = aConsole(reached());
    second.pauses.owe(uuid, new Date(), { userId: "user-2", ipAddress: null }, OWED);
    await vi.waitFor(async () => expect((await onRecord(uuid))?.presses).toBe(2));
    store.full = false;
    await new Promise((later) => setTimeout(later, 300));
    expect(await onRecord(uuid), "still owed on the record").toBeDefined();
    const sent = second.sent.mock.calls.length;
    await vi.waitFor(() => expect(second.sent.mock.calls.length).toBeGreaterThan(sent + 1));
    expect(second.one(uuid)).toMatchObject({ state: "owed" });
  });
});
