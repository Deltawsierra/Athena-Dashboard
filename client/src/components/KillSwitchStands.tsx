/**
 * How the kill switch stands now, on the pages it is pressed from: engaged, since when and by whom, and how it is
 * turned off; or not engaged, as read at a time; or not known. It is the answer the line under the bar of every
 * other page is made of (GET /api/stopped, lib/stopped.ts), so no two pages say something else of it.
 *
 * SAFETY: it stands beside the button and never in place of it, and no press waits for it. A press lets go of a
 * read that is open. An answer from before a press on this page is never said as "not engaged" after it. A session
 * that holds its stops alone may not read this (server/auth.ts), so for it nothing is asked and it is not known.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";

import { timeOf } from "@/components/OwedPauses";
import { queryClient } from "@/lib/queryClient";
import { heldNow, readStopped } from "@/lib/stopped";
import { useLate } from "@/lib/useLate";
import { cn } from "@/lib/utils";

const STOPPED = "/api/stopped";
/** Tests shorten this. */
export const KILL_SWITCH_READ = { everyMs: 5_000 };

/** Called once a press was sent: what was being read is from before it. */
export const letGoOfTheRead = (): void => { void queryClient.cancelQueries({ queryKey: [STOPPED] }); };
export const readItAgain = (): void => { void queryClient.invalidateQueries({ queryKey: [STOPPED] }); };

/** `pressedAt`: the last press on this page, by this page's clock. */
export default function KillSwitchStands({ pressedAt }: { pressedAt: number | null }) {
  const read = useQuery<unknown>({ queryKey: [STOPPED], staleTime: 0, refetchInterval: KILL_SWITCH_READ.everyMs }, queryClient);
  const late = useLate(read.dataUpdatedAt);
  const stopped = readStopped(read.data), kill = stopped?.killSwitch;
  const engaged = kill?.state === "engaged" ? heldNow({ stopped: { ...stopped!, achilles: [] }, deployments: null, pausedSince: () => null })[0] : undefined;
  const at = timeOf(new Date(read.dataUpdatedAt).toISOString());
  const before = pressedAt !== null && read.dataUpdatedAt <= pressedAt;
  const why = read.isError ? (read.error instanceof Error ? read.error.message : String(read.error))
    : kill?.state === "not_read" ? kill.why
      : late ? "this console's server does not answer"
        : read.data !== undefined && stopped === null ? "this server's answer could not be read" : null;

  const state = why === null && engaged !== undefined ? "engaged" : why === null && kill?.state === "not_engaged" && !before ? "not_engaged" : "not_known";
  const said = state === "engaged" ? `${engaged!.what} ${engaged!.more}`
    : state === "not_engaged" ? `The kill switch is not engaged, as read at ${at}.`
      : [
        `Not known: whether the kill switch is engaged. ${why !== null ? `It could not be read: ${why.replace(/\.$/, "")}.` : before && kill !== undefined ? "It was not read since your press." : "It is being read."}`,
        ...(engaged !== undefined ? [`When it was last read, at ${at}, it was engaged ${engaged.more}`] : []),
        "The stops go all the same.",
      ].join(" ");
  return (
    <div role="status" className={cn("space-y-1 text-sm", state === "engaged" || why !== null ? "text-destructive" : "text-foreground")} data-state={state} data-testid="kill-switch-stands">
      <p className={state === "engaged" ? "font-semibold" : undefined}>{said}</p>
      {engaged !== undefined && (
        <p className="text-foreground" data-testid="how-to-turn-it-off">
          To turn it off, an administrator presses “Reactivate All Systems” on <Link href="/ai-control" className="font-medium text-primary underline underline-offset-2">the AI Control page</Link>.
        </p>
      )}
    </div>
  );
}

/** The same place in a session that holds its stops alone. */
export function KillSwitchNotRead() {
  return (
    <p role="status" className="text-sm text-foreground" data-state="not_known" data-testid="kill-switch-stands">
      Not known here: whether the kill switch is engaged already. This session sends stops and may not read that. The button works either way.
    </p>
  );
}
