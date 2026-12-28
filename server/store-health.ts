/**
 * Whether the store takes what it is given, from how it answers the calls it is
 * sent anyway (store-client.ts): nothing here asks it anything.
 *
 * A server whose disk is full goes on: its accounts are read, its sessions are in
 * this process's memory, and every Stop, pause and kill switch is sent. What it can
 * no longer do is keep anything, and an operator must see that: it is said once in
 * the log when it begins and once when it is over, on every page
 * (components/StoreNotice.tsx), and `/health` does not say "ok".
 *
 * `/health` still answers 200: a program that starts a server again when its health
 * fails would end every session and the kill switch's flag, both in memory now.
 */
import type { StoreHealth } from "@shared/store-health";
import { STORE_NOT_ANSWERED } from "./store-protocol";

/** What an error of the store's own says of it; null for one that is about the call (a constraint, a bad value). */
const WHY: ReadonlyArray<[RegExp, string]> = [
  [/^SQLITE_FULL/, "its disk is full"],
  [/^SQLITE_IOERR/, "its disk answers with an error, as a full one may"],
  [/^SQLITE_(READONLY|PERM|CANTOPEN)/, "its database file cannot be opened or written"],
  [/^SQLITE_(CORRUPT|NOTADB)/, "its database file is damaged"],
  [/^SQLITE_BUSY/, "another program holds its database"],
  [new RegExp(`^${STORE_NOT_ANSWERED}$`), "its database does not answer"],
];

/** Why the store failed the call this error answered, in plain words that follow a colon; null when it is not the store that failed. */
export function whyTheStoreFailed(cause: unknown): string | null {
  const code = cause !== null && typeof cause === "object" ? (cause as { code?: unknown }).code : undefined;
  if (typeof code !== "string") return null;
  return WHY.find(([pattern]) => pattern.test(code))?.[1] ?? null;
}

interface Failing { why: string; since: Date; calls: number }
let unsaved: Failing | null = null;
let unread: Failing | null = null;

/** A write that puts something in the store whatever is there, so that its success says the store takes writes again: a change to no row succeeds on a full disk. */
const SURELY_WRITES = /^((create|record)[A-Z]|saveOwedPause$|updateAIControlSettings$)/;
/** Who waits for the store to save again (untilItSaves). */
const waiting = new Set<() => void>();

/** Until the store saves again, or for `ms`, whichever is first: what could not be stored is tried again then. Keeps no process alive. */
export function untilItSaves(ms: number): Promise<void> {
  return new Promise((done) => {
    const go = () => {
      waiting.delete(go);
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(go, ms);
    timer.unref?.();
    waiting.add(go);
  });
}
/** Reads by what they are for, though they may write too (storage-sqlite.ts validateUser keeps a failed write to itself). */
const reads = (method: string, write: boolean) => !write || method === "validateUser";

/** How the store answered a call: `cause` null when it did what was asked. */
export function noteStoreAnswer(method: string, write: boolean, cause: unknown | null): void {
  const why = cause === null ? null : whyTheStoreFailed(cause);
  // An error about the call is an answer all the same, and says nothing of whether the store takes writes.
  if (cause !== null && why === null) return;
  if (reads(method, write)) {
    if (why === null) unread = null;
    else unread = { why, since: unread?.since ?? new Date(), calls: (unread?.calls ?? 0) + 1 };
    return;
  }
  if (why !== null) {
    if (unsaved === null) {
      console.error(`[store] Nothing is being saved: ${why} (${cause instanceof Error ? cause.message : String(cause)}; at ${method}). ` +
        "Stops, pauses and the kill switch are still sent. Sessions end with this server; a kill switch engaged now, and a pause " +
        "still owed, are in its memory only until they can be stored.");
    }
    unsaved = { why, since: unsaved?.since ?? new Date(), calls: (unsaved?.calls ?? 0) + 1 };
    return;
  }
  if (unsaved !== null && SURELY_WRITES.test(method)) {
    console.log(`[store] Saving again: ${unsaved.calls} write${unsaved.calls === 1 ? "" : "s"} from ${unsaved.since.toISOString()} on ` +
      `${unsaved.calls === 1 ? "was" : "were"} not saved, or not known to be`);
    unsaved = null;
    Array.from(waiting).forEach((go) => go());
  }
}

/** How the store stands, for `/health`; null while it takes what it is given. */
export function storeHealth(): StoreHealth | null {
  const failing = unread ?? unsaved;
  if (failing === null) return null;
  return { saves: unsaved === null && unread === null, reads: unread === null, why: failing.why, since: failing.since.toISOString() };
}

/** Test seam: as a server that has just started. */
export function _resetStoreHealthForTests(): void {
  unsaved = null;
  unread = null;
}
