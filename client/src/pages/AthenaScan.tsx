/**
 * Athena's scan page: one system, dispatched to the engine and watched while it
 * is taken apart.
 *
 * What this replaced is the failure the whole product is against. The page held
 * one fixture (`SAMPLE_SCAN`) shaped like a live run — a ring that filled to 72%
 * on no data, a reasoning log written into the source, a risk score nobody
 * computed, eight modules that scanned nothing. It looked like the truth and was
 * not. Now every figure comes from a real scan: the engine's state, the findings
 * it returned, and the severity counts counted from those findings. What the
 * engine does not report, the page does not draw — a scan people cannot trust is
 * worse than no scan. When no engine is configured it says so in a sentence and
 * the button stays down, and the risk band is *derived* from the real counts,
 * never invented.
 *
 * This is the flagship twin of the Pentest console: the same live contract
 * (`/api/engine/status` + `/api/scans`), read in Athena's language.
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { AlertTriangle, ChevronRight, Play, Plug, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import FindingConfidence from "@/components/FindingConfidence";
import FindingNarrative from "@/components/FindingNarrative";
import { ScanPermissionsPanel, StartPermissions } from "@/components/ScanPermissions";
import { NO_SIGN_IN, signInBody, signInTyped, type OwnPermissions } from "@shared/scan-permissions";
import { backendScanIdOf } from "@shared/engine-record";
import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import SampleDataNotice from "@/components/SampleDataNotice";
import { OneScansStops } from "@/components/BackendStops";
import OwedStop, { readOwedStops } from "@/components/OwedStop";
import NoStopPanel from "@/components/NoStopPanel";
import NotKnownPanel, { NotKnownRecordedSummary, type NotKnownReading } from "@/components/NotKnownPanel";
import RunningScans from "@/components/RunningScans";
import CameTo from "@/components/CameTo";
import ScanCoverage from "@/components/ScanCoverage";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, scanStartFailureTitle } from "@/lib/queryClient";
import { invalidateTestsAndFindings } from "@/lib/invalidate";
import { readStopAnswer, stopToast } from "@/lib/stopAnswer";
import { outcomeUnknown, useKeyedPress } from "@/lib/keyedPress";
import { loaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import {
  ENGINE_ERROR_LABEL, FINDINGS_BEFORE_END, NONE_REPORTED, NOTHING_HERE_IS_A_RESULT, NOT_ASSESSED, NOT_ASSESSED_BASIS, RETURNED_NONE,
  endedState, notFinished,
  ENDED_BY_ATHENA_STATE, endedForSite,
} from "@/lib/scanSummaryCopy";
import { endedForTheSite, readSite } from "@shared/scan-coverage";
import type { ScanVerdict } from "@shared/scan-verdict";
import { DASHBOARD_DIRECT, HYBRID_SOURCE, coverageSourceFor } from "@/lib/sourceLabels";
import { NOT_KNOWN_BASIS } from "@/lib/notKnownCopy";
import BackendRecordPanel from "@/components/BackendRecordPanel";
import type { BackendRecordView } from "@shared/backend-record";
import { engineRunIdOf, NOT_KNOWN_STATUS, notKnownRecordedOf, stoppedAtBackendToo } from "@shared/engine-record";
import {
  SEVERITY_LABEL,
  SEVERITY_ORDER,
  RESULT_LEVEL_LABEL,
  RISK_BAND_TEXT,
  bandFromCounts,
  severityToken,
  type ResultLevel,
  type SeverityCounts,
} from "@/lib/athenaScan";
import { SEVERITY_DOT, SEVERITY_EDGE, SEVERITY_PILL, SEVERITY_TEXT } from "@/lib/severityTone";
import { isEngineInternal } from "@shared/engine-internal";
import { countsNotRecorded, ratingOf, readScan, reportedTotal } from "@shared/latest-scans";
import type { Client, Site, Test } from "@shared/schema";

interface EngineStatus {
  configured: boolean;
  reachable: boolean;
  /** Whether the engine took our key. null when it could not be checked. */
  authorized: boolean | null;
  url: string | null;
  detail: string;
}

/** One finding, in the engine's own shape. */
interface EngineFinding {
  type?: string;
  message?: string;
  details?: string;
  severity?: string;
  /** Ordinal, from mythos-core `evidence.annotate`: never a probability, never a percentage. */
  confidence?: number | null;
  /** The engine's own sentence for what `confidence` is, shown with it verbatim. */
  confidence_basis?: string | null;
  /** The engine's own prose account of this finding, shown verbatim when it is a string with visible content (FindingNarrative). */
  narrative?: string | null;
  /** The engine's own diagnostic when truthy, as the engine reads it (shared/engine-internal). */
  internal?: unknown;
}

interface ScanView {
  test: Test;
  state: string;
  detail?: string;
  /**
   * "failsafe": the engine gave this scan no run id a stop can name, so no Stop can reach it (NoStopPanel).
   * "backend": this dashboard's engine key could not read the run Athena-Backend started, so a direct Stop may not
   * reach it, and stands beside the backend's own (BackendStops).
   */
  stop?: "failsafe" | "backend";
  /** Athena-Backend's record of a scan started through it (shared/backend-record.ts); null for a scan this dashboard dispatched itself. */
  backend?: BackendRecordView | null;
  /** The engine's coverage manifest for this run, as recorded (shared/scan-coverage.ts); null when none was. */
  coverage?: unknown;
  /** What the engine said this scan came to (shared/scan-verdict.ts); null when it did not say. */
  scanVerdict?: ScanVerdict | null;
  /** false once the engine's 404 to this scan's reads stands (server/routes.ts notKnown); absent otherwise. Never a Stop's condition. */
  engineKnowsRun?: boolean;
  /** With it: since when, how many reads, and the engine's words. */
  notKnown?: NotKnownReading;
  engine: {
    findings?: EngineFinding[];
    /** The engine's `reason` for how the run ended (a stop's), when it sent one. */
    detail?: string;
    /** The engine's stored error for a run that ended short of completed (server/engine.ts runState). */
    error?: string | null;
  } | null;
}

/**
 * States the engine reports for a run that has stopped moving -- and `not_known`,
 * a person's record that the engine does not know the run (shared/engine-record.ts).
 */
const FINISHED = new Set(["completed", "aborted", "failed", "refused", NOT_KNOWN_STATUS]);

/** A result's badge: its severity, or "Not rated" (muted) when it has none -- never "Info", which says "not a risk". */
function SeverityBadge({ level }: { level: ResultLevel }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold", SEVERITY_PILL[level])}
      data-testid="badge-severity"
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", SEVERITY_DOT[level])} />
      {RESULT_LEVEL_LABEL[level]}
    </span>
  );
}

export default function AthenaScan() {
  const { toast } = useToast();

  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [target, setTarget] = useState("");
  // Athena-Backend records the owner's consent with the scan and refuses a
  // start without it; the box is ticked by the person, never pre-ticked.
  const [consent, setConsent] = useState(false);
  // The report's recipient: sent to Athena-Backend only when the person opted
  // in (decision 10); unticked and blank by default, never defaulted.
  const [emailOptIn, setEmailOptIn] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState("");
  // What this scan may do of its own, where it differs from the Permissions page.
  const [ownPermissions, setOwnPermissions] = useState<OwnPermissions>({});
  /** The test account of the next start. Held by this page alone, and forgotten once that scan has started. */
  const [signIn, setSignIn] = useState(NO_SIGN_IN);
  // The scan a link names (?test=<id>, from the Engagements page's record of a
  // scan adopted into this dashboard): shown as the scan of this page, polled
  // and stopped as one started here. Nothing is started by opening it.
  const linkedTestId = new URLSearchParams(useSearch()).get("test");
  const [testId, setTestId] = useState<string | null>(linkedTestId);
  useEffect(() => {
    if (linkedTestId !== null) setTestId(linkedTestId);
  }, [linkedTestId]);

  // Polled, like the scan below. React Query keeps the last answer after a
  // poll fails, and read raw that answer went on saying "engine at <url>"
  // while the status could not be read. Read through loaded(), a failed read
  // is said as one, and scanning is off until the status is in hand again.
  const engine$ = loaded(useQuery<EngineStatus>({
    queryKey: ["/api/engine/status"],
    refetchInterval: 30_000,
  }));
  const engine = engine$.state === "ready" ? engine$.data : undefined;

  // Read error-first, like everything else here: a picker whose list failed
  // to load used to show empty with no word of why, which reads as "there
  // are no engagements" -- or, for the sites, "this client has no sites
  // recorded", a claim about the record nobody had read.
  const clients$ = loaded(useQuery<Client[]>({ queryKey: ["/api/clients"] }));
  const sites$ = loaded(useQuery<Site[]>({ queryKey: ["/api/sites"] }));
  const clients = clients$.state === "ready" ? clients$.data : [];
  const sites = sites$.state === "ready" ? sites$.data : [];

  const sitesForClient = useMemo(
    () => sites.filter((site) => site.clientId === clientId),
    [sites, clientId],
  );
  useEffect(() => {
    if (siteId && !sitesForClient.some((site) => site.id === siteId)) setSiteId("");
  }, [siteId, sitesForClient]);

  const scanQ = useQuery<ScanView>({
    queryKey: [`/api/scans/${testId}`],
    enabled: testId !== null,
    // Polled while it moves, left alone once it has stopped.
    refetchInterval: (query) => {
      const data = query.state.data as ScanView | undefined;
      // A run the engine has not known for a while (server/routes.ts notKnown):
      // asked every 30 s, not every 2. A Stop goes when it is pressed, whatever
      // this interval is, and once answered reads the scan again at once (it
      // invalidates this query): this slows no Stop.
      if (data && data.engineKnowsRun === false && !FINISHED.has(data.state)) return 30_000;
      if (!data || !FINISHED.has(data.state)) return 2_000;
      // A finished scan started through Athena-Backend is read again while the
      // backend collects its record (shared/backend-record.ts), so the page
      // shows the record once it stands; left alone once it is collected or no
      // longer asked for, and at once for a scan with no record there.
      return data.backend && data.backend.collected === false && data.backend.watch === "running" ? 2_000 : false;
    },
  });
  const scan$ = loaded(scanQ);
  // The scan's last state, only while it is current. When a poll fails the
  // run may still be going: the state is said to be unread, the stop stays
  // within reach, and a second scan is not started over it.
  const scan = scan$.state === "ready" ? scan$.data : undefined;
  const scanUnread = testId !== null && scan$.state === "error" ? scan$.message : null;
  // A scan that stops on a later poll has had its findings filed on the
  // server by that poll: every answer computed from tests and findings (the
  // findings summary first) is out of date from that moment.
  const stoppedNow = scan !== undefined && FINISHED.has(scan.state);
  useEffect(() => {
    if (testId !== null && stoppedNow) void invalidateTestsAndFindings();
  }, [testId, stoppedNow]);

  // One Idempotency-Key per press of Start scan, sent again only with the
  // same scan while its outcome is unknown (lib/keyedPress.ts).
  const press = useKeyedPress();
  const start = useMutation({
    mutationFn: async () => {
      const request = {
        clientId, siteId: siteId || undefined, target: target.trim(), consent,
        ...(emailOptIn && recipientEmail.trim() !== "" ? { recipientEmail: recipientEmail.trim() } : {}),
        ...(Object.keys(ownPermissions).length > 0 ? { permissions: ownPermissions } : {}),
        ...(signInTyped(signIn) ? { auth: signInBody(signIn) } : {}),
      };
      const response = await apiRequest("POST", "/api/scans", request, press.headersFor(request));
      return (await response.json()) as {
        test: Test; runId: string | null; state?: string; stop?: "failsafe" | "backend"; warning?: string; replayed?: boolean;
      };
    },
    onSuccess: (result) => {
      setSignIn(NO_SIGN_IN);
      press.answered();
      setTestId(result.test.id);
      // A scan the engine finished inline has filed its findings already.
      void invalidateTestsAndFindings();
      // A press sent again whose first send the engine had answered: this is
      // that scan, and no new one was started (lib/keyedPress.ts).
      if (result.replayed) {
        toast({
          title: "This is the scan your earlier press started",
          description: "The engine answered this press from its record of the first: no new scan was started.",
        });
      }
    },
    onError: (error: Error) => {
      press.failed(error);
      // Whether it started is not known: the scans list is read again, where it is found.
      if (outcomeUnknown(error)) void invalidateTestsAndFindings();
      // The engine's own refusal, verbatim — "the target is a loopback address"
      // is the sentence an operator needs, not "scan failed". A start the
      // server says may still be running (an answer it did not read, whose
      // stop did not take) is never titled "did not start".
      toast({ title: scanStartFailureTitle(error), description: error.message, variant: "destructive" });
    },
  });

  const stop = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/scans/${testId}/abort`, undefined);
      return (await response.json()) as unknown;
    },
    onSettled: readOwedStops,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: [`/api/scans/${testId}`] });
      toast(stopToast(readStopAnswer(result, "this scan", "The engine will send no further request for this scan.")));
    },
    onError: (error: Error) =>
      toast({ title: "Not stopped", description: error.message, variant: "destructive" }),
  });

  // Reachable is not enough: the engine's /health takes no credential, so a
  // wrong key answers it happily. `null` (an engine too old to be asked) is
  // allowed through rather than grounding a working deployment.
  const engineReady = Boolean(engine?.configured && engine?.reachable) && engine?.authorized !== false;
  const engagementReady = clientId !== "" && target.trim() !== "" && consent;
  const canScan = engineReady && engagementReady;

  // What the run returned. Null when this read carries none: the engine could
  // not be reached, or the findings recorded for a finished run could not be
  // read. Null is never drawn as "no findings".
  const returned = scan?.engine && Array.isArray(scan.engine.findings) ? scan.engine.findings : null;
  // Notes by the rule the counts use, so a note is never counted as a finding.
  const findings = (returned ?? []).filter((f) => !isEngineInternal(f.internal));
  const notes = (returned ?? []).filter((f) => isEngineInternal(f.internal));
  const running = scan !== undefined && !FINISHED.has(scan.state);
  // Until a read says the scan has stopped, it may be running, and its Stop is
  // on screen: while the first read is still on its way, and after a read
  // fails, as much as while it reads "running". A stop is never held back by a
  // read; the abort route asks the engine and says if it did not stop.
  const startedAs = start.data && start.data.test.id === testId ? start.data.state : undefined;
  const knownStopped = scan !== undefined ? FINISHED.has(scan.state) : startedAs !== undefined && FINISHED.has(startedAs);
  const mayBeRunning = testId !== null && !knownStopped;
  // A scan the server says no Stop can reach (the engine gave it no run id a
  // stop can name): NoStopPanel stands in place of the Stop, and says what
  // stops it. Only when the server said so, in the start's answer or a read;
  // where the page does not know, the normal Stop stays.
  // The start's warning, for the scan it started, while that scan is on this page.
  const startWarning = start.data !== undefined && start.data.test.id === testId && typeof start.data.warning === "string"
    ? start.data.warning : null;
  const failsafeOnly = testId !== null
    && ((start.data !== undefined && start.data.test.id === testId && start.data.stop === "failsafe") || scan?.stop === "failsafe");
  // A scan Athena-Backend has a stop of its own for (shared/engine-record.ts
  // stoppedAtBackendToo): both Stops are offered, side by side. By the start's
  // answer until the first read, then by the last read there was: one that fails
  // takes neither away. Where the page does not know, the normal Stop stays, and
  // the server asks the backend with it all the same.
  const lastRead = scanQ.data ?? (start.data !== undefined && start.data.test.id === testId ? start.data : undefined);
  const backendToo = testId !== null && lastRead !== undefined && stoppedAtBackendToo(lastRead.test.findings) !== null;
  // Athena-Backend's record of this scan (shared/backend-record.ts): null for a scan this dashboard dispatched itself.
  const backendRecord = scan?.backend ?? null;
  const recordedTarget = typeof (scan?.test.findings as { target?: unknown } | undefined)?.target === "string"
    ? ((scan!.test.findings as { target: string }).target) : null;
  const finished = scan !== undefined && FINISHED.has(scan.state);
  // How the run ended, when it ended short of completed (lib/scanSummaryCopy.ts
  // endedState): aborted, failed or refused. Nothing is derived from such a run:
  // its findings, if any, are what came back before it ended, and a run with
  // none on record is "Not assessed", never "Clear". `completed` alone keeps the
  // honest-clean rendering: a completed scan with no gradable finding is a
  // result. FINISHED itself is untouched: it is what the polling and the Stop
  // read, and a Stop is offered for the same scans it always was.
  const ended = scan !== undefined ? endedState(scan.state) : null;
  // Ended by Athena itself, because the site had trouble: never drawn as somebody's stop.
  const bySite = scan !== undefined && endedForTheSite(scan.state, scan.coverage, returned) ? readSite(scan.coverage) : null;
  // The engine's own words for how it ended -- its `reason` (the stop's), and
  // the error it stored (server/engine.ts runState) -- shown verbatim, when sent.
  const engineReason = ended !== null && typeof scan?.engine?.detail === "string" && scan.engine.detail.trim() !== ""
    ? scan.engine.detail : null;
  const engineError = ended !== null && typeof scan?.engine?.error === "string" && scan.engine.error.trim() !== ""
    ? scan.engine.error : null;

  const counts: SeverityCounts = {
    critical: Number(scan?.test.criticalCount ?? 0),
    high: Number(scan?.test.highCount ?? 0),
    medium: Number(scan?.test.mediumCount ?? 0),
    low: Number(scan?.test.lowCount ?? 0),
  };
  const totalFindings = counts.critical + counts.high + counts.medium + counts.low;
  const band = bandFromCounts(counts);
  // Nothing at all on record: no count, no total and no severity. A result the
  // engine rated info, or sent with no severity, is counted in the total alone,
  // and a list the screens cannot show may hold one: that total is a recorded
  // count, and it is drawn.
  const nothingRecorded = scan !== undefined && reportedTotal(scan.test) === 0 && ratingOf(scan.test.severity) === null;
  // Counts that are not a reading of what the run found: the record's counts
  // were not recorded (shared/latest-scans.ts countsNotRecorded, which reads
  // unread results so), or a finished run's findings could not be read and
  // nothing is on record beside them. No band is derived from them and no total
  // is drawn: "Clear" and 0 over findings nobody could read said the scan had
  // returned no gradable findings.
  const countsUnread = scan !== undefined
    && (countsNotRecorded(scan.test) || (finished && returned === null && nothingRecorded));
  // The total the record says, as Overview and the Tests screen read it
  // (reportedTotal): results rated info, or with no severity, are counted in it
  // and in no band.
  const recordedTotal = scan !== undefined ? reportedTotal(scan.test) : 0;
  // A finished scan whose findings no band counts and no severity rates -- at
  // least one has no severity on record, and may be critical. Not "Clear", which
  // says nothing gradable came back; Deployments reads it "Not rated" too.
  const reading = scan !== undefined ? readScan(scan.test) : null;
  const notRated = finished && !countsUnread && band === "Clear"
    && reading !== null && reading.total > 0 && reading.severity === null;
  // "Clear" is never drawn beside findings this read could not show. It was,
  // with "The scan returned no gradable findings.", beside "The findings could
  // not be read" -- a verdict on a list nobody here could read. A record that
  // rates every result it counted info is said as the record's reading, and
  // the list as unread ("Informational", as Deployments reads that record);
  // anything else is "Not read".
  const clearOverUnread = finished && !countsUnread && !notRated && band === "Clear" && returned === null;
  const infoOverUnread = clearOverUnread && reading !== null && reading.severity === "info";
  // A run that ended short of completed with nothing gradable on record: not
  // "Clear". No result is derived from a scan that did not complete.
  const notAssessed = finished && !countsUnread && !notRated && !clearOverUnread && band === "Clear" && ended !== null;
  // One that completed with nothing gradable on record: "None reported", which is all the counts say.
  const noneReported = finished && !countsUnread && !notRated && !clearOverUnread && band === "Clear" && ended === null;
  // A scan a person recorded as not known to the engine (shared/engine-record.ts
  // NOT_KNOWN_STATUS): "Not assessed" whatever was counted before, with who
  // recorded it, when and the engine's words -- never "Clear", and never "the
  // scan finished and returned no findings".
  const notKnownHere = scan !== undefined && scan.state === NOT_KNOWN_STATUS;
  // The server's reading of a run the engine has not known for a while, while
  // it may still be running: said beside the Stop, which stays as it is.
  const notKnownReading = mayBeRunning && scan !== undefined && scan.engineKnowsRun === false && scan.notKnown ? scan.notKnown : null;
  // Whose scan it is, by the scan's own record and not by the form: a scan opened by its link has nothing chosen there.
  const owner = scan?.test.clientId ?? null;
  const ownerSays = owner === null ? "This scan's record names no client."
    : clients.find((one) => one.id === owner)?.name
      ?? (clients$.state === "ready" ? "Its client is not among the clients listed here." : clients$.state === "loading" ? "Reading whose scan this is…" : "Whose scan this is could not be read.");

  return (
    <div className="mx-auto max-w-[1240px] px-4 pb-14 pt-6 md:px-8">
      <PageHeader title="Scan an AI system" description="See the system. Understand the risks." />

      {/* The deployment and site pickers list seeded demo rows like any other. */}
      <SampleDataNotice counts={["clients", "sites"]} className="mt-5" />

      {/* ---- Engine status: the honest banner --------------------------- */}
      {engine$.state === "error" && (
        <GlassCard ruling className="mt-6">
          <div className="flex items-start gap-3">
            <Plug className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="space-y-1">
              <p className="athena-label">Could not check the engine</p>
              <p className="text-[13px] text-muted-foreground" data-testid="text-engine-unread">
                {engine$.message}. Scanning is off until the engine&apos;s status can be read again.
              </p>
            </div>
          </div>
        </GlassCard>
      )}
      {engine?.reachable && engineReady && (
        <div className="mt-6 flex items-center gap-2 text-[11px] text-muted-foreground" data-testid="text-engine-connected">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          <span className="athena-mono">engine at {engine.url}</span>
        </div>
      )}
      {engine && !engineReady && (
        <GlassCard ruling className="mt-6">
          <div className="flex items-start gap-3">
            <Plug className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="space-y-1">
              <p className="athena-label">
                {engine.reachable ? "The engine will not accept this key" : "No engine connected"}
              </p>
              <p className="text-[13px] text-muted-foreground" data-testid="text-engine-detail">
                {engine.detail}
              </p>
            </div>
          </div>
        </GlassCard>
      )}

      {/* ---- Start a scan ----------------------------------------------- */}
      <GlassCard className="mt-5">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canScan && !mayBeRunning) start.mutate();
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="client">Deployment owner</Label>
              <Select value={clientId} onValueChange={setClientId}>
                <SelectTrigger id="client" data-testid="select-client">
                  <SelectValue
                    placeholder={
                      clients$.state === "error"
                        ? "Could not load the engagements"
                        : clients$.state === "loading" ? "Loading the engagements…" : "Choose the engagement"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {clients.map((client) => (
                    <SelectItem key={client.id} value={client.id}>
                      {client.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="site">System</Label>
              <Select
                value={siteId}
                onValueChange={setSiteId}
                disabled={clientId === "" || sitesForClient.length === 0}
              >
                <SelectTrigger id="site" data-testid="select-site">
                  <SelectValue
                    placeholder={
                      clientId === ""
                        ? "Choose an owner first"
                        : sites$.state !== "ready"
                          ? sites$.state === "error" ? "Could not load the sites" : "Loading the sites…"
                          : sitesForClient.length === 0
                            ? "No systems recorded"
                            : "Optional"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {sitesForClient.map((site) => (
                    <SelectItem key={site.id} value={site.id}>
                      {site.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="target">Target</Label>
              <Input
                id="target"
                data-testid="input-target"
                placeholder="https://app.customer.example"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </div>
          </div>
          {(clients$.state === "error" || sites$.state === "error") && (
            <p className="text-[12px] text-sev-high" data-testid="text-pickers-unread">
              {[
                clients$.state === "error" ? `Could not load the engagements: ${clients$.message}.` : null,
                sites$.state === "error" ? `Could not load the sites: ${sites$.message}.` : null,
              ].filter(Boolean).join(" ")}{" "}
              The pickers are empty because the list could not be read, not because nothing is recorded.
            </p>
          )}
          <p className="text-[12px] text-muted-foreground">
            The engine checks the target against its own egress policy and refuses
            anything it may not reach; its reason is shown here unchanged.
          </p>

          <div className="flex items-start gap-3" data-testid="field-consent">
            <Checkbox
              id="consent"
              data-testid="checkbox-consent"
              checked={consent}
              onCheckedChange={(checked) => setConsent(checked === true)}
            />
            <Label htmlFor="consent" className="cursor-pointer text-[12px] font-normal leading-5 text-muted-foreground">
              The owner of this target has agreed to this test. Athena-Backend records
              that consent with the scan and refuses a start without it.
            </Label>
          </div>

          <div className="space-y-2" data-testid="field-recipient">
            <div className="flex items-start gap-3">
              <Checkbox
                id="email-opt-in"
                data-testid="checkbox-email-opt-in"
                checked={emailOptIn}
                onCheckedChange={(checked) => setEmailOptIn(checked === true)}
              />
              <Label htmlFor="email-opt-in" className="cursor-pointer text-[12px] font-normal leading-5 text-muted-foreground">
                E-mail the report from Athena-Backend when the run completes. Nothing is sent unless this is ticked
                and an address is given.
              </Label>
            </div>
            {emailOptIn && (
              <Input
                id="recipient-email"
                type="email"
                data-testid="input-recipient-email"
                placeholder="reports@example.com"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
              />
            )}
          </div>

          <StartPermissions emailTyped={emailOptIn && recipientEmail.trim() !== ""} value={ownPermissions} onChange={setOwnPermissions} signIn={signIn} onSignIn={setSignIn} />

          <div className="flex items-center gap-3">
            <Button type="submit" data-testid="button-start-scan" disabled={!canScan || start.isPending || mayBeRunning}>
              <Play className="mr-2 h-4 w-4" />
              {start.isPending ? "Asking the engine…" : "Start scan"}
            </Button>
            {mayBeRunning && !failsafeOnly && !backendToo && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => stop.mutate()}
                data-testid="button-stop-scan"
              >
                <Square className="mr-2 h-4 w-4" />
                {stop.isPending ? "Stopping… (press to resend)" : "Stop"}
              </Button>
            )}
            {engine && !engineReady && (
              <span className="text-[12px] text-muted-foreground">
                {engine.reachable ? "Scanning needs a key the engine accepts." : "Scanning needs an engine."}
              </span>
            )}
          </div>
          {mayBeRunning && failsafeOnly && (
            <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="text-start-held">
              <p className="text-[12px] text-muted-foreground">
                Start is off while this scan may still be running. The engine never named it, so this page cannot
                learn when it stops, and it still counts toward Max Concurrent Tests. Stop it as said below; to start
                another scan here, set this one aside: it stays listed under Scans running now, with what stops it.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={() => setTestId(null)} data-testid="button-set-aside">
                Set this scan aside
              </Button>
            </div>
          )}
          {mayBeRunning && failsafeOnly && !backendToo && <NoStopPanel className="mt-3" />}
          {mayBeRunning && backendToo && (
            <div className="mt-3">
              <OneScansStops
                key={testId}
                testId={testId!}
                findings={lastRead?.test.findings}
                status={scan !== undefined ? `the engine or its record says ${scan.state}` : "its state could not be read"}
                readAt={scan !== undefined ? scanQ.dataUpdatedAt : null}
              />
            </div>
          )}
          {/* Its Stop, for as long as this server owes it, whoever pressed it and whenever: what /stops says of it. */}
          {testId !== null && <OwedStop key={`owed-${testId}`} testId={testId} runId={lastRead?.test.id === testId ? engineRunIdOf(lastRead.test.findings) : null} className="mt-3" />}
          {/* The engine has not known this run for a while: said beside the Stop, which is offered as before. */}
          {notKnownReading !== null && testId !== null && <NotKnownPanel testId={testId} reading={notKnownReading} className="mt-3" />}
          {/* What the engine said went wrong around a run it started all the
              same (a 500 that named a run whose work started, or an answer
              that named no run id): the server's words, as it said them. */}
          {startWarning !== null && (
            <p className="mt-3 text-[12px] athena-gold" data-testid="text-start-warning">
              {startWarning}
            </p>
          )}
        </form>
      </GlassCard>

      {/* Every other scan recorded as running -- started elsewhere, or before
          this page was opened -- with its Stop. */}
      <RunningScans exclude={testId} className="mt-5" />

      {/* ---- Live scan: only real readings ------------------------------ */}
      {scanUnread !== null && (
        <GlassCard ruling className="mt-5">
          <p className="text-[13px] text-muted-foreground" data-testid="text-scan-unread">
            Could not read this scan&apos;s state: {scanUnread}. It may still be running; the page keeps asking,
            and the stop stays available until the engine answers.
          </p>
        </GlassCard>
      )}
      {scan && (
        <>
          {/* Top row: target + state */}
          <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <GlassCard hover={false} className="flex flex-col">
              <div className="flex items-center justify-between">
                <p className="athena-label">Scan Target</p>
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-[11px] font-medium",
                    running ? "text-primary" : "text-muted-foreground",
                  )}
                  data-testid="text-state"
                >
                  {running && <span className="h-2 w-2 rounded-full bg-primary" />}
                  {bySite !== null ? ENDED_BY_ATHENA_STATE : scan.state}
                </span>
              </div>
              {/* The target this scan's record names, not the form's field: a
                  scan opened by its link has nothing typed there, and a target
                  typed after the start is not this scan's. */}
              <h2 className="mt-3 break-all text-xl font-semibold text-foreground">{recordedTarget?.trim() ? recordedTarget : "—"}</h2>
              <p className="mt-1 text-[13px] text-muted-foreground" data-testid="text-scan-client">{ownerSays}</p>
              {/* Where this scan is recorded (lib/sourceLabels.ts): here, from the
                  engine; no backend verdict, claim or report applies to it. */}
              <p className="mt-2 text-[11px] text-muted-foreground" data-testid="text-scan-source">{backendRecord ? HYBRID_SOURCE : DASHBOARD_DIRECT}.</p>
              {scan.detail && <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{scan.detail}</p>}
              <div className="mt-4 border-t border-border/40 pt-4">
                <p className="athena-label">Started</p>
                <p className="mt-1 text-[13px] font-medium text-foreground">
                  {scan.test.startedAt ? new Date(scan.test.startedAt).toLocaleString(undefined, { timeZoneName: "short" }) : "—"}
                </p>
              </div>
            </GlassCard>

            {/* Risk — derived from the real counts, never invented. */}
            <GlassCard className="flex flex-col justify-center">
              <p className="athena-label">Risk</p>
              <div className="mt-2 flex items-baseline gap-3">
                <span
                  className={cn(
                    "text-2xl font-semibold",
                    notKnownHere || countsUnread || notRated || clearOverUnread || notAssessed || noneReported ? "text-muted-foreground" : RISK_BAND_TEXT[band],
                  )}
                  data-testid="text-risk-band"
                >
                  {notKnownHere
                    ? NOT_ASSESSED
                    : countsUnread
                    ? returned === null ? "Not read" : "Not recorded"
                    : notRated ? "Not rated"
                    : clearOverUnread ? infoOverUnread ? "Informational" : "Not read"
                    : band === "Clear" && !finished ? "Assessing…"
                    : notAssessed ? NOT_ASSESSED
                    // No band is worked out from silence: the engine's own word stands beside the findings.
                    : noneReported ? (reading?.severity === "info" ? "Informational" : NONE_REPORTED)
                    : band}
                </span>
              </div>
              <p className="mt-1 text-[12px] leading-snug text-muted-foreground" data-testid="text-risk-basis">
                {notKnownHere
                  ? NOT_KNOWN_BASIS
                  : countsUnread
                  ? returned === null
                    ? "The findings could not be read, so no band is derived from them."
                    : "The counts were not recorded, so no band is derived from them."
                  : notRated
                    ? "Findings were recorded with no severity, so no band is derived from them."
                  : clearOverUnread
                    ? infoOverUnread
                      ? "Every result the record counted was rated info. The findings themselves could not be read, " +
                        "so none are shown to check it against."
                      : "The findings could not be read, so no band is derived from them."
                  : band === "Clear"
                    ? finished
                      ? ended !== null
                        // A run that ended short of completed: no result is derived from it.
                        ? NOT_ASSESSED_BASIS
                        : "The scan returned no gradable findings."
                      : returned === null
                        // Not "No gradable findings yet." beside "The findings could not be read".
                        ? "The findings could not be read, so this reads only the counts recorded so far: none " +
                          "of them is gradable."
                        : "No gradable findings yet."
                    : "Derived from the worst severity found — not a score."}
              </p>
            </GlassCard>
          </div>

          {/* Findings by severity — real counts */}
          <GlassCard className="mt-5">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
              <div className="shrink-0">
                <span className="athena-figure text-[40px] font-semibold leading-none text-foreground" data-testid="text-total">
                  {countsUnread ? "—" : recordedTotal}
                </span>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {countsUnread ? "Total findings: not recorded" : "Total findings"}
                </p>
              </div>
              {SEVERITY_ORDER.map((sev) => (
                <div key={sev}>
                  <p className="athena-label">{SEVERITY_LABEL[sev]}</p>
                  <p
                    className={cn("athena-figure text-2xl font-semibold", SEVERITY_TEXT[sev])}
                    data-testid={`text-count-${sev}`}
                  >
                    {countsUnread ? "—" : counts[sev]}
                  </p>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Findings themselves — real, non-internal engine findings */}
          <GlassCard hover={false} glow={false} className="mt-5">
            <p className="athena-label">Findings</p>
            {finished && !notKnownHere && <p className="mt-2"><CameTo verdict={scan.scanVerdict} lead="This scan came to" testId="scan-came-to" /></p>}
            {returned === null && (
              <p className="mt-3 text-[13px] text-muted-foreground" data-testid="text-findings-unread">
                The findings could not be read, so none are listed here. That is not the same as none found.
              </p>
            )}
            {ended !== null && (
              // A run that ended short of completed: how, in the engine's own
              // words where it gave them, and that nothing is derived from it.
              // No shield, and never "finished and returned no findings".
              <div className="mt-3 flex items-start gap-3" data-testid="text-not-completed">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="space-y-1 text-[13px] text-muted-foreground">
                  <p>
                    {bySite !== null ? endedForSite(bySite.says) : notFinished(ended, engineReason ?? engineError)}
                    {returned !== null && ` ${findings.length === 0 ? NOTHING_HERE_IS_A_RESULT : FINDINGS_BEFORE_END}`}
                  </p>
                  {engineReason !== null && engineError !== null && (
                    <p data-testid="text-engine-error">{ENGINE_ERROR_LABEL}: {engineError}</p>
                  )}
                </div>
              </div>
            )}
            {notKnownHere && <NotKnownRecordedSummary recorded={notKnownRecordedOf(scan.test.findings)} className="mt-3" />}
            {returned !== null && findings.length === 0 && finished && ended === null && !notKnownHere && (
              <p className="mt-3 text-[13px] text-muted-foreground">{RETURNED_NONE}</p>
            )}
            {returned !== null && findings.length === 0 && running && (
              <p className="mt-3 text-[13px] text-muted-foreground">The engine has reported nothing yet.</p>
            )}
            {findings.length > 0 && (
              <ul className="mt-4 space-y-3" data-testid="list-findings">
                {findings.map((f, i) => {
                  const level = severityToken(f.severity);
                  return (
                    <li
                      key={i}
                      className={cn("space-y-1 rounded-lg border p-4", SEVERITY_EDGE[level])}
                    >
                      <div className="flex items-center gap-2">
                        <SeverityBadge level={level} />
                        <span className="athena-mono text-[11px] text-muted-foreground">{f.type}</span>
                      </div>
                      <p className="text-[13px] font-medium text-foreground">{f.message}</p>
                      {f.details && <p className="text-[13px] text-muted-foreground">{f.details}</p>}
                      <FindingConfidence finding={f} />
                      <FindingNarrative finding={f} />
                    </li>
                  );
                })}
              </ul>
            )}

            {notes.length > 0 && (
              <div className="mt-5 space-y-2 border-t border-border/40 pt-4">
                <p className="athena-label">From the engine</p>
                {notes.map((note, i) => (
                  <div key={i} className="flex items-start gap-2 text-[13px] text-muted-foreground">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{note.details ?? note.message}</span>
                  </div>
                ))}
              </div>
            )}

            {finished && totalFindings > 0 && (
              <a
                href="/findings"
                className="mt-4 inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
              >
                View all findings <ChevronRight className="h-3.5 w-3.5" />
              </a>
            )}
          </GlassCard>

          {/* What this scan checked and what it did not: the engine's own
              manifest for this run (shared/scan-coverage.ts), written when the
              run ends, and said to be pending until then. */}
          {/* Athena-Backend's record of this scan: not asked yet, being collected, or
              collected -- with its verdict, engagement and report, or no verdict for
              a run that did not finish. Never for a scan this dashboard dispatched itself. */}
          {backendRecord && (
            <GlassCard hover={false} glow={false} className="mt-5">
              <BackendRecordPanel backend={backendRecord} target={recordedTarget} />
            </GlassCard>
          )}
          {/* What this scan may do, while it runs and after: kept at Athena-Backend. */}
          {backendScanIdOf(scan.test.findings) !== null && (
            <GlassCard hover={false} glow={false} className="mt-5">
              <ScanPermissionsPanel key={scan.state} scan={backendScanIdOf(scan.test.findings)!} />
            </GlassCard>
          )}
          <GlassCard hover={false} glow={false} className="mt-5">
            <ScanCoverage coverage={scan.coverage} running={running} {...coverageSourceFor(backendRecord)} />
          </GlassCard>
        </>
      )}

      {/* No scan yet: an honest prompt, not a fabricated run. */}
      {testId === null && engineReady && (
        <GlassCard className="mt-5">
          <p className="text-[13px] text-muted-foreground">
            No scan running. Choose a deployment and a target above, and Athena dispatches a
            real run to the engine — every figure on this page comes back from it.
          </p>
        </GlassCard>
      )}

    </div>
  );
}
