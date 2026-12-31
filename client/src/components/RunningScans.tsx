/**
 * Every engine scan recorded as running that this page did not start, each
 * with its Stop.
 *
 * The scan screens kept their scan in component state, set by the start and
 * by nothing else, and read no list of running scans. So a scan's Stop
 * existed only on the page instance that started it: after a reload, a
 * navigation away and back, or for a scan a colleague started, no per-scan
 * Stop was anywhere in the product while the engine went on scanning. This
 * reads the recorded tests and offers the Stop for every one whose engine run
 * may still be running (read as the server reads it, lib/engineRuns.ts). The
 * Stop asks the abort route, which asks the engine and says if it did not
 * stop; nothing here decides that a scan has stopped.
 *
 * A scan the engine started with no run id a stop can name was left out of
 * this list altogether, while Max Concurrent Tests counted it. It is listed,
 * with NoStopPanel in place of a Stop: what stops it is the Failsafe console.
 *
 * A retest is a scan of the customer's target too, and no test row records
 * it: it is a registered run on the engine's own list of live runs, so it is
 * read from there (GET /api/engine/runs, kind "retest") and listed with a Stop
 * by its engine run id (POST /api/retests/:runId/abort). That includes a
 * retest the engine is still holding its answer for, which no page has a run
 * id for yet.
 */
import { useQuery, useMutation } from "@tanstack/react-query";
import { Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import GlassCard from "@/components/GlassCard";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { invalidateTestsAndFindings } from "@/lib/invalidate";
import BackendStops from "@/components/BackendStops";
import NoStopPanel from "@/components/NoStopPanel";
import OwedStop, { readOwedStops } from "@/components/OwedStop";
import StopReport, { useStopReports } from "@/components/StopReport";
import { readStopAnswer, runNamedIn, stopToast } from "@/lib/stopAnswer";
import ReadingAge, { RunningSince, STALE_AFTER_MS, servedReadTime } from "@/components/ReadingAge";
import { backendToo, failsafeOnly, unfinishedRunOf } from "@/lib/engineRuns";
import { loaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { NOT_LINKED_TO_CLIENT } from "@/lib/backendRecordCopy";
import type { Client, Test } from "@shared/schema";

/** One run on the engine's live list (server/engine.ts ActiveRun). */
interface EngineRun {
  runId: string | null;
  stopId: string | null;
  target: string | null;
  state: string;
  kind: string | null;
}

export default function RunningScans({ exclude, className }: { exclude: string | null; className?: string }) {
  const { toast } = useToast();
  // Re-read now and then, so a scan started elsewhere shows up here.
  const testsQ = useQuery<Test[]>({ queryKey: ["/api/tests"], refetchInterval: 15_000 });
  const tests$ = loaded(testsQ);
  const clients$ = loaded(useQuery<Client[]>({ queryKey: ["/api/clients"] }));
  // More often: a retest can be running for as little as the engine's 30 s wait.
  const engineRunsQ = useQuery<{ runs: EngineRun[]; configured: boolean; readAt?: string }>({
    queryKey: ["/api/engine/runs"], refetchInterval: 5_000,
  });
  // When the server read the engine's list, where it says; else when this page's read of it came back.
  const engineRunsReadAt = servedReadTime(engineRunsQ.data, engineRunsQ.dataUpdatedAt);
  const engineRuns$ = loaded(engineRunsQ);
  // Each Stop's press, the engine's answer, and what the run last reported, kept apart (StopReport).
  const scanStops = useStopReports();
  const retestStops = useStopReports();
  const readAtOf = (updatedAt: number) => (updatedAt > 0 ? updatedAt : null);

  const stopRetest = useMutation({
    mutationFn: async (runId: string) => {
      const response = await apiRequest("POST", `/api/retests/${encodeURIComponent(runId)}/abort`, undefined);
      return (await response.json()) as unknown;
    },
    onSuccess: (result, runId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/engine/runs"] });
      const read = readStopAnswer(result, `retest run ${runId}`);
      retestStops.answered(runId, result, `retest run ${runId}`);
      toast(stopToast(read));
    },
    onError: (error: Error, runId) => {
      retestStops.refused(runId, error.message);
      toast({ title: "Not stopped", description: error.message, variant: "destructive" });
    },
  });

  const stop = useMutation({
    mutationFn: async (testId: string) => {
      const response = await apiRequest("POST", `/api/scans/${testId}/abort`, undefined);
      return (await response.json()) as unknown;
    },
    onSettled: readOwedStops,
    onSuccess: (result, testId) => {
      queryClient.invalidateQueries({ queryKey: [`/api/scans/${testId}`] });
      void invalidateTestsAndFindings();
      const what = runNamedIn(result);
      const read = readStopAnswer(result, what);
      scanStops.answered(testId, result, what);
      toast(stopToast(read));
    },
    onError: (error: Error, testId) => {
      scanStops.refused(testId, error.message);
      toast({ title: "Not stopped", description: error.message, variant: "destructive" });
    },
  });

  // The runs last read, whatever became of the read after it: a Stop goes by the run's id, and
  // a failed poll says nothing of the run. That they are as last read is said beside them.
  const retests = (engineRunsQ.data?.runs ?? []).filter((run) => run.kind === "retest");
  const retestList = retests.length > 0 && (
    <>
    <p className="mt-3 text-[11px]">
      The engine&apos;s list of live runs:{" "}
      <ReadingAge readAt={engineRunsReadAt} staleAfterMs={STALE_AFTER_MS.engineRuns} testId="running-retests-read-age" />
    </p>
    <ul className="mt-1 space-y-2" data-testid="list-running-retests">
      {retests.map((run, index) => (
        <li key={run.stopId ?? `unnamed-${index}`} className="flex items-center justify-between gap-3 rounded-lg border p-3" data-testid={`running-retest-${run.stopId ?? index}`}>
          <div className="min-w-0 text-[13px]">
            <p className="break-all font-medium text-foreground">{run.target ?? "a retest with no target listed"}</p>
            <p className="text-muted-foreground">
              retest · {run.stopId !== null ? `engine run ${run.stopId}` : "no run id from the engine"} · {run.state}
            </p>
            {run.stopId !== null && (
              <StopReport
                report={retestStops.reports[run.stopId]}
                status={`the engine lists it as ${run.state}`}
                readAt={readAtOf(engineRunsReadAt)}
                testId={`stop-report-retest-${run.stopId}`}
              />
            )}
          </div>
          {run.stopId !== null ? (
            // Never disabled: a Stop request that hangs must not take away the
            // only Stop. Pressed again, it sends the stop again.
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                // The stop first; the press is recorded after it has been started, never before.
                stopRetest.mutate(run.stopId as string);
                retestStops.pressed(run.stopId as string);
              }}
              data-testid={`button-stop-retest-run-${run.stopId}`}
            >
              <Square className="mr-2 h-4 w-4" />
              {stopRetest.isPending && stopRetest.variables === run.stopId ? "Stopping… (press to resend)" : "Stop"}
            </Button>
          ) : (
            <p className="text-[12px] text-muted-foreground">
              No run id, so no Stop can name it: pause the engine from the Failsafe console.
            </p>
          )}
        </li>
      ))}
    </ul>
    </>
  );
  const engineUnread = engineRuns$.state === "error" && (
    <p className="mt-2 text-[12px] text-muted-foreground" data-testid="text-running-retests-unread">
      Could not read the engine&apos;s list of live runs ({engineRuns$.message}), so a retest running now may not be
      listed here: the kill switch on the AI Control page stops it.
      {retests.length > 0 && " Those above are as last read, and each Stop is sent all the same."}
    </p>
  );

  // A retest's Stop is drawn as soon as the engine's list is in: it does not
  // wait for this app's own list of tests.
  // Which scans are running was never read. Once it has been, a read of it that fails takes no Stop away.
  if (testsQ.data === undefined) {
    if (tests$.state === "error") {
      return (
        <GlassCard ruling className={className}>
          <p className="text-[13px] text-muted-foreground" data-testid="text-running-scans-unread">
            Could not read which scans are running: {tests$.message}. A scan started elsewhere can still be stopped with
            the kill switch on the AI Control page, or by pausing the engine from the Failsafe console.
          </p>
          {retestList}
          {engineUnread}
        </GlassCard>
      );
    }
    if (!retestList && !engineUnread) return null;
    return (
      <GlassCard className={className} data-testid="list-running-scans">
        <p className="athena-label">Scans running now</p>
        <p className="mt-1 text-[12px] text-muted-foreground">
          Retests the engine lists as live. The scans recorded here are still being read.
        </p>
        {retestList}
        {engineUnread}
      </GlassCard>
    );
  }

  const running = testsQ.data.filter(
    (test) => test.id !== exclude && (unfinishedRunOf(test) !== null || failsafeOnly(test)),
  );
  // The list could not be read again: the scans last read keep their Stops, and are said to be as last read.
  const scansUnread = tests$.state === "error" && (
    <p className="mt-2 text-[12px] text-muted-foreground" data-testid="text-running-scans-unread">
      Could not read which scans are running: {tests$.message}. Those below are as last read, and each Stop is sent all the same. A scan
      started since can be stopped with the kill switch on the AI Control page, or by pausing the engine from the Failsafe console.
    </p>
  );
  if (running.length === 0 && retests.length === 0 && !scansUnread && !engineUnread) return null;
  // A scan adopted from the backend record under an engagement no client here names has none (shared/schema.ts tests.clientId).
  const clientName = (id: string | null) =>
    id === null ? NOT_LINKED_TO_CLIENT
      : (clients$.state === "ready" ? clients$.data.find((one) => one.id === id)?.name : undefined) ?? "an engagement";

  return (
    <GlassCard className={className} data-testid="list-running-scans">
      <p className="athena-label">Scans running now</p>
      <p className="mt-1 text-[12px] text-muted-foreground">
        Scans recorded as running and not started from this page, and every retest the engine lists as live. Each is
        stopped here, or says what stops it.
      </p>
      {scansUnread}
      <ul className="mt-3 space-y-2">
        {running.map((test) => {
          const recorded = test.findings as { target?: unknown };
          const runId = unfinishedRunOf(test);
          const target = typeof recorded.target === "string" ? recorded.target : runId !== null ? `run ${runId}` : "a scan";
          const both = backendToo(test);
          if (runId === null && !both) {
            return (
              <li key={test.id} className="space-y-2 rounded-lg border p-3" data-testid={`running-scan-${test.id}`}>
                <div className="min-w-0 text-[13px]">
                  <p className="break-all font-medium text-foreground">{target}</p>
                  <p className="text-muted-foreground">
                    {clientName(test.clientId)} · no run id from the engine · {test.status} · started{" "}
                    {new Date(test.startedAt).toLocaleString(undefined, { timeZoneName: "short" })}
                  </p>
                </div>
                <NoStopPanel testId={test.id} />
              </li>
            );
          }
          const stopDirectly = () => {
            // The stop first; the press is recorded after it has been started, never before.
            stop.mutate(test.id);
            scanStops.pressed(test.id);
          };
          const stopReport = (
            <StopReport
              report={scanStops.reports[test.id]}
              status={`its record says ${test.status}`}
              readAt={readAtOf(testsQ.dataUpdatedAt)}
              testId={`stop-report-scan-${test.id}`}
            />
          );
          return (
            <li key={test.id} className={cn("gap-3 rounded-lg border p-3", both ? "space-y-2" : "flex items-center justify-between")} data-testid={`running-scan-${test.id}`}>
              <div className="min-w-0 text-[13px]">
                <p className="break-all font-medium text-foreground">{target}</p>
                <p className="text-muted-foreground">
                  {clientName(test.clientId)} · {runId === null ? "no run id from the engine" : `engine run ${runId}`} · {test.status} · started{" "}
                  {new Date(test.startedAt).toLocaleString(undefined, { timeZoneName: "short" })}
                </p>
                <RunningSince test={test} testId={`text-running-since-${test.id}`} />
                {!both && stopReport}
                <OwedStop testId={test.id} runId={runId} className="mt-1" />
              </div>
              {both ? (
                // The backend has a stop of its own for it: both are here, and neither waits for the other.
                <BackendStops
                  testId={test.id}
                  findings={test.findings}
                  onDirect={stopDirectly}
                  directPending={stop.isPending && stop.variables === test.id}
                  directReport={stopReport}
                />
              ) : (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={stopDirectly}
                  data-testid={`button-stop-scan-${test.id}`}
                >
                  <Square className="mr-2 h-4 w-4" />
                  {stop.isPending && stop.variables === test.id ? "Stopping… (press to resend)" : "Stop"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {retestList}
      {engineUnread}
    </GlassCard>
  );
}
