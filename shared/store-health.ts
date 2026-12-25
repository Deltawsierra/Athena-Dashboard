/**
 * Whether this server's own database takes what it is given, as GET /health says it
 * (server/store-health.ts) and every page reads it (components/StoreNotice.tsx).
 *
 * `/health` needs no session and reads no database, so it answers while neither can
 * be had: the sign-in page reads it too. It therefore says only what is here: no
 * path, no statement and no message of the database's.
 */

/** What stops a scan or a deployment while nobody can sign in to this console: said by the sign-in it refuses, and on its page. */
export const STOPS_WITHOUT_THIS_CONSOLE =
  "What still stops without this console: a signed pause, stand-down or terminate, sent with the mythos-failsafe CLI; " +
  "and a running scan, at the engine, with the engine's own key. Whoever was signed in here before can still press every Stop.";

export interface StoreHealth {
  /** Whether the last write was taken. */
  saves: boolean;
  /** Whether the last read was answered. */
  reads: boolean;
  /** Why not, in plain words that follow a colon ("its disk is full"). */
  why: string;
  /** Since when, ISO. */
  since: string;
}

/**
 * What a `/health` answer says of the store: null when it says "ok", and
 * "unreadable" when it cannot be read as either -- never "ok" from a shape this
 * does not know.
 */
export function storeHealthFrom(answer: unknown): StoreHealth | null | "unreadable" {
  if (answer === null || typeof answer !== "object") return "unreadable";
  const { status, store } = answer as { status?: unknown; store?: unknown };
  if (status === "ok" && store === undefined) return null;
  if (store === null || typeof store !== "object") return "unreadable";
  const { saves, reads, why, since } = store as Record<string, unknown>;
  if (typeof saves !== "boolean" || typeof reads !== "boolean" || typeof why !== "string" || typeof since !== "string") return "unreadable";
  return { saves, reads, why, since };
}
