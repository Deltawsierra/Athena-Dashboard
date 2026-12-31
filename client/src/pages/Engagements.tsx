/**
 * Engagements: Athena-Backend's record of the engagements the signed-in person
 * can see, read as them when the page loads (GET /api/record/engagements; the
 * Option 1 hybrid, owner decisions 1 and 4). For each engagement: the dashboard
 * client it is linked to (by the client's backendEngagementId) or the plain word
 * that it is linked to none; the backend's client name, scope hosts, status and
 * testing window; the scans the record lists under it, counted by the backend's
 * status words and verdict labels; and the deployments ingested under it, each
 * with its decision and the state of its coverage manifest.
 *
 * Every figure is drawn from rows the list carries, never from silence. The
 * engagements are read first: with none readable the page says why (the
 * person's own backend sign-in, or the backend's refusal in its words) and
 * shows no empty list. The scans and the deployments are read alongside, and
 * a part that could not be read shows the reason where its figures would be
 * -- "no scans recorded" is said only of a list read whole, and a figure drawn
 * from a list with rows that could not be read says how many it leaves out. A scan the record
 * lists as pending with no run id yet is said to await the launch's answer; a
 * stopped or failed record is read in the backend's own words.
 *
 * On load the page also asks the adoption sync (hooks/useRecordAdoption.ts),
 * so a scan the record lists and this dashboard has no row for gets one, and
 * the row's scan page, Stop and kill switch cover it. Nothing here stops,
 * starts or writes anything; the scan page does the stopping.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import PageStrip from "@/components/PageStrip";
import { dayWords } from "@/lib/timeWords";
import type { CoversAnswer } from "@shared/customer-contracts";
import { Link } from "wouter";
import { Boxes, CalendarClock, ClipboardList, FileDown, Handshake, ListChecks, Radar } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/mythos/StatCard";
import GlassCard from "@/components/GlassCard";
import { useAthenaWords } from "@/lib/athenaVoice";
import { WORDS } from "@shared/athena-words";
import EmptyPage from "@/components/look/EmptyPage";
import { Button } from "@/components/ui/button";
import { UnreadableLists, notAListIn, unreadableIn } from "@/components/authority/parts";
import AppFileLink from "@/components/AppFileLink";
import { DecisionPill, Label, StatusPill, type Decision, type StatusTone } from "@/components/mythos/atoms";
import { ApiError } from "@/lib/queryClient";
import { errorMessage, loaded } from "@/lib/loaded";
import { useRecordAdoption } from "@/hooks/useRecordAdoption";
import { BACKEND_RECORD } from "@/lib/sourceLabels";
import { timeLeft } from "@/lib/timeWords";
import {
  ADOPTION_COULD_NOT_BE_READ, ADOPTION_RECENT, ADOPTION_SYNCING, DEPLOYMENTS_COULD_NOT_BE_READ, ENGAGEMENTS_PAGE_SOURCE, ENGAGEMENTS_PAGE_SUBTITLE,
  ENGAGEMENTS_PAGE_TITLE, HIDE_DETAIL, LAUNCH_ANSWER_AWAITED, LINKED_CLIENT, MANIFEST_COULD_NOT_BE_READ, MANIFEST_READING,
  DEPLOYMENTS_SECTION, LINKED_SECTION, NOT_LINKED_TO_CLIENT, NO_DEPLOYMENTS, NO_DEPLOYMENT_THAT_COULD_BE_READ, NO_ENGAGEMENTS, NO_ENGAGEMENT_THAT_COULD_BE_READ, NO_REASON_GIVEN, NO_SCANS_RECORDED, NO_SCAN_THAT_COULD_BE_READ,
  NO_VERDICT_SERVED, OPEN_DEPLOYMENT, OPEN_SCAN, PDF_LINK, RECORD_COULD_NOT_BE_READ, RECORD_NEEDS_SIGN_IN, RECORD_READING,
  REPORT_AFTER_ADOPTION, RUNNING_NOW_LABEL, RUNNING_NOW_SUBLABEL, SCANS_COULD_NOT_BE_READ, SCANS_SECTION, SCANS_UNDER_NO_ENGAGEMENT_SHOWN,
  SCOPE_LABEL, SCOPE_NONE, SHOW_DETAIL, WINDOW_ENDED, WINDOW_LABEL, WINDOW_NOT_RECORDED, WINDOW_REMAINING, WINDOW_UNREADABLE, adoptionOutcomeLine, collectedLine, engagementRef,
  engineRunRef, failedOnEngine, findingsInRecord, manifestLine, readAtLine, scanCountsLine, stopAskedReading, stoppedOnEngine,
  moreUnread, verdictCountsLine,
} from "@/lib/backendRecordCopy";

/* ---- the record's shapes, as GET /api/record/engagements answers them ---- */

interface RecordEngagement {
  id: number;
  name: string;
  clientName: string | null;
  scopeSummary: string | null;
  status: string;
  testingWindowStart: string | null;
  testingWindowEnd: string | null;
  scopeHosts: string[];
  /** The dashboard client whose backendEngagementId names this engagement; null when none does. */
  client: { id: string; name: string; company: string } | null;
}

interface RecordScan {
  uuid: string;
  targetUrl: string | null;
  /** The backend's status word: pending | completed | stopped | failed | unknown. */
  status: string;
  verdict: string | null;
  verdictLabel: string | null;
  createdAt: string | null;
  collectedAt: string | null;
  engineRunId: string | null;
  /** The backend's reading of a Stop asked of it, as served. */
  stop: { state?: string; detail?: string | null } | null;
  pdfUrl: string | null;
  errorMessage: string | null;
  engagement: { id: number | null; name: string | null; clientName: string | null; status: string | null } | null;
  /** The row here that names this scan (started from here, or adopted), or null until the sync gives it one. */
  test: { id: string; status: string; clientId: string | null; stop: "backend" | null } | null;
}

interface RecordDeployment {
  uuid: string;
  name: string;
  environment: string;
  decision: string | null;
  decisionLabel: string;
  findingCount: number;
  engagementId: number | null;
}

interface RecordView {
  readAt: string;
  engagements: RecordEngagement[];
  /** Every scan the backend lists for the person, or null when the list could not be read (scansUnread says why). */
  scans: RecordScan[] | null;
  scansUnread: string | null;
  deployments: RecordDeployment[] | null;
  deploymentsUnread: string | null;
  /** Rows of the engagements, scans and deployments lists that could not be read, by the list; absent when every one was. */
  unreadable?: Record<string, number | string>;
}

interface Manifest {
  expected: number;
  assessed: number;
  verdict: string;
  complete: boolean;
  summary: string;
}

/** The engagement's status word, toned; the word itself is the backend's. */
function engagementTone(status: string): StatusTone {
  if (status === "running") return "progress";
  if (status === "completed") return "complete";
  if (status === "planned") return "review";
  return "neutral";
}

function scanTone(status: string): StatusTone {
  if (status === "pending") return "progress";
  if (status === "completed") return "complete";
  return "neutral";
}

/** The window as the record dates it: ended, what remains of it by its size, not recorded, or an end that cannot be read. */
export function windowReading(end: string | null, now: number): { text: string; ended: boolean } {
  if (end === null) return { text: WINDOW_NOT_RECORDED, ended: false };
  const text = timeLeft(end, now, { said: WINDOW_REMAINING, passed: WINDOW_ENDED, unreadable: WINDOW_UNREADABLE });
  return { text, ended: text === WINDOW_ENDED };
}

/** Counts by a word the rows carry, in first-seen order. */
function countBy(rows: RecordScan[], word: (row: RecordScan) => string | null): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = word(row);
    if (key === null) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries());
}

function when(iso: string | null): string {
  if (iso === null) return "—";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleString(undefined, { timeZoneName: "short" });
}

/** What the record says of a scan's outcome, in the backend's words. */
function outcomeOf(scan: RecordScan): string {
  if (scan.status === "completed") return scan.verdictLabel ?? NO_VERDICT_SERVED;
  if (scan.status === "stopped") return stoppedOnEngine(scan.errorMessage);
  if (scan.status === "failed") return failedOnEngine(scan.errorMessage);
  if (scan.engineRunId === null) return LAUNCH_ANSWER_AWAITED;
  return engineRunRef(scan.engineRunId);
}

function ScanRow({ scan }: { scan: RecordScan }) {
  const stopState = scan.stop && typeof scan.stop.state === "string" && scan.stop.state !== "none" ? scan.stop.state : null;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-t border-border/40 py-3" data-testid={`record-scan-${scan.uuid}`}>
      <div className="min-w-0 space-y-1">
        <p className="athena-mono break-all text-[13px] text-foreground" data-testid="text-scan-target">{scan.targetUrl ?? "—"}</p>
        <p className="text-[12px] text-muted-foreground" data-testid="text-scan-outcome">{outcomeOf(scan)}</p>
        <p className="text-[11px] text-muted-foreground">
          {scan.engineRunId !== null && scan.status !== "pending" ? `${engineRunRef(scan.engineRunId)} · ` : ""}
          {collectedLine(when(scan.collectedAt))}
          {stopState !== null ? ` · ${stopAskedReading(stopState)}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={scanTone(scan.status)}>{scan.status}</StatusPill>
        {scan.test !== null ? (
          <Link href={`/athena?test=${encodeURIComponent(scan.test.id)}`} className="text-[12px] text-primary underline-offset-2 hover:underline" data-testid="link-open-scan">
            {OPEN_SCAN}
          </Link>
        ) : null}
        {/* The report, read in the app with the person's session and saved: no window, no system browser (AppFileLink). */}
        {scan.pdfUrl !== null && scan.test !== null ? (
          <AppFileLink
            path={`/api/scans/${encodeURIComponent(scan.test.id)}/backend-pdf`}
            fileName={`scan-${scan.test.id}-report.pdf`}
            className="inline-flex items-center gap-1 text-[12px] text-primary underline-offset-2 hover:underline"
            testId="link-record-pdf"
          >
            <FileDown className="h-3 w-3" />
            {PDF_LINK}
          </AppFileLink>
        ) : null}
        {scan.pdfUrl !== null && scan.test === null ? (
          <span className="text-[11px] text-muted-foreground" data-testid="text-report-after-adoption">{REPORT_AFTER_ADOPTION}</span>
        ) : null}
      </div>
    </li>
  );
}

/** The manifest's state, read through the Assurance relay only while this deployment is on screen. */
function ManifestLine({ uuid }: { uuid: string }) {
  const manifest = loaded(useQuery<Manifest>({ queryKey: [`/api/assurance/deployments/${uuid}/coverage-manifest`] }));
  if (manifest.state === "loading") return <span data-testid="text-manifest">{MANIFEST_READING}</span>;
  if (manifest.state === "error") return <span data-testid="text-manifest">{MANIFEST_COULD_NOT_BE_READ}: {manifest.message}</span>;
  return <span data-testid="text-manifest">{manifestLine(manifest.data.verdict, manifest.data.assessed, manifest.data.expected)}</span>;
}

function DeploymentRow({ deployment }: { deployment: RecordDeployment }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-t border-border/40 py-3" data-testid={`record-deployment-${deployment.uuid}`}>
      <div className="min-w-0 space-y-1">
        <p className="text-[13px] font-medium text-foreground">{deployment.name} <span className="text-muted-foreground">· {deployment.environment}</span></p>
        <p className="text-[12px] text-muted-foreground">{findingsInRecord(deployment.findingCount)}</p>
        <p className="text-[11px] text-muted-foreground"><ManifestLine uuid={deployment.uuid} /></p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <DecisionPill decision={deployment.decision as Decision} label={deployment.decisionLabel} />
        <Link href={`/assurance?deployment=${encodeURIComponent(deployment.uuid)}`} className="text-[12px] text-primary underline-offset-2 hover:underline" data-testid="link-open-deployment">
          {OPEN_DEPLOYMENT}
        </Link>
      </div>
    </li>
  );
}

function EngagementCard({
  engagement, scans, scansUnread, deployments, deploymentsUnread, noScans, noDeployments, open, now,
}: {
  engagement: RecordEngagement;
  /** This engagement's rows, or null when the list could not be read. */
  scans: RecordScan[] | null;
  scansUnread: string | null;
  deployments: RecordDeployment[] | null;
  deploymentsUnread: string | null;
  /** Of an engagement with none of either listed: the plain word that it has none, or that none could be read. */
  noScans: string;
  noDeployments: string;
  open: boolean;
  now: number;
}) {
  const [expanded, setExpanded] = useState(open);
  const window = windowReading(engagement.testingWindowEnd, now);
  const byStatus = scans === null ? [] : countBy(scans, (row) => row.status);
  const byVerdict = scans === null ? [] : countBy(scans, (row) => (row.status === "completed" ? row.verdictLabel ?? NO_VERDICT_SERVED : null));
  return (
    <GlassCard hover={false} data-testid={`engagement-${engagement.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h3 className="font-serif text-[20px] font-semibold text-foreground" data-testid="text-engagement-name">
            {engagement.name || `Engagement #${engagement.id}`}
          </h3>
          <p className="text-[12px] text-muted-foreground">
            {engagementRef(engagement.id)}
            {engagement.clientName ? ` · ${engagement.clientName}` : ""}
          </p>
          <p className="text-[12px]" data-testid="text-engagement-client">
            {engagement.client ? (
              <>
                <span className="text-muted-foreground">{LINKED_CLIENT}: </span>
                <Link href="/clients" className="text-primary underline-offset-2 hover:underline">{engagement.client.name} · {engagement.client.company}</Link>
              </>
            ) : (
              <span className="text-muted-foreground">{NOT_LINKED_TO_CLIENT}</span>
            )}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <StatusPill tone={engagementTone(engagement.status)}>{engagement.status}</StatusPill>
          <span
            className={window.ended ? "text-[12px] font-medium text-sev-high" : "text-[12px] text-muted-foreground"}
            data-testid="text-engagement-window"
          >
            <CalendarClock className="mr-1 inline h-3 w-3" />
            {window.text}
          </span>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 text-[12px] sm:grid-cols-2">
        <div>
          <dt className="athena-label">{SCOPE_LABEL}</dt>
          <dd className="mt-1 text-foreground" data-testid="text-engagement-scope">
            {!Array.isArray(engagement.scopeHosts) ? <span className="text-muted-foreground">could not be read</span> : engagement.scopeHosts.length === 0 ? <span className="text-muted-foreground">{SCOPE_NONE}</span> : engagement.scopeHosts.join(", ")}
          </dd>
        </div>
        <div>
          <dt className="athena-label">{WINDOW_LABEL}</dt>
          <dd className="mt-1 text-foreground">
            {engagement.testingWindowStart === null && engagement.testingWindowEnd === null
              ? <span className="text-muted-foreground">{WINDOW_NOT_RECORDED}</span>
              : `${when(engagement.testingWindowStart)} – ${when(engagement.testingWindowEnd)}`}
          </dd>
        </div>
        <ContractOf id={engagement.id} />
        <div className="sm:col-span-2">
          <dt className="athena-label">{SCANS_SECTION}</dt>
          <dd className="mt-1 text-foreground" data-testid="text-engagement-scan-counts">
            {scans === null
              ? <span className="text-muted-foreground">{SCANS_COULD_NOT_BE_READ}: {scansUnread ?? NO_REASON_GIVEN}</span>
              : scans.length === 0
                ? <span className="text-muted-foreground">{noScans}</span>
                : (
                  <>
                    <span>{scanCountsLine(scans.length, byStatus)}</span>
                    <span className="block text-muted-foreground" data-testid="text-engagement-verdict-counts">{verdictCountsLine(byVerdict)}</span>
                  </>
                )}
          </dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={() => setExpanded((cur) => !cur)}
        className="mt-4 text-[12px] text-primary underline-offset-2 hover:underline"
        data-testid="button-engagement-detail"
        aria-expanded={expanded}
      >
        {expanded ? HIDE_DETAIL : SHOW_DETAIL}
      </button>

      {expanded ? (
        <div className="mt-3 space-y-5" data-testid="engagement-detail">
          <section>
            <Label>{SCANS_SECTION}</Label>
            {scans === null ? (
              <p className="mt-2 text-[12px] text-muted-foreground">{SCANS_COULD_NOT_BE_READ}: {scansUnread ?? NO_REASON_GIVEN}</p>
            ) : scans.length === 0 ? (
              <p className="mt-2 text-[12px] text-muted-foreground">{noScans}</p>
            ) : (
              <ul className="mt-2">{scans.map((scan) => <ScanRow key={scan.uuid} scan={scan} />)}</ul>
            )}
          </section>
          <section>
            <Label>{DEPLOYMENTS_SECTION}</Label>
            {deployments === null ? (
              <p className="mt-2 text-[12px] text-muted-foreground" data-testid="text-deployments-unread">{DEPLOYMENTS_COULD_NOT_BE_READ}: {deploymentsUnread ?? NO_REASON_GIVEN}</p>
            ) : deployments.length === 0 ? (
              <p className="mt-2 text-[12px] text-muted-foreground" data-testid="text-no-deployments">{noDeployments}</p>
            ) : (
              <ul className="mt-2">{deployments.map((one) => <DeploymentRow key={one.uuid} deployment={one} />)}</ul>
            )}
          </section>
        </div>
      ) : null}
    </GlassCard>
  );
}

/** Why the record was not read, in the server's terms: its sign-in reason stands out from every other. */
function RecordUnread({ error }: { error: unknown }) {
  const needsSignIn = error instanceof ApiError && error.body?.reason === "backend_sign_in_required";
  return (
    <GlassCard hover={false} glow={false} data-testid="panel-record-unread">
      {needsSignIn ? (
        <p className="text-sm" data-testid="text-record-sign-in">{RECORD_NEEDS_SIGN_IN}</p>
      ) : (
        <p className="text-sm" data-testid="text-record-unread">{RECORD_COULD_NOT_BE_READ}: {errorMessage(error)}</p>
      )}
    </GlassCard>
  );
}

/** Whether a customer's recorded contract covers the engagement. It changes nothing of the engagement's own checks. */
function ContractOf({ id }: { id: number }) {
  const covers$ = loaded(useQuery<CoversAnswer>({ queryKey: ["/api/assurance/contracts/engagements"] }));
  const one = covers$.state === "ready" && covers$.data.served ? covers$.data.engagements[String(id)] : undefined;
  if (covers$.state === "loading" || (covers$.state === "ready" && one === undefined)) return null;
  return (
    <div className="sm:col-span-2" data-testid="engagement-contract">
      <dt className="athena-label">Customer's contract</dt>
      <dd className="mt-1 text-foreground">
        {one === undefined ? <span className="text-muted-foreground">Whether a contract covers it could not be read.</span> : (
          <>
            {one.says}{one.until !== null && ` It runs until ${dayWords(one.until)}.`}{one.named > 0 && !one.covered && ` Not named: ${one.not_named.join(", ")}.`}{" "}
            <Link href="/engagements/contracts" className="underline">Customers' contracts</Link>
          </>
        )}
      </dd>
    </div>
  );
}

export default function Engagements() {
  const say = useAthenaWords();
  const adoption = useRecordAdoption();
  const record = useQuery<RecordView>({ queryKey: ["/api/record/engagements"] });
  const now = Date.now();

  const view = record.data;
  const scansOf = (id: number): RecordScan[] | null => (view?.scans == null ? null : view.scans.filter((row) => row.engagement?.id === id));
  const deploymentsOf = (id: number): RecordDeployment[] | null =>
    (view?.deployments == null ? null : view.deployments.filter((one) => one.engagementId === id));
  const shownIds = new Set((view?.engagements ?? []).map((one) => one.id));
  const orphanScans = view?.scans == null ? [] : view.scans.filter((row) => row.engagement?.id == null || !shownIds.has(row.engagement.id));
  const linked = (view?.engagements ?? []).filter((one) => one.client !== null);
  const unlinked = (view?.engagements ?? []).filter((one) => one.client === null);
  const runningNow = view?.scans == null ? null : view.scans.filter((row) => row.status === "pending" && row.engineRunId !== null).length;

  // Rows of each list that could not be read: said beside every figure drawn from the rest.
  const unreadOf = (list: string): number => unreadableIn(view, list);
  const besideCount = (list: string): string | undefined => (unreadOf(list) > 0 ? moreUnread(unreadOf(list)) : undefined);
  // An answer that was no list at all: no count is drawn.
  const noDeploymentsList = view?.deployments == null || notAListIn(view, "deployments");
  const noScans = unreadOf("scans") > 0 ? NO_SCAN_THAT_COULD_BE_READ : NO_SCANS_RECORDED;
  const noDeployments = unreadOf("deployments") > 0 ? NO_DEPLOYMENT_THAT_COULD_BE_READ : NO_DEPLOYMENTS;

  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8" data-testid="page-engagements">
      <PageHeader
        title={ENGAGEMENTS_PAGE_TITLE}
        description={ENGAGEMENTS_PAGE_SUBTITLE}
      >
        <p className="mt-3 text-[12px] text-muted-foreground" data-testid="text-engagements-source">
          <span className="text-primary">{BACKEND_RECORD}.</span> {ENGAGEMENTS_PAGE_SOURCE}
        </p>
        <p className="mt-1 text-[12px] text-muted-foreground" data-testid="text-adoption-outcome">
          {adoption.state === "syncing"
            ? ADOPTION_SYNCING
            : adoption.state === "unread"
              ? `${ADOPTION_COULD_NOT_BE_READ}: ${adoption.message}`
              : adoption.throttled
                ? ADOPTION_RECENT
                : adoptionOutcomeLine(adoption)}
        </p>
      </PageHeader>
      <PageStrip at="/engagements" label="Engagements" />

      {record.isError ? (
        <RecordUnread error={record.error} />
      ) : view === undefined ? (
        <p className="text-sm text-muted-foreground" data-testid="text-record-reading">{RECORD_READING}</p>
      ) : (
        <>
          <UnreadableLists from={view} />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Engagements" value={view.engagements.length} icon={Handshake} sublabel={besideCount("engagements")} data-testid="stat-engagements" />
            <StatCard
              label={SCANS_SECTION}
              value={view.scans === null ? "—" : view.scans.length}
              icon={ListChecks}
              sublabel={view.scans === null ? `${SCANS_COULD_NOT_BE_READ}: ${view.scansUnread ?? NO_REASON_GIVEN}` : besideCount("scans")}
              data-testid="stat-record-scans"
            />
            <StatCard
              label={RUNNING_NOW_LABEL}
              value={runningNow === null ? "—" : runningNow}
              icon={Radar}
              sublabel={runningNow === null ? `${SCANS_COULD_NOT_BE_READ}: ${view.scansUnread ?? NO_REASON_GIVEN}` : [RUNNING_NOW_SUBLABEL, besideCount("scans")].filter(Boolean).join("; ")}
              data-testid="stat-record-running"
            />
            <StatCard
              label="Deployments"
              value={view.deployments === null || noDeploymentsList ? "—" : view.deployments.length}
              icon={Boxes}
              sublabel={noDeploymentsList ? `${DEPLOYMENTS_COULD_NOT_BE_READ}: ${view.deploymentsUnread ?? NO_REASON_GIVEN}` : besideCount("deployments")}
              data-testid="stat-record-deployments"
            />
          </div>

          {view.engagements.length === 0 ? (
            unreadOf("engagements") > 0 ? (
              <GlassCard data-testid="panel-no-engagements"><p className="text-sm text-muted-foreground">{NO_ENGAGEMENT_THAT_COULD_BE_READ}</p></GlassCard>
            ) : (
              <EmptyPage
                title="No engagement yet" testId="panel-no-engagements"
                action={<Button asChild><Link href="/clients">Go to the clients</Link></Button>}
                steps={[["Name one system", "one client is enough to begin"], ["Say what is allowed", "the hosts, and the window for testing"], ["Start the first scan", "its result stands here"]]}
              >
                {NO_ENGAGEMENTS} {say(WORDS.noEngagementYet)}
              </EmptyPage>
            )
          ) : null}

          {linked.length > 0 ? (
            <section className="space-y-4" data-testid="section-linked">
              <div className="flex items-center gap-3">
                <ClipboardList className="h-4 w-4 text-primary" />
                <h2 className="athena-label">{LINKED_SECTION}</h2>
              </div>
              {linked.map((one, index) => (
                <EngagementCard
                  key={one.id}
                  engagement={one}
                  scans={scansOf(one.id)}
                  scansUnread={view.scansUnread}
                  deployments={deploymentsOf(one.id)}
                  deploymentsUnread={view.deploymentsUnread}
                  noScans={noScans}
                  noDeployments={noDeployments}
                  open={index === 0}
                  now={now}
                />
              ))}
            </section>
          ) : null}

          {unlinked.length > 0 ? (
            <section className="space-y-4" data-testid="section-unlinked">
              <h2 className="athena-label" data-testid="text-unlinked-heading">{NOT_LINKED_TO_CLIENT}</h2>
              {unlinked.map((one) => (
                <EngagementCard
                  key={one.id}
                  engagement={one}
                  scans={scansOf(one.id)}
                  scansUnread={view.scansUnread}
                  deployments={deploymentsOf(one.id)}
                  deploymentsUnread={view.deploymentsUnread}
                  noScans={noScans}
                  noDeployments={noDeployments}
                  open={linked.length === 0}
                  now={now}
                />
              ))}
            </section>
          ) : null}

          {orphanScans.length > 0 ? (
            <GlassCard hover={false} data-testid="section-orphan-scans">
              <Label>{SCANS_UNDER_NO_ENGAGEMENT_SHOWN}</Label>
              <ul className="mt-2">{orphanScans.map((scan) => <ScanRow key={scan.uuid} scan={scan} />)}</ul>
            </GlassCard>
          ) : null}

          <p className="text-[11px] text-muted-foreground" data-testid="text-record-read-at">{readAtLine(when(view.readAt))}</p>
        </>
      )}
    </div>
  );
}
