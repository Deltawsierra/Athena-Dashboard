/**
 * The two ways to stop a scan Athena-Backend has a stop of its own for, side by side
 * (lib/engineRuns.ts backendToo): one this dashboard's engine key could never read
 * (the row says `stop: "backend"`, components/NoStopPanel.tsx), one adopted from the
 * backend's record, and one with no run id here, which has the backend's Stop alone.
 *
 *   - the direct Stop, sent to the engine as any scan's is. This server asks
 *     Athena-Backend for its own in the same moment;
 *   - Athena-Backend's Stop, asked for by itself: the one known to reach the run.
 *
 * SAFETY: neither waits for the other, and neither button is ever disabled: one that
 * hangs must not take the other away, nor itself. What each answered is said apart.
 * Athena-Backend may take a stop and still owe it; that is said as owed until it says
 * otherwise itself, whatever the engine answered to the direct one. A stop that did not
 * arrive is sent again by this server until it is answered, and that is said too.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Square } from "lucide-react";

import NoStopPanel from "@/components/NoStopPanel";
import StopReport, { useStopReports } from "@/components/StopReport";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { invalidateTestsAndFindings } from "@/lib/invalidate";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { readStopAnswer, stopToast } from "@/lib/stopAnswer";
import { cn } from "@/lib/utils";
import { engineRunIdOf, stoppedOnlyAtBackend } from "@shared/engine-record";

/** Tests shorten these: how often the row is read again for the backend's answer to a direct Stop, and for how long. */
export const BACKEND_STOP_TIMING = { everyMs: 2_000, forMs: 60_000 };

/** What Athena-Backend said of its own stop, wherever it was read. */
interface Said { at: string | null; words: string; state: "delivered" | "owed" | "unknown" | "refused" }

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const record = (value: unknown): Record<string, unknown> | null =>
  (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const clock = (iso: string | null) => {
  const at = new Date(iso ?? Number.NaN);
  return Number.isNaN(at.getTime()) ? "a time not given" : at.toLocaleTimeString(undefined, { timeZoneName: "short" });
};

/** `state` and `detail` as the backend gave them: only "delivered" is a stop carried out. */
function saidOf(state: unknown, detail: unknown, at: unknown): Said {
  const why = text(detail) === null ? "" : `: ${text(detail)}`;
  if (state === "delivered") return { at: text(at), state, words: `it carried out its stop${why}` };
  if (state === "owed") return { at: text(at), state, words: `it took the stop and still owes it, so the run may still be going${why}` };
  return { at: text(at), state: "unknown", words: "it took the request, and did not say what came of its stop" };
}

/** The answer of its own route (POST /api/scans/:testId/backend-stop), in one sentence. */
export function readBackendStop(answer: unknown): string {
  const { state, detail, readAt } = record(answer) ?? {};
  return `Athena-Backend: ${saidOf(state, detail, readAt).words}.`;
}

/** What the row last kept of it (`findings.backendMirror`); null when it was never asked. */
export function backendSaidOnRow(findings: unknown): Said | null {
  const kept = record(record(findings)?.backendMirror);
  if (kept === null) return null;
  if (kept.mirrored !== true) return { at: text(kept.at), state: "refused", words: `it did not take the stop${text(kept.detail) === null ? "" : `: ${text(kept.detail)}`}${kept.sentAgain === true ? ". It is owed: this server sends it again until Athena-Backend answers" : ""}` };
  const stop = record(kept.stop);
  return saidOf(stop?.state, stop?.detail, kept.at);
}

/** The last press on this page that asked the backend; `before`: when the row's answer was from then. */
type Press = { by: "direct" | "backend"; at: number; before: string | null; answer: Said | null };

export default function BackendStops({ testId, findings, onDirect, directPending, directReport, directTestId, onePage = false }: {
  testId: string;
  /** The direct Stop's name for tests, where the page has one of its own. */
  directTestId?: string;
  /** On the page of this one scan: the panel needs no scan's name. */
  onePage?: boolean;
  findings: unknown;
  /** Send the direct Stop, as the row's own Stop does. */
  onDirect: () => void;
  directPending: boolean;
  /** The direct one's press and answers (components/StopReport.tsx). */
  directReport: ReactNode;
}) {
  const { toast } = useToast();
  const [press, setPress] = useState<Press | null>(null);
  const onRow = backendSaidOnRow(findings);
  // With no run id a stop can name, no direct one can be sent.
  const named = engineRunIdOf(findings) !== null;
  const panel = onePage ? undefined : testId;

  const ask = useMutation({
    mutationFn: async () => (await (await apiRequest("POST", `/api/scans/${testId}/backend-stop`, undefined)).json()) as unknown,
    onSuccess: (answer) => {
      const { state, detail, readAt } = record(answer) ?? {};
      const said = saidOf(state, detail, readAt);
      setPress((last) => (last === null ? last : { ...last, answer: said }));
      void invalidateTestsAndFindings();
      toast({ title: said.state === "delivered" ? "Stopped at Athena-Backend" : "Asked at Athena-Backend", description: `Athena-Backend: ${said.words}.`, ...(said.state === "delivered" ? {} : { variant: "destructive" as const }) });
    },
    onError: (error: Error) => {
      setPress((last) => (last === null ? last : { ...last, answer: { at: null, state: "refused", words: error.message } }));
      toast({ title: "Not stopped at Athena-Backend", description: error.message, variant: "destructive" });
    },
  });

  // The server's clock told apart from itself: the row's answer is to this press once it is not the one from before. It is
  // read before this page's own, as a stop that was sent again is answered there alone.
  const answered = press === null ? null : onRow !== null && onRow.at !== press.before ? onRow : press.answer;
  const waiting = press !== null && press.by === "direct" && answered === null;
  const pressedAt = press?.at ?? 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (Date.now() - pressedAt > BACKEND_STOP_TIMING.forMs) clearInterval(timer);
      else void queryClient.invalidateQueries({ queryKey: ["/api/tests"], exact: true });
    }, BACKEND_STOP_TIMING.everyMs);
    return () => clearInterval(timer);
  }, [waiting, pressedAt]);

  const pressed = (by: Press["by"]) => setPress({ by, at: Date.now(), before: onRow?.at ?? null, answer: null });
  const said = answered ?? (press === null ? onRow : null);
  return (
    <div className="space-y-2" data-testid={`backend-stops-${testId}`}>
      {!named ? <NoStopPanel testId={panel} atBackend /> : stoppedOnlyAtBackend(findings) && <NoStopPanel variant="backend" testId={panel} />}
      <div className="flex flex-wrap gap-2">
        {/* The stop first; the press is recorded after it has been started, never before. */}
        <Button type="button" variant="destructive" size="sm" onClick={() => { ask.mutate(); pressed("backend"); }} data-testid={`button-backend-stop-${testId}`}>
          <Square className="mr-2 h-4 w-4" />
          {ask.isPending ? "Asking Athena-Backend… (press to resend)" : "Stop at Athena-Backend"}
        </Button>
        {named && (
          <Button type="button" variant="destructive" size="sm" onClick={() => { onDirect(); pressed("direct"); }} data-testid={directTestId ?? `button-stop-scan-${testId}`}>
            <Square className="mr-2 h-4 w-4" />
            {directPending ? "Stopping directly… (press to resend)" : "Stop directly at the engine"}
          </Button>
        )}
      </div>
      {(press !== null || said !== null) && (
        <p
          className={cn("text-[11px]", said !== null && said.state === "delivered" ? "text-muted-foreground" : "text-sev-medium")}
          data-testid={`text-backend-stop-${testId}`}
          data-state={said?.state ?? "pending"}
        >
          <span className="font-semibold">Athena-Backend&apos;s Stop.</span>{" "}
          {press === null ? "Last asked before this page: "
            : press.by === "backend" ? `Pressed here at ${new Date(press.at).toLocaleTimeString(undefined, { timeZoneName: "short" })}: `
            : `Asked by this server as the direct Stop was pressed at ${new Date(press.at).toLocaleTimeString(undefined, { timeZoneName: "short" })}: `}
          {said === null ? "not answered yet, so whether it stops the run is not known" : said.words}
          {said !== null && said.at !== null ? ` (as this server read it at ${clock(said.at)})` : ""}.
        </p>
      )}
      {directReport}
    </div>
  );
}

/** Both, for a page that shows one scan: with the direct one's press and answers kept here. */
export function OneScansStops({ testId, findings, status, readAt }: { testId: string; findings: unknown; status: string; readAt: number | null }) {
  const { toast } = useToast();
  const reports = useStopReports();
  const stop = useMutation({
    mutationFn: async () => (await (await apiRequest("POST", `/api/scans/${testId}/abort`, undefined)).json()) as unknown,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: [`/api/scans/${testId}`] });
      reports.answered(testId, result, "this scan");
      toast(stopToast(readStopAnswer(result, "this scan")));
    },
    onError: (error: Error) => {
      reports.refused(testId, error.message);
      toast({ title: "Not stopped", description: error.message, variant: "destructive" });
    },
  });
  return (
    <BackendStops
      testId={testId}
      findings={findings}
      directTestId="button-stop-scan"
      onePage
      // The stop first; the press is recorded after it has been started, never before.
      onDirect={() => { stop.mutate(); reports.pressed(testId); }}
      directPending={stop.isPending}
      directReport={<StopReport report={reports.reports[testId]} status={status} readAt={readAt} testId="stop-report-scan" />}
    />
  );
}
