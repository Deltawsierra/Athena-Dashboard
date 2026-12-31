/**
 * A reading has an age (item 57): health, an engine's state, anything shown
 * from a poll says when it was read, and past a stated bound it is shown as not
 * current, never as the state now.
 *
 * A poll that hangs does not fail: the query keeps its last answer and the
 * page went on drawing it as current -- the failsafe's governor "running", the
 * backend "ok", the engine's live list -- for as long as the read hung, or the
 * window slept. The age is counted here, on this page's clock, from when the
 * reading was taken (the server's read time where it serves one, servedReadTime,
 * else when this page's read of it came back), and re-counted every second.
 *
 * A read time ahead of this machine's clock cannot be aged: it is said as that,
 * and not shown as current. No read time at all is "not read yet".
 *
 * Display only: nothing here reads, waits or decides whether anything may be
 * pressed. tests/a-reading-has-an-age-and-past-its-bound-is-not-current.test.tsx
 * holds the bound.
 */
import { useEffect, useState } from "react";

import { spanWords } from "@/lib/timeWords";
import { cn } from "@/lib/utils";

/** How old each polled reading may be and still be shown as current. Each is a few of its polls. */
export const STALE_AFTER_MS = {
  /** Athena-Backend's health: the server's own bound for a reading (server/backend-health.ts staleAfterMs). */
  backendHealth: 60_000,
  /** The engine's list of live runs, read every 5 s. */
  engineRuns: 30_000,
  /** One run's own state, heard as the server looks for the runs its lists call running (server/routes.ts followRunsLeftRunning). */
  runState: 60_000,
  /** The failsafe's engine state (the governor and the command counts), read every 5 s. */
  failsafeState: 30_000,
} as const;

export type ReadingState = "not-read" | "current" | "stale" | "ahead";

export interface ReadingAgeRead {
  state: ReadingState;
  /** Milliseconds since the reading; null when not read, or ahead of this clock. */
  ageMs: number | null;
}

/** A read time as milliseconds: a number (0 or less is "not read"), an ISO string, or null. */
export function readTimeOf(readAt: number | string | null | undefined): number | null {
  if (typeof readAt === "number") return Number.isFinite(readAt) && readAt > 0 ? readAt : null;
  if (typeof readAt === "string") {
    const parsed = Date.parse(readAt);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * When a reading was taken, in milliseconds: the time this console's server
 * read it (`readAt`, ISO), where the answer carries one -- the failsafe
 * state, the engine's runs and status, a stop's answer -- and else
 * `receivedAt`, when this page's read of it came back (a query's
 * dataUpdatedAt; 0 when not read), as before the server served one. A
 * reading's age is then the reading's, not how long ago this page received
 * it: a read the server took late in a slow answer is not made younger.
 */
export function servedReadTime(served: unknown, receivedAt: number): number {
  const readAt = served !== null && typeof served === "object" ? (served as { readAt?: unknown }).readAt : undefined;
  const at = typeof readAt === "string" ? readTimeOf(readAt) : null;
  return at !== null && at > 0 ? at : receivedAt;
}

/** How old a reading is, and whether it is past `staleAfterMs`. Exactly at the bound is still current. */
export function readingAgeOf(readAt: number | string | null | undefined, now: number, staleAfterMs: number): ReadingAgeRead {
  const at = readTimeOf(readAt);
  if (at === null) return { state: "not-read", ageMs: null };
  const ageMs = now - at;
  // A second of skew between this machine and the server is not "ahead".
  if (ageMs < -1_000) return { state: "ahead", ageMs: null };
  const age = Math.max(0, ageMs);
  return { state: age > staleAfterMs ? "stale" : "current", ageMs: age };
}

/** Whether a reading may be drawn as the state now. */
export const isCurrent = (read: ReadingAgeRead): boolean => read.state === "current";

/** "4 s", "3 min", "2 h", "1 day 4 h", "3 days": past two hours by its size, as a time left is said (lib/timeWords.ts). */
export function ageWords(ms: number): string {
  if (ms < 60_000) return `${Math.floor(ms / 1000)} s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min`;
  return ms <= 7_200_000 ? `${Math.floor(ms / 3_600_000)} h` : spanWords(ms);
}

/** This page's clock, re-read every `everyMs`. */
export function useNow(everyMs = 1_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** The sentence for a reading's age. */
export function readingAgeWords(readAt: number | string | null | undefined, read: ReadingAgeRead, staleAfterMs: number): string {
  const at = readTimeOf(readAt);
  // A clock alone names no day: once the reading is another day's, its date is said with it.
  const today = at !== null && read.ageMs !== null && new Date(at).toDateString() === new Date(at + read.ageMs).toDateString();
  const clock = at === null ? "" : today || read.state === "ahead" ? new Date(at).toLocaleTimeString(undefined, { timeZoneName: "short" }) : new Date(at).toLocaleString(undefined, { timeZoneName: "short" });
  switch (read.state) {
    case "not-read":
      return "not read yet";
    case "ahead":
      return `read ${clock}, a time ahead of this machine's clock, so its age is not known and it is not shown as current`;
    case "stale":
      return `not current: read ${clock}, ${ageWords(read.ageMs as number)} ago, past the ${ageWords(staleAfterMs)} a reading is shown as current`;
    default:
      return `read ${clock}, ${ageWords(read.ageMs as number)} ago`;
  }
}

/**
 * Beside a scan a list calls running: from when that word is, once it is old,
 * or that the engine has not named the run since this console's server started.
 * Nothing while it is current or the scan has only just begun, and nothing from a server that does not say.
 */
export function RunningSince({ test, testId }: { test: { startedAt: string | Date; engineReadAt?: string | null }; testId: string }) {
  const now = useNow(5_000);
  if (test.engineReadAt === undefined) return null;
  const read = readingAgeOf(test.engineReadAt, now, STALE_AFTER_MS.runState);
  const begun = now - new Date(test.startedAt).getTime();
  if (isCurrent(read) || (read.state === "not-read" && begun < STALE_AFTER_MS.runState)) return null;
  return (
    <p className="text-[12px] text-sev-medium" data-testid={testId}>
      {read.state === "not-read"
        ? "This is as last recorded: the engine has not been heard on this run since this console's server started."
        : `This is as last recorded: the engine was last heard on this run ${read.ageMs === null ? "at a time ahead of this machine's clock" : `${ageWords(read.ageMs)} ago`}.`}
    </p>
  );
}

export default function ReadingAge({ readAt, staleAfterMs, now, className, testId }: {
  readAt: number | string | null | undefined;
  staleAfterMs: number;
  /** The clock to age it by; this component's own, re-read every second, when not given. */
  now?: number;
  className?: string;
  testId?: string;
}) {
  const own = useNow();
  const read = readingAgeOf(readAt, now ?? own, staleAfterMs);
  return (
    <span
      className={cn("text-muted-foreground", read.state === "stale" || read.state === "ahead" ? "text-sev-medium" : undefined, className)}
      data-testid={testId}
      data-reading={read.state}
    >
      {readingAgeWords(readAt, read, staleAfterMs)}
    </span>
  );
}
