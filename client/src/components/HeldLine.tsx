/**
 * The line under the bar, on every page: what stands stopped, since when, by whom, and where it is read
 * (lib/stopped.ts has the words). It asks this server (`/api/stopped`, from its memory and its own store), and after
 * that, at most every five minutes, which deployments are paused, with the read every page of the record makes.
 * On the start page the pauses stand in the page itself, with what could not be read (components/StartAnswers.tsx).
 *
 * IT PUSHES NOTHING UNDER A FINGER. The line takes its place as a page arrives, or in the first moment after it while
 * nobody has moved or pressed anything. It is one line high whatever it says, and keeps its place until the page is
 * left: only its words change. What is learned later stands beside the health of the backend, in room that is there on every page.
 *
 * SAFETY: it stands under the bar and never in it, so the stop does not move and is not covered. On the page of the
 * stops it reads nothing, so no read of its own is open while a stop is pressed there; and leaving a page lets go of
 * what was being read for it.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";

import { Sign } from "@/components/look/marks";
import { queryClient } from "@/lib/queryClient";
import { heldNow, notRead, readStopped, type Held } from "@/lib/stopped";

const STOPPED = "/api/stopped", DEPLOYMENTS = "/api/assurance/deployments";
/** Tests shorten these. */
export const HELD_TIMING = { stoppedEveryMs: 30_000, deploymentsFreshMs: 5 * 60_000, arrivingMs: 1_500 };

type Said = { held: Held[]; unread: string | null };
type Deployment = { uuid?: string; name?: string; decision?: string | null };
const listOf = (data: unknown): Deployment[] | null => (Array.isArray(data) ? data as Deployment[] : null);

/** The last change on record of a deployment's decision, where the start page or the release decision has read it. */
function pausedSince(uuid: string): string | null {
  for (const [, data] of queryClient.getQueriesData<{ transitions?: Array<{ toDecision?: unknown; createdAt?: unknown }> }>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(uuid)}/decision-history`] })) {
    const last = Array.isArray(data?.transitions) ? data.transitions[0] : undefined;
    if (last?.toDecision === "paused" && typeof last.createdAt === "string") return last.createdAt;
  }
  return null;
}

/** What earlier pages read, for a page as it arrives: before anything is asked. */
const inHand = (start: boolean): Said => ({
  held: heldNow({
    stopped: readStopped(queryClient.getQueryData([STOPPED])),
    deployments: start ? null : listOf(queryClient.getQueryData([DEPLOYMENTS])),
    pausedSince,
  }),
  unread: null,
});

/** The reads, one after the other, for the page they were asked on. */
function Reader({ start, onRead }: { start: boolean; onRead: (said: Said) => void }) {
  const stopped = useQuery<unknown>({ queryKey: [STOPPED], staleTime: 0, refetchInterval: HELD_TIMING.stoppedEveryMs }, queryClient);
  const settled = !stopped.isPending, configured = readStopped(stopped.data)?.deployments === true;
  const deployments = useQuery<unknown>({ queryKey: [DEPLOYMENTS], enabled: !start && settled && configured, staleTime: HELD_TIMING.deploymentsFreshMs }, queryClient);
  // Since when, where exactly one is paused and no page has read it yet: one more read, of its own changes.
  const paused = (deployments.isError ? null : listOf(deployments.data) ?? [])?.filter((one) => one?.decision === "paused") ?? [];
  const only = !start && paused.length === 1 && typeof paused[0].uuid === "string" ? paused[0].uuid : null;
  const history = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(only ?? "")}/decision-history`], enabled: only !== null, staleTime: HELD_TIMING.deploymentsFreshMs,
  }, queryClient);
  useEffect(() => {
    if (!settled) return;
    const read = stopped.isError ? null : readStopped(stopped.data), list = deployments.isError ? null : listOf(deployments.data);
    onRead({
      held: heldNow({ stopped: read, deployments: start ? null : list, pausedSince }),
      unread: start ? null : notRead({ stopped: read, deploymentsFailed: deployments.isError || (deployments.isSuccess && list === null) }),
    });
  }, [start, settled, stopped.data, stopped.isError, deployments.data, deployments.isError, deployments.isSuccess, history.data, onRead]);
  return null;
}

/** Whether anybody has moved or pressed anything since the page arrived. */
function useTouched(page: string) {
  const touched = useRef(false);
  useEffect(() => {
    touched.current = false;
    const now = () => { touched.current = true; };
    const kinds = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const kind of kinds) window.addEventListener(kind, now, { capture: true, passive: true });
    return () => { for (const kind of kinds) window.removeEventListener(kind, now, true); };
  }, [page]);
  return touched;
}

function Line({ said }: { said: Said }) {
  const [first, ...more] = said.held;
  const rest = first === undefined ? said.unread ?? "What stood stopped as this page opened is not on the last answer any more."
    : [first.more, ...(more.length === 0 ? [] : [`Also: ${more.map((one) => one.what).join("; ")}.`]), ...(said.unread === null ? [] : [said.unread])].join(" ");
  return (
    <div className="strip held-line" role="status" title={first === undefined ? rest : [...said.held.map((one) => `${one.what} ${one.more}`), ...(said.unread === null ? [] : [said.unread])].join(" ")} data-testid="held-line">
      <Sign kind={first === undefined ? "unk" : "held"} />
      <p>{first !== undefined && <><b>{first.what}</b> </>}{rest}</p>
      {first !== undefined && <Link href={more.length > 0 ? "/stops" : first.href} data-testid="link-held">{more.length > 0 ? "Read them all" : first.go}</Link>}
    </div>
  );
}

/** `between` and `health`: what stands under the line on every page, the row of the backend's health last. */
export default function HeldLine({ between, health }: { between: ReactNode; health: ReactNode }) {
  const [location] = useLocation();
  const start = location === "/dashboard" || location === "/";
  const arrive = (): { page: string; said: Said; place: boolean; at: number } => {
    const said = inHand(start);
    return { page: location, said, place: said.held.length > 0, at: performance.now() };
  };
  const [state, setState] = useState(arrive);
  const touched = useTouched(location);
  // A new page: what is in hand decides at once whether the line has a place on it, before the page is drawn.
  const now = state.page === location ? state : arrive();
  if (now !== state) setState(now);
  const onRead = useCallback((said: Said) => setState((was) => (was.page !== location ? was : {
    ...was, said,
    place: was.place || ((said.held.length > 0 || said.unread !== null) && !touched.current && performance.now() - was.at < HELD_TIMING.arrivingMs),
  })), [location, touched]);

  const { said, place } = now;
  return (
    <>
      {location !== "/stops" && <Reader key={location} start={start} onRead={onRead} />}
      {place && <Line said={said} />}
      {between}
      <div className="health-row">
        {health}
        {!place && (said.held.length > 0 || said.unread !== null) && (
          <Link href={said.held.length === 1 ? said.held[0].href : "/stops"} title={said.held.map((one) => `${one.what} ${one.more}`).join(" ") || said.unread || undefined} data-testid="held-meanwhile">
            <Sign kind={said.held.length > 0 ? "held" : "unk"} /><span>{said.held.length > 0 ? "Something is stopped" : "Stops not read"}</span>
          </Link>
        )}
      </div>
    </>
  );
}
