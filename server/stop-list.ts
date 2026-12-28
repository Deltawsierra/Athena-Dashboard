/**
 * What a stop is pressed from, held in memory: the one list a person needs when
 * nothing else can be read.
 *
 * Which scans may be running is read from the tests this process remembers
 * (storage.peekAllTests), and which retests from the watches it keeps. Which
 * deployments there are was only ever known to a page that had just read them from
 * Athena-Backend as a signed-in person: with no such sign-in -- an emergency session,
 * a person whose backend sign-in has ended, a backend that does not answer reads --
 * there was a Pause and nothing to press it on but an id. So the console keeps each
 * deployment's id, name and environment whenever somebody reads them, and says when
 * that was. It keeps nothing else of one: no decision, no finding.
 *
 * SAFETY: nothing here is awaited by a request. The kept list is read from the store
 * once, as the server starts, and written behind the read that brought it; a store
 * that fails costs only what a restart would have remembered.
 */
import type { KnownDeployment } from "@shared/schema";
import type { StopListDeployment } from "@shared/stop-list";
import { storage } from "./storage-unified";

/** A deployment nobody has read for this long is no longer listed. It can still be paused by its id. */
export const KEPT_FOR_MS = 90 * 24 * 60 * 60 * 1000;
/** One read again is written again no more often than this: a page that polls writes nothing. */
const WRITE_AGAIN_MS = 24 * 60 * 60 * 1000;
/** The most that are kept, newest read first. */
const MOST_KEPT = 5_000;

const known = new Map<string, KnownDeployment>();
/** What the store holds of each, as far as this process knows. */
const written = new Map<string, KnownDeployment>();

const text = (value: unknown, most: number): string => (typeof value === "string" ? value.slice(0, most) : "");

/** Deployments just read from the backend. The write goes behind; nothing waits for it. */
export function noteDeployments(rows: ReadonlyArray<{ uuid: string; name: string; environment: string }>, now = new Date()): void {
  const changed: KnownDeployment[] = [];
  for (const row of rows) {
    if (typeof row?.uuid !== "string" || row.uuid === "") continue;
    const one: KnownDeployment = { uuid: row.uuid, name: text(row.name, 300), environment: text(row.environment, 100), seenAt: now };
    known.set(one.uuid, one);
    const kept = written.get(one.uuid);
    if (!kept || kept.name !== one.name || kept.environment !== one.environment || now.getTime() - kept.seenAt.getTime() > WRITE_AGAIN_MS) {
      changed.push(one);
    }
  }
  if (changed.length === 0) return;
  for (const one of changed) written.set(one.uuid, one);
  Promise.resolve().then(() => storage.saveKnownDeployments(changed)).catch((cause: unknown) => {
    // Written with the next read of them.
    for (const one of changed) if (written.get(one.uuid) === one) written.delete(one.uuid);
    console.error(`[stop-list] ${changed.length} deployment name(s) could not be kept; they are listed until this server restarts: ${
      cause instanceof Error ? cause.message : String(cause)}`);
  });
}

/** Read what was kept, in the background, as the server starts. A read from the backend made meanwhile stands. */
export async function learnKnownDeployments(): Promise<void> {
  for (const one of await storage.getKnownDeployments()) {
    written.set(one.uuid, one);
    const now = known.get(one.uuid);
    if (!now || now.seenAt < one.seenAt) known.set(one.uuid, one);
  }
}

/** Every deployment there is to pause, by name. From memory. */
export function knownDeployments(now = Date.now()): StopListDeployment[] {
  return Array.from(known.values())
    .filter((one) => now - one.seenAt.getTime() < KEPT_FOR_MS)
    .sort((a, b) => b.seenAt.getTime() - a.seenAt.getTime())
    .slice(0, MOST_KEPT)
    .sort((a, b) => a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid))
    .map((one) => ({ uuid: one.uuid, name: one.name, environment: one.environment, seenAt: one.seenAt.toISOString() }));
}

/** Test seam: forget everything this process holds. */
export function _resetStopListForTests(): void {
  known.clear();
  written.clear();
}
