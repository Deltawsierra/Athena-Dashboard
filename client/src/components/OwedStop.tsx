/**
 * What stands of the Stop of one scan, on the page of that scan, for as long as this server owes it: the line that
 * /stops has for it, from the same answer (GET /api/stop-list, server/product-stops.ts) and in the same words
 * (shared/product-stops.ts saidOfRun). So it is there after a reload too, and for whoever else opens the scan.
 *
 * SAFETY: it only says. The scan's Stop stands beside it whatever is read here, and can be pressed again. What
 * could not be read is said to be not known.
 */
import { useQuery } from "@tanstack/react-query";
import { saidOfRun, productStopsIn } from "@shared/product-stops";

import { timeOf } from "@/components/OwedPauses";
import { queryClient } from "@/lib/queryClient";
import { useLate } from "@/lib/useLate";
import { cn } from "@/lib/utils";

const STOP_LIST = "/api/stop-list";
/** Tests shorten this. */
export const OWED_STOP_READ = { everyMs: 5_000 };
/** Called once a Stop was answered: whether it is owed is read again at once. */
export const readOwedStops = (): void => { void queryClient.invalidateQueries({ queryKey: [STOP_LIST] }); };

export default function OwedStop({ testId, runId, className }: { testId: string; /** The engine's id of its run, where it is known. */ runId: string | null; className?: string }) {
  const read = useQuery<unknown>({ queryKey: [STOP_LIST], staleTime: 0, refetchInterval: OWED_STOP_READ.everyMs });
  const late = useLate(read.dataUpdatedAt), scans = productStopsIn(read.data)?.scans;
  const its = (scans?.runs ?? []).filter((one) => !one.retest && (one.testId === testId || (runId !== null && one.runId === runId)));
  const unread = read.isError || late || (read.data !== undefined && scans === undefined);
  if (its.length === 0 && !unread) return null;
  return (
    <div role="status" className={cn("space-y-1 text-[12px]", className)} data-testid={`owed-stop-${testId}`}>
      {unread && (
        <p className="text-sev-medium" data-testid={`owed-stop-unread-${testId}`}>
          Not known: whether a Stop of this scan is still owed. It could not be read.{its.length > 0 && ` This is as read at ${timeOf(new Date(read.dataUpdatedAt).toISOString())}:`}
        </p>
      )}
      {its.map((one) => (
        <p key={`${one.runId}${one.atBackend ? "-backend" : ""}`} className={one.last.state === "taken" ? "text-muted-foreground" : "font-medium text-destructive"} data-state={one.last.state}>
          {one.atBackend ? "" : "The Stop of this scan: "}{saidOfRun(one, timeOf)}
        </p>
      ))}
    </div>
  );
}
