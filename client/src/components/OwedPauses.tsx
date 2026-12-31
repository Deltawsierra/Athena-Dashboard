/**
 * The banner under the top bar, on every page: each deployment pause the backend
 * has not saved yet, which this server sends again until it is in force
 * (lib/owedPauses.ts), with how often it was sent and since when.
 *
 * It says "paused" only of one an answer of the backend's said is paused, and a
 * short while: from then on the deployment's own state says it. One the backend
 * refused, or took and did not put in force, is said for as long as the server
 * lists it.
 */
import { AlertTriangle } from "lucide-react";
import { Link } from "wouter";

import { useNow } from "@/components/ReadingAge";
import { useOwedPauses, type OwedPause } from "@/lib/owedPauses";
import { queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

/** How long an end that needs nobody is still said. */
const SAID_MS = 60_000;

/** A time as this browser writes it, with its day when that is not today; the words when there is none to write. */
export function timeOf(iso: string | null): string {
  const at = new Date(iso ?? Number.NaN);
  if (Number.isNaN(at.getTime())) return "a time not given";
  return at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString(undefined, { timeZoneName: "short" }) : at.toLocaleString(undefined, { timeZoneName: "short" });
}

/** Its name, when a page has read the deployments; else what it is known by. */
function nameOf(uuid: string): string {
  const list = queryClient.getQueryData<Array<{ uuid?: string; name?: string }>>(["/api/assurance/deployments"]);
  const name = Array.isArray(list) ? list.find((one) => one?.uuid === uuid)?.name : undefined;
  return name ? name : `deployment ${uuid}`;
}

/** How often and since when, in words. */
export function sentLine(one: OwedPause): string {
  const times = one.timesSent === null ? "Sent a number of times not given" : one.timesSent === 1 ? "Sent once" : `Sent ${one.timesSent} times`;
  return `${times} since ${timeOf(one.firstPressedAt)}.`;
}

/** What it says of one: the words, and whether somebody still has to know it. */
export function standingOf(one: OwedPause): { title: string; open: boolean } {
  switch (one.state) {
    case "owed": return { title: "Not paused yet, sending again", open: true };
    case "paused": return { title: "Paused: the backend says it is in force", open: false };
    case "lifted": return { title: "Not paused: the pause was lifted before it was in force, and is sent no more", open: false };
    case "refused": return { title: "Not paused: the backend refused the pause, and it is sent no more", open: true };
    case "not_in_force": return { title: "Not paused: the backend answered the pause and another decision is in force", open: true };
    default: return { title: "Not known to be paused", open: true };
  }
}

export default function OwedPauses() {
  const { pauses, unread } = useOwedPauses();
  const now = useNow();
  const shown = pauses.filter((one) => standingOf(one).open || one.endedAt === null || now - Date.parse(one.endedAt) < SAID_MS);
  if (shown.length === 0) return null;
  return (
    <section role="status" aria-label="Pauses not in force yet" className="strip" data-testid="owed-pauses">
      <ul className="space-y-1">
        {shown.map((one) => {
          const { title, open } = standingOf(one);
          return (
            <li key={one.deploymentUuid} data-testid={`owed-pause-${one.deploymentUuid}`} data-state={one.state}>
              <span className={cn("font-semibold", open ? "text-sev-high" : "text-muted-foreground")}>
                {open && <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />}
                {title}:
              </span>{" "}
              <Link href={`/assurance?deployment=${encodeURIComponent(one.deploymentUuid)}`} className="text-primary underline-offset-2 hover:underline">
                {nameOf(one.deploymentUuid)}
              </Link>
              . <span data-testid="text-owed-pause-sent">{sentLine(one)}</span>
              {one.state === "owed" && (one.notStored !== null || one.storedAt !== null) && (
                <span className={one.notStored !== null ? "text-sev-high" : "text-muted-foreground"} data-testid="text-owed-pause-stored">
                  {" "}{one.notStored !== null
                    ? `Held in this server's memory only (${one.notStored}): a restart forgets it, until it is stored by itself as soon as the database takes writes.`
                    : `Stored at ${timeOf(one.storedAt)}: a restart goes on sending it.`}
                </span>
              )}
              {one.lastAnswer !== null && one.state !== "paused" && (
                <span className="text-muted-foreground"> The last answer: {one.lastAnswer}</span>
              )}
            </li>
          );
        })}
      </ul>
      {unread !== null && (
        <p className="text-sev-medium" data-testid="text-owed-pauses-unread">
          This is as last read: {unread}. Whether each is still being sent is not known.
        </p>
      )}
    </section>
  );
}
