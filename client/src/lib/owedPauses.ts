/**
 * The deployment pauses Athena-Backend has not saved yet, which this server
 * sends again until an answer says each is in force (server/owed-pauses.ts), as
 * every page of the console reads them: the banner under the top bar
 * (components/OwedPauses.tsx) and the pause's own control
 * (components/DeploymentPause.tsx).
 *
 * Read from this server's memory, on no stop's path, once a second while one is
 * owed. A read that fails takes nothing away: what was owed is shown as last
 * read, and said to be. It keeps its own state (no query cache), so the shell
 * shows it wherever the shell is drawn.
 */
import { useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/queryClient";

const ROUTE = "/api/assurance/owed-pauses";

/** Tests shorten these. */
export const OWED_TIMING = { owedMs: 1_000, otherwiseMs: 15_000, deadlineMs: 5_000 };

const STATES = ["owed", "paused", "not_in_force", "refused", "lifted"] as const;

export interface OwedPause {
  deploymentUuid: string;
  /** `unknown`: a state this page has no word for. Never read as paused. */
  state: (typeof STATES)[number] | "unknown";
  firstPressedAt: string | null;
  timesSent: number | null;
  lastAnswer: string | null;
  decision: string | null;
  endedAt: string | null;
  /** Why it is in the server's memory only, while it is; and when it was stored, once it could be after all. */
  notStored: string | null;
  storedAt: string | null;
}

export interface OwedReading {
  pauses: OwedPause[];
  /** Why the last read was not one, while an earlier one is shown; null when it was. */
  unread: string | null;
}

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

function pauseFrom(raw: unknown): OwedPause | null {
  const one = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const deploymentUuid = text(one?.deploymentUuid);
  if (one === null || deploymentUuid === null) return null;
  return {
    deploymentUuid,
    state: STATES.find((state) => state === one.state) ?? "unknown",
    firstPressedAt: text(one.firstPressedAt), lastAnswer: text(one.lastAnswer), decision: text(one.decision), endedAt: text(one.endedAt),
    notStored: text(one.notStored), storedAt: text(one.storedAt),
    timesSent: typeof one.timesSent === "number" && Number.isFinite(one.timesSent) ? one.timesSent : null,
  };
}

let reading: OwedReading = { pauses: [], unread: null };
let timer: ReturnType<typeof setTimeout> | null = null;
let latest = 0;
const listeners = new Set<() => void>();

function next(): void {
  if (timer !== null) clearTimeout(timer);
  timer = listeners.size === 0 ? null
    : setTimeout(() => void readOwedPauses(), reading.pauses.some((one) => one.state === "owed") ? OWED_TIMING.owedMs : OWED_TIMING.otherwiseMs);
}

/** Read how they stand now: on its own while a page shows them, and at once after a press. */
export async function readOwedPauses(): Promise<void> {
  const mine = (latest += 1);
  let late: ReturnType<typeof setTimeout> | undefined;
  let read: OwedReading;
  try {
    const answer = await Promise.race([
      apiFetch("GET", ROUTE),
      new Promise<never>((_, gone) => { late = setTimeout(() => gone(new Error("this server did not answer in time")), OWED_TIMING.deadlineMs); }),
    ]);
    if (!answer.ok) throw new Error(`this server answered HTTP ${answer.status}`);
    const body = (await answer.json()) as { pauses?: unknown } | null;
    if (!Array.isArray(body?.pauses)) throw new Error("this server's answer could not be read");
    read = { pauses: body.pauses.map(pauseFrom).filter((one): one is OwedPause => one !== null), unread: null };
  } catch (cause) {
    read = { pauses: reading.pauses, unread: cause instanceof Error ? cause.message : String(cause) };
  } finally {
    clearTimeout(late);
  }
  // An answer to an earlier read than the last one asked says nothing newer.
  if (mine !== latest) return;
  reading = read;
  listeners.forEach((listener) => listener());
  next();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) void readOwedPauses();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) next();
  };
}

export function useOwedPauses(): OwedReading {
  return useSyncExternalStore(subscribe, () => reading);
}

/** Test seam: forget what was read. */
export function _resetOwedPausesForTests(): void {
  latest += 1;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  reading = { pauses: [], unread: null };
}
