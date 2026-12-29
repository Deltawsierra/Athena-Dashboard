/**
 * The trail of failsafe stops, on the Failsafe console: the newest events, how many there are in
 * all, and the way to the rest.
 *
 * Athena-Backend answers a page of at most 200 and says beside it how much of the trail that is
 * (shared/trail-page.ts). What it did not say is said to be that: an older one says nothing, and
 * then this shows what it was given and never that it is all.
 *
 * HELD STILL WHILE READ. The newest page is read again every 15 seconds, and each new event moves
 * its end. So once a person opens more, the pages in hand are held as they were read, the next is
 * read on from the last of them, and events recorded since are counted, not mixed in.
 *
 * It is a record and no control: no stop is on it, and none waits for it.
 */
import { useState, type ReactNode } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { TrailPage } from "@shared/trail-page";

import GlassCard from "@/components/GlassCard";
import { UnreadableRows, unreadableIn } from "@/components/authority/parts";
import { Label as AthenaLabel } from "@/components/mythos/atoms";
import { Button } from "@/components/ui/button";
import { errorMessage, loaded } from "@/lib/loaded";
import { rowsRead, type RowsRead } from "@/lib/queryClient";
import { momentWords } from "@/lib/timeWords";

interface FailsafeAuditEvent {
  uuid: string;
  timestamp: string;
  event: string;
  commandUuid: string | null;
  actor: string | null;
  detail: Record<string, unknown>;
}

type Page = RowsRead<FailsafeAuditEvent>;
type Read = FailsafeAuditEvent[] | Page;

const TRAIL = "/api/failsafe/audit";
/** The query's body is the list "events", and the headers beside a page of it come with it (lib/queryClient.ts). */
const META = { unreadableRows: "events", trailPage: true };
/** How many are drawn until more is asked for. */
const NEWEST = 20;
const UNSAID: TrailPage = { total: null, more: null, next: null };

/** Why a start will never be delivered, when the trail's `superseded` event says so. */
function supersededReason(event: FailsafeAuditEvent): string | undefined {
  const reason = event.event === "superseded" ? event.detail?.reason : undefined;
  return typeof reason === "string" && reason !== "" ? reason : undefined;
}

const events = (count: number) => (count === 1 ? "1 event" : `${count} events`);

/**
 * How much of the trail is drawn, in words: `drawn` of the `given` rows read so far (those that
 * could not be read among them), against what was said beside the last page. "All" only where
 * Athena-Backend counts as many as it gave and says none are left.
 */
function trailSaid(drawn: number, given: number, { total, more, next }: TrailPage): string {
  if (total === null && more === null) {
    const shown = drawn === given ? `Showing the ${events(given)}` : `Showing the newest ${drawn} of the ${events(given)}`;
    return `${shown} Athena-Backend gave. It did not say whether the trail holds more, so this may not be all of it.`;
  }
  if (total === null) {
    const shown = drawn === given ? `Showing ${events(given)}` : `Showing the newest ${drawn} of ${events(given)} read`;
    return `${shown}, and ${more ? "more are left" : "none are left"}. How many the trail holds was not said.`;
  }
  if (given === 0) return `Athena-Backend counts ${events(total)} and gave none of them here: what they are is not known.`;
  if (more === false && drawn === given) {
    if (given === total) return total === 1 ? "Showing the 1 event there is." : `Showing all ${total} events.`;
    if (given < total) return `Showing ${drawn} of ${events(total)}. Athena-Backend says none are left, so ${total - given} of those it counts were not given.`;
    return `Showing ${events(drawn)}. Athena-Backend counts ${total}, fewer than it gave.`;
  }
  const shown = `Showing the newest ${drawn} of ${events(total)}.`;
  if (more === null) return `${shown} Athena-Backend did not say whether more are left.`;
  return more && next === null && drawn === given ? `${shown} More are left, and Athena-Backend gave no way to read on.` : shown;
}

/** What was recorded since the pages in hand were read: `above` rows, or more than the newest page holds (negative). */
function newerSaid(above: number): string {
  if (above === 0) return "The events are held as they were read while earlier ones are open.";
  if (above < 0) return "More newer events than one page holds have been recorded since this was read.";
  return `${above === 1 ? "1 newer event has" : `${above} newer events have`} been recorded since this was read.`;
}

function Row({ event }: { event: FailsafeAuditEvent }) {
  const why = supersededReason(event);
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3" data-testid="trail-event" data-event={event.uuid}>
      <div className="min-w-0">
        <span className="font-medium">{typeof event.event === "string" ? event.event.replace(/_/g, " ") : "an event with no name"}</span>
        {event.actor && <span className="ml-2 text-sm text-muted-foreground">by {event.actor}</span>}
        {/* A start the engine's poll will never deliver: why, in the control plane's own words. */}
        {why !== undefined && (
          <p className="text-xs text-muted-foreground" data-testid="text-superseded-reason" data-command={event.commandUuid ?? ""}>
            {event.commandUuid && <>Command <span className="athena-mono">{event.commandUuid}</span>: </>}
            {why}
          </p>
        )}
      </div>
      <span className="athena-mono shrink-0 text-xs text-muted-foreground">{momentWords(event.timestamp)}</span>
    </div>
  );
}

const NOTE = "px-5 py-3 text-sm text-muted-foreground";
const EMPTY = "py-8 text-center text-sm text-muted-foreground";

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="mt-8" data-testid="failsafe-trail">
      <AthenaLabel>Failsafe activity</AthenaLabel>
      <GlassCard className="mt-3" bodyClassName="p-0">
        <div className="divide-y divide-border/50">{children}</div>
      </GlassCard>
    </div>
  );
}

export default function FailsafeTrail({ canOperate, showActivity }: { canOperate: boolean; showActivity: boolean }) {
  const reads = canOperate && showActivity;
  const newest$ = loaded(useQuery<Read>({ queryKey: [TRAIL], enabled: reads, refetchInterval: 15_000, meta: META }));
  /** The first page as it was when more was opened, and the places read on from since; null while the newest are drawn. */
  const [held, setHeld] = useState<{ first: Page; from: string[] } | null>(null);
  const laterQ = useQueries({
    // A page read on from a place never changes: the trail is only ever added to, above it.
    queries: (held?.from ?? []).map((cursor) => ({ queryKey: [TRAIL, { cursor }], enabled: reads, meta: META, staleTime: Infinity, placeholderData: undefined })),
  });

  const newest = reads && newest$.state === "ready" ? rowsRead<FailsafeAuditEvent>(newest$.data, "events") : undefined;
  const first = reads ? held?.first ?? newest : undefined;
  if (first === undefined) {
    return (
      <Panel>
        <div className={EMPTY}>
          {!showActivity
            ? "Failsafe activity is shown once the password is changed. Every stop works from here now."
            : !canOperate
              ? "Failsafe activity is not readable until the control plane is ready."
              : newest$.state === "error" ? `Could not load failsafe activity: ${newest$.message}` : "Loading failsafe activity…"}
        </div>
      </Panel>
    );
  }

  const later = laterQ.flatMap((query) => (query.data === undefined ? [] : [rowsRead<FailsafeAuditEvent>(query.data, "events")]));
  const waiting = laterQ.find((query) => query.data === undefined);
  const pages = [first, ...later];
  const unread = pages.reduce((sum, page) => sum + unreadableIn(page, "events"), 0);
  const rows = pages.flatMap((page) => page.rows);
  const drawn = held === null ? rows.slice(0, NEWEST) : rows;
  const given = rows.length + unread;
  // How many there are, as first counted; whether any are left, as the last page read says.
  const last: TrailPage = { ...(pages[pages.length - 1].page ?? UNSAID), total: first.page?.total ?? null };
  const none = given === 0 && (last.total === null ? last.more !== true : last.total === 0);
  const above = held === null || newest === undefined ? 0 : newest.rows.findIndex((one) => one.uuid === held.first.rows[0]?.uuid);

  return (
    <Panel>
      {/* "None" only about a read that came back empty, and only where nothing is counted either. */}
      {none ? <div className={EMPTY}>No failsafe activity recorded yet.</div>
        : <p className={NOTE} data-testid="trail-count">{trailSaid(rows.length > drawn.length ? drawn.length : given, given, last)}</p>}
      {held !== null && (
        <p className={NOTE} data-testid="trail-newer">
          {newest$.state === "error" ? `Whether anything newer was recorded could not be read: ${newest$.message}` : newerSaid(above)}{" "}
          <Button variant="ghost" size="sm" className="h-auto px-1 py-0 text-foreground underline" onClick={() => setHeld(null)} data-testid="button-trail-newest">Back to the newest</Button>
        </p>
      )}
      {pages.map((page, index) => (unreadableIn(page, "events") > 0
        ? <div key={index} className="px-5 py-3"><UnreadableRows from={page} list="events" label="failsafe activity" /></div>
        : null))}
      {drawn.map((event, index) => <Row key={event.uuid === "" ? index : event.uuid} event={event} />)}
      {waiting?.isError ? (
        <p className={NOTE} data-testid="trail-page-failed">
          Could not read the earlier events: {errorMessage(waiting.error)}{" "}
          <Button variant="ghost" size="sm" className="h-auto px-1 py-0 text-foreground underline" onClick={() => void waiting.refetch()} data-testid="button-trail-again">Read them again</Button>
        </p>
      ) : waiting !== undefined ? <p className={NOTE}>Reading the earlier events…</p>
        : (rows.length > drawn.length || (held !== null && last.next !== null)) && (
          <div className="px-5 py-3">
            <Button
              variant="outline" size="sm" data-testid="button-trail-more"
              onClick={() => setHeld(held === null ? { first, from: [] } : { ...held, from: [...held.from, last.next!] })}
            >
              {held === null ? `Show the ${events(rows.length)} read` : last.total !== null && last.total > given ? `Show earlier events: ${last.total - given} left` : "Show earlier events"}
            </Button>
          </div>
        )}
    </Panel>
  );
}
