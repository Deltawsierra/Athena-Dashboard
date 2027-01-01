/**
 * Overview, the start page. First three questions with their answers: is anything
 * stopped, what waits for a person, may this go live (lib/startAnswers.ts). Below
 * them the assurance program at a glance: five headline figures, then the
 * three readings a leader scans first -- overall posture, how findings are
 * arriving, and which environments carry the open ones -- over the working
 * lists (scan coverage, systems needing attention, recent scans, and the
 * top open issues).
 *
 * This page used to be drawn entirely from fixtures: 42 AI systems, a 62%
 * "Moderate Risk" ring, 87% compliance readiness, "Customer Support Agent 100%"
 * coverage, "Deployment approved: Fraud Detection" in the activity feed. None of
 * it came from anywhere and nothing on the page said so, so a customer read an
 * invented estate as their own.
 *
 * Now every figure is computed from a record, or the panel says it is not
 * measured and what would fill it:
 *
 * - systems, sites and scans       /api/clients, /api/sites, /api/tests
 * - open findings, the trend, the environment split, the top issues and
 *   which clients carry open critical/high findings
 *                                  /api/findings/summary: every client's
 *                                  lifecycle record (one row per issue, not per
 *                                  sighting) counted once on the server, for
 *                                  every client or not at all
 * - critical/high results of a site's latest completed scan that no finding
 *   stands behind (all of a scan a person recorded on the Tests screen; the
 *   shortfall of one that filed fewer than it reported)
 *                                  the same summary's `untrackedScan`: flagged
 *                                  in Systems Needing Attention, never added to
 *                                  the open totals and never cleared
 *
 * "Open" is open or acknowledged (in review); accepted risks and verified
 * fixes are not open, and every all-clear on this page says so.
 * - assurance decisions            /api/assurance/deployments
 * - what is stopped                /api/ai-control, /api/stop-list and the same
 *                                  deployments: read once as the page opens, never
 *                                  polled, and let go of when it is left
 * - what is new since the reader was last here
 *                                  /api/since-last-visit, once the stops above
 *                                  have answered (components/SinceLastVisit.tsx)
 * - overall risk score, compliance readiness, the review schedule
 *                                  nothing computes these, so they say so
 *
 * While a source is loading a figure reads "…", and when it failed it reads
 * "—" with the reason: a zero is a measurement, and an unknown is not one.
 *
 * The old fixture figures still exist, for prospect demos only, in
 * client/src/sample -- shown when the build turns sample mode on, with a banner
 * on the page and a label on every panel. See client/src/sample/mode.ts.
 */
import {
  Boxes,
  ScanLine,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  XCircle,
  ClipboardList,
  Radar,
  type LucideIcon,
} from "lucide-react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useContext, useMemo, type ReactNode } from "react";
import GlassCard from "@/components/GlassCard";
import SampleDataNotice from "@/components/SampleDataNotice";
import Later from "@/components/Later";
import { State } from "@/components/look/marks";
import DataTable, { type Column } from "@/components/table/DataTable";
import Watch from "@/components/watch/Watch";
import PageHeader from "@/components/PageHeader";
import StatCard, { type Accent } from "@/components/mythos/StatCard";
import {
  BACKEND_FINDINGS_COUNT_UNREAD, BACKEND_FINDINGS_LABEL, BACKEND_FINDINGS_UNREAD, ENGINE_LIST_UNREAD, ENGINE_LIVE_LABEL,
  ENGINE_NOT_CONFIGURED, OVERVIEW_RECORD_SOURCES, OVERVIEW_SOURCES, OWN_FINDINGS_LABEL, OWN_FINDINGS_SUBLABEL, OWN_FINDINGS_UNREAD,
  backendFindingsSublabel, engineLiveLine,
} from "@/lib/sourceLabels";
import SinceLastVisit from "@/components/SinceLastVisit";
import StartAnswers from "@/components/StartAnswers";
import { nothingStopped, startAnswers, type StartDeployment, type StartModel } from "@/lib/startAnswers";
import { TREND_SERIES } from "@/lib/trendSeries";
import { MOST_RINGS, readLastHours, verifiedRepairs, watchModel, type LastChange, type WatchModel, type WatchRow } from "@/lib/watch";
import { decisionSign } from "@/components/mythos/atoms";
import { ApiError } from "@/lib/queryClient";
import type { FindingRepair } from "@shared/repair-and-standing";
import { Delta, Label, SeverityPill, severityFrom, type Severity } from "@/components/mythos/atoms";
import { isSampleMode, overviewSample, SampleModeBanner, SamplePanelLabel } from "@/sample";
import { cn } from "@/lib/utils";
import { both, figure, loaded, notInHand, type Loaded } from "@/lib/loaded";
import { notKnownToEngine, whileRunsAreOpen } from "@/lib/engineRuns";
import Rate from "@/components/Rate";
import { AccountRole } from "@/hooks/use-changes-clients";
import { WeakenedOnTheFirstPage } from "@/pages/WeakenedGuards";
import { changesClients } from "@shared/roles";
import { useSomeUnread, useUnreadableRows } from "@/lib/unreadableReads";
import { useAthenaWords, useVoice } from "@/lib/athenaVoice";
import { readStopped } from "@/lib/stopped";
import { WORDS } from "@shared/athena-words";
import { NOT_A_LIST } from "@shared/unreadable-rows";
import type { RateCounts } from "@/lib/rate";
import { notKnownCount } from "@/lib/notKnownCopy";
import { untrackedResults, type FindingsSummary, type UntrackedScan } from "@shared/findings-summary";
import { readScan } from "@shared/latest-scans";
import { ENDED_BY_ATHENA, endedByAthena } from "@shared/scan-coverage";

/* ---- the page's model: what every panel renders, live or sample ------- */

/** A panel's rows, or the one sentence it shows instead of rows. */
export type PanelRows<T> = { rows: T[] } | { note: string };

export interface OverviewMetric {
  key: string;
  label: string;
  value: string | number;
  sublabel?: string;
  icon: LucideIcon;
  accent?: Accent;
  delta?: { value: string; direction: "up" | "down"; good?: boolean; note?: string };
}

export interface TrendRow {
  m: string;
  critical: number;
  high: number;
  medium: number;
  low: number;
  /** Findings with no severity recorded that month: counted, not drawn, and said beneath the chart. */
  unrated?: number;
}

export interface OverviewModel {
  /** What is stopped, and what waits on the other records. */
  start: StartModel;
  /** The rings and what waits for a person, or why there is nothing to draw. */
  watch: WatchModel | { note: string; waits: string };
  /** The sentence under the title: how many deployments, and as of when. */
  lead: string;
  /** What is new since the last visit: whether it may be asked for yet, and whether its words are plain whatever was chosen. Absent from the sample model. */
  since?: { ask: boolean; plain: boolean };
  /** Whether the kill switch is known to be engaged: the scenery then has no colour. */
  held: boolean;
  metrics: OverviewMetric[];
  /** A scored posture, or why there is no score. */
  posture: { pct: number; label: string; summary: string } | { note: string };
  postureFigures: { value: string | number; label: string }[];
  trend: PanelRows<TrendRow>;
  environments: PanelRows<{ env: string; value: number; tone: string }>;
  coverage: PanelRows<{ name: string; pct: number | null; rate: RateCounts | null; detail?: string }>;
  /** How many clients the coverage list shows of how many, and how many have no scan. */
  coverageNote?: string;
  attention: PanelRows<{ name: string; note: string; sev: Severity | null; ago: string | null }>;
  activity: PanelRows<{ icon: LucideIcon; tone: string; text: string; meta: string; ago: string | null }>;
  issues: PanelRows<{ t: string; sev: Severity; meta?: string }>;
  /**
   * Three populations by source (lib/sourceLabels.ts, decision 1): the findings
   * in the Athena-Backend record (its deployments' counts), this dashboard's own
   * ledger (open findings), and the engine's live runs. Each its own figure,
   * never one sum. Absent from the sample model.
   */
  record?: { backendFindings: OverviewMetric; ownFindings: OverviewMetric; engineLive: OverviewMetric };
}

/** Loaded when the trend is first drawn. */
const trendChart = () => import("@/components/charts/TrendChart");

/* ---- the live model ---------------------------------------------------- */

interface ApiClient { id: string; name: string }
interface ApiSite { id: string; clientId: string; environment: string }
interface ApiTest {
  id: string; clientId: string; siteId: string | null; testType: string; status: string; severity?: string | null;
  startedAt: string; completedAt: string | null; vulnerabilitiesFound: number;
  criticalCount: number; highCount: number; mediumCount: number; lowCount: number; findings?: unknown;
}
interface ApiDeployment { uuid: string; name?: string; environment?: string; decision: string | null; decisionLabel?: string; findingCount?: number }
/** The engine's list of live runs (GET /api/engine/runs): read from the engine, or said to be unread. */
interface EngineRuns { runs: Array<{ state?: string | null }>; configured: boolean }

/** A test the engine (or a person) has not finished with. */
const IN_FLIGHT = new Set(["pending", "queued", "running", "in-progress"]);

/**
 * Whether the engine does not know a test's run (lib/engineRuns.ts
 * notKnownToEngine): recorded so by a person, or read so while it may still be
 * running. Such a test is not counted in progress; it is its own figure.
 */
const notKnown = (test: ApiTest): boolean => notKnownToEngine({ findings: test.findings, status: test.status });
/** Whether a client has a completed scan on record. */
const hasCompletedScan = (client: ApiClient, tests: ApiTest[]): boolean => tests.some((t) => t.clientId === client.id && t.status === "completed");
const SEV_ORDER: Severity[] = ["critical", "high", "medium", "low", "unrated", "info"];
/** How many clients the coverage panel lists. */
const COVERAGE_ROWS = 6;

/** What a panel says when its source is not in hand. */
function pending<T>(source: Loaded<unknown>, what: string): PanelRows<T> {
  return { note: notInHand(source, what) };
}

function rowsOr<T>(rows: T[], empty: string): PanelRows<T> {
  return rows.length > 0 ? { rows } : { note: empty };
}

/** A severity as the pills read it (any case, trimmed); "unrated" -- "Not rated" -- when it has none, never info. */
function normSev(value: string | null): Severity {
  return severityFrom(value);
}

function humanize(value: string | undefined): string {
  if (typeof value !== "string") return "Not said";
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "3h ago", or the date once it is a month old; null when there is no time. */
function ago(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  const minutes = Math.round(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(at).toLocaleDateString();
}

/**
 * The trend rows the chart draws, from the summary's months ("2026-03" ->
 * "Mar 26"). The server counts each finding into its own severity by the UTC
 * month it was first seen, zero-fills the months between, and keeps the
 * latest twelve; this only labels them.
 */
export function trendFromSummary(months: FindingsSummary["byMonth"]): TrendRow[] {
  // A row that names no month has no place on the line.
  return months.filter((one) => typeof one?.month === "string").map(({ month, critical, high, medium, low, unrated }) => {
    const [year, mon] = month.split("-").map(Number);
    const m = new Date(Date.UTC(year, mon - 1, 1)).toLocaleString("en-US", {
      month: "short", year: "2-digit", timeZone: "UTC",
    });
    return { m, critical, high, medium, low, ...(unrated ? { unrated } : {}) };
  });
}

/**
 * "latest completed scan reported 3 critical / 5 high that are not tracked as
 * findings" -- the scans' own results no finding stands behind, not their
 * whole counts: a scan that filed some of them is flagged for the rest. A scan
 * rated critical or high with nothing counted there, and results nobody rated,
 * are said as what they are (shared/findings-summary.ts untrackedResults).
 */
export function untrackedNote(scan: UntrackedScan): string {
  const scans = scan.scans ?? 1;
  // One latest completed scan per site (a test recorded against the client
  // alone counts as one more), so several can stand at once.
  const which = scans > 1 ? `${scans} latest completed scans (one per site)` : "latest completed scan";
  return `${which} reported ${untrackedResults(scan)}`;
}

/**
 * The clients with critical or high results of a site's latest completed scan
 * that no finding row stands behind. Every sentence on this page that sounds
 * like an all-clear is about tracked findings only, and says so; this is what
 * it adds while such results stand.
 */
function untrackedCaveat(summary: FindingsSummary): string {
  const flagged = summary.byClient.filter((one) => one.untrackedScan);
  const n = flagged.length;
  if (n === 0) return "";
  const unrated = flagged.some((one) => (one.untrackedScan?.unrated ?? 0) > 0);
  return ` ${n === 1 ? "1 client has" : `${n} clients have`} critical or high results${unrated ? ", or results with no severity recorded," : ""} from a latest completed scan that are not tracked as findings; see Systems Needing Attention.`;
}

/** What a completed test's record says it found, for the Recent Activity list. */
function recentMeta(test: ApiTest): string {
  const read = readScan(test);
  if (read.countsNotRecorded) return "counts not recorded";
  if (read.total === 0 && read.ratedNotCounted) return `rated ${read.ratedNotCounted}, no count recorded`;
  return `${plural(read.total, "finding")} reported`;
}

/** A finding of Athena-Backend's record, as far as this page reads it. */
interface BackendFinding { deploymentUuid: string | null; repair?: FindingRepair | null; severity?: string; remediationState?: string }

/**
 * Whether it is known that no critical finding is open, on this dashboard's record, among the results no finding stands
 * behind, and on Athena-Backend's. False where one of them is not known: for the greeting alone (shared/athena-words.ts).
 */
function noneCritical(summary: Loaded<FindingsSummary>, deployments: Loaded<ApiDeployment[]>, atBackend: BackendFinding[] | null): boolean {
  if (summary.state !== "ready" || deployments.state !== "ready" || summary.data.open.critical !== 0) return false;
  if (summary.data.byClient.some((one) => one.untrackedScan && (one.untrackedScan.critical > 0 || (one.untrackedScan.ratedNotCounted ?? 0) > 0))) return false;
  if (deployments.data.every((one) => one.findingCount === 0)) return true;
  return atBackend !== null && !atBackend.some((one) => severityFrom(one.severity) === "critical" && one.remediationState !== "resolved" && one.remediationState !== "wont_fix");
}

/** What one deployment's decision history says of its last change. */
interface HistoryPage { transitions?: Array<{ toDecision: string | null; createdAt: string | null }> }
/** The deployments the drawing may hold, those that need somebody first: only their histories are asked for. */
const URGENT = { bad: 0, held: 1, look: 2, unk: 3, ok: 4 } as const;

/**
 * The watch: the last hours where Athena-Backend keeps them, and each decision's last change where it does not.
 * All of it is asked for only once the deployments are in hand, so nothing here is ahead of what is stopped; and it
 * is let go of when the page is left, like every read of it.
 */
function useWatch(deployments: Loaded<ApiDeployment[]>, readAt: number, someUnread: boolean): OverviewModel["watch"] {
  const listed: StartDeployment[] = deployments.state === "ready" ? deployments.data : [];
  const any = listed.length > 0;
  const hours = useQuery<unknown>({ queryKey: ["/api/assurance/last-hours", { hours: 24 }], enabled: any });
  const lastHours = useMemo(() => (hours.data === undefined ? null : readLastHours(hours.data)), [hours.data]);
  const without = any && (hours.isError || (hours.data !== undefined && lastHours === null));
  const drawn = without ? [...listed].sort((a, b) => URGENT[decisionSign(a.decision)] - URGENT[decisionSign(b.decision)]).slice(0, MOST_RINGS).filter((one) => one.decision !== null) : [];
  const histories = useQueries({
    queries: drawn.map((one) => ({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(one.uuid)}/decision-history`] })),
  });
  // The shoot of a repair that was verified: only a system that is ready now can carry one.
  const findings = useQuery<BackendFinding[]>({
    queryKey: ["/api/assurance/findings"], enabled: listed.some((one) => one.decision === "ready" || one.decision === "ready_restricted"),
  });
  if (deployments.state === "loading") return { note: "Reading the release decisions…", waits: "…" };
  if (deployments.state === "error") return { note: `The release decisions could not be read, so no ring is drawn: ${deployments.message}`, waits: "?" };
  if (!any) return { note: someUnread ? "No deployment could be read, so no decision is shown." : "Athena-Backend lists no deployment for you, so there is no decision to show. A ring stands here for each one it lists.", waits: someUnread ? "?" : "0" };
  const lastChange = (uuid: string): LastChange => {
    const n = drawn.findIndex((one) => one.uuid === uuid);
    if (n < 0) return without ? "not asked" : undefined;
    if (histories[n].data === undefined) return histories[n].isError ? null : undefined;
    const last = (histories[n].data as HistoryPage).transitions?.[0];
    return last ? { at: last.createdAt, to: last.toDecision } : null;
  };
  const model = watchModel({
    deployments: listed, now: readAt, lastHours, lastChange,
    repaired: Array.isArray(findings.data) ? verifiedRepairs(findings.data, readAt) : new Map(),
  });
  const notKept = hours.error instanceof ApiError && hours.error.status === 404;
  return {
    ...model,
    notes: [
      ...(without ? [
        "A ring shows the last change and when it came. Dotted means nobody can say whether it was watched: " +
          (notKept ? "when somebody was watching is not recorded on this Athena-Backend." : `when somebody was watching could not be read${hours.isError ? ` (${hours.error.message})` : ""}.`),
      ] : []),
      ...model.notes,
      `Read at ${new Date(readAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.`,
      ...(someUnread ? ["Some deployments could not be read, and are not drawn."] : []),
    ],
  };
}

function useLiveOverview(): OverviewModel {
  // What is stopped is asked first, and anew each time the page opens: an answer from before a press would say the opposite.
  const killSwitch = loaded(useQuery<unknown>({ queryKey: ["/api/ai-control"], staleTime: 0 }));
  const stopList = loaded(useQuery<unknown>({ queryKey: ["/api/stop-list"], staleTime: 0 }));
  const clients = loaded(useQuery<ApiClient[]>({ queryKey: ["/api/clients"] }));
  const sites = loaded(useQuery<ApiSite[]>({ queryKey: ["/api/sites"] }));
  const tests = loaded(useQuery<ApiTest[]>({ queryKey: ["/api/tests"], refetchInterval: whileRunsAreOpen }));
  const deploymentsRead = useQuery<ApiDeployment[]>({ queryKey: ["/api/assurance/deployments"] });
  const deployments = loaded(deploymentsRead);
  // A deployment that could not be read is in neither figure drawn from the list: each says so.
  const someUnread = useSomeUnread(["/api/assurance/deployments"]);
  const watch = useWatch(deployments, deploymentsRead.dataUpdatedAt, someUnread);
  const unreadRows = Object.values(useUnreadableRows(["/api/assurance/deployments"]) ?? {});
  const { speaks } = useVoice(), say = useAthenaWords();
  // For the greeting alone: whether a critical one is open on Athena-Backend's record, where it has findings.
  const backendRead = loaded(useQuery<BackendFinding[]>({
    queryKey: ["/api/assurance/findings"], enabled: speaks !== "plain" && deployments.state === "ready" && deployments.data.some((one) => one.findingCount !== 0),
  }));
  const backendUnread = useSomeUnread(["/api/assurance/findings"]);
  // What the line under the bar read last (components/HeldLine.tsx): nothing is asked for here.
  const underTheBar = readStopped(useQuery<unknown>({ queryKey: ["/api/stopped"], enabled: false }).data);
  const uncounted = someUnread ? " · some deployments could not be read, and are not counted" : "";
  // Every client's findings, counted once on the server. It answers for every
  // client or errors -- a total over whichever clients happened to read cleanly
  // would be wrong and look right -- so there is no partial total to guard
  // against here. One request, however many clients there are.
  const summary = loaded(useQuery<FindingsSummary>({ queryKey: ["/api/findings/summary"] }));
  // The engine's live runs, read from the engine itself: a third population, never summed with either record.
  const engineRuns = loaded(useQuery<EngineRuns>({ queryKey: ["/api/engine/runs"] }));

  const metrics: OverviewMetric[] = [
    {
      key: "systems",
      label: "Systems Registered",
      value: figure(clients, (list) => list.length),
      sublabel: sites.state === "ready" ? `${plural(sites.data.length, "site")} on record` : "Clients on record",
      icon: Boxes,
    },
    {
      key: "scans",
      label: "Scans In Progress",
      // A scan the engine does not know is not counted in progress: its own figure, beside the scans on record, never summed.
      value: figure(tests, (list) => list.filter((t) => IN_FLIGHT.has(t.status) && !notKnown(t)).length),
      sublabel: tests.state === "ready"
        ? `${plural(tests.data.length, "scan")} on record` +
          (tests.data.some(notKnown) ? ` · ${notKnownCount(tests.data.filter(notKnown).length)}` : "")
        : "Pending, queued or running",
      icon: ScanLine,
    },
    {
      key: "findings",
      label: "Open Findings",
      value: figure(summary, (s) => s.open.total),
      sublabel:
        summary.state === "ready"
          ? `${summary.data.open.critical} critical · ${summary.data.open.high} high` +
            (summary.data.byClient.some((one) => one.untrackedScan)
              ? ` · ${plural(summary.data.byClient.filter((one) => one.untrackedScan).length, "untracked scan result")} not counted`
              : "")
          : summary.state === "error" ? "Could not load findings" : "Across every engagement",
      icon: AlertTriangle,
      accent: "high",
    },
    {
      key: "decisions",
      label: "Assurance Decisions",
      value: figure(deployments, (list) => list.filter((d) => d.decision !== null).length),
      sublabel:
        deployments.state === "ready"
          ? `of ${plural(deployments.data.length, "deployment")} · ${deployments.data.filter((d) => d.decision === "ready").length} ready${uncounted}`
          : deployments.state === "error" ? "Assurance control plane not reachable" : "Deployments with a decision",
      icon: CheckCircle2,
    },
    {
      key: "readiness",
      label: "Compliance Readiness",
      value: "—",
      // Nothing computes a readiness score. The Compliance page reports which
      // ASVS requirements the scans tested, which is a different, real thing.
      sublabel: "Not measured: no readiness score is computed",
      icon: ShieldCheck,
    },
  ];

  // The record tiles: a figure only from a source in hand, and each from its own.
  const backendFindings: OverviewMetric = (() => {
    if (deployments.state !== "ready") {
      return { key: "backend-findings", label: BACKEND_FINDINGS_LABEL, value: figure(deployments, () => 0), sublabel: deployments.state === "error" ? `${BACKEND_FINDINGS_UNREAD}: ${deployments.message}` : BACKEND_FINDINGS_UNREAD, icon: ClipboardList };
    }
    const counted = deployments.data.every((one) => typeof one.findingCount === "number");
    return {
      key: "backend-findings", label: BACKEND_FINDINGS_LABEL,
      value: counted ? deployments.data.reduce((sum, one) => sum + (one.findingCount as number), 0) : "—",
      sublabel: (counted ? backendFindingsSublabel(deployments.data.length) : BACKEND_FINDINGS_COUNT_UNREAD) + uncounted,
      icon: ClipboardList,
    };
  })();
  const ownFindings: OverviewMetric = {
    key: "own-findings", label: OWN_FINDINGS_LABEL, value: figure(summary, (s) => s.open.total),
    sublabel: summary.state === "error" ? `${OWN_FINDINGS_UNREAD}: ${summary.message}` : OWN_FINDINGS_SUBLABEL, icon: AlertTriangle, accent: "high",
  };
  const engineLive: OverviewMetric = (() => {
    if (engineRuns.state !== "ready") {
      return { key: "engine-live", label: ENGINE_LIVE_LABEL, value: figure(engineRuns, () => 0), sublabel: engineRuns.state === "error" ? `${ENGINE_LIST_UNREAD}: ${engineRuns.message}` : ENGINE_LIST_UNREAD, icon: Radar };
    }
    if (!engineRuns.data.configured) return { key: "engine-live", label: ENGINE_LIVE_LABEL, value: "—", sublabel: ENGINE_NOT_CONFIGURED, icon: Radar };
    const runs = engineRuns.data.runs;
    const running = runs.filter((one) => one.state === "running").length;
    const aborting = runs.filter((one) => one.state === "aborting").length;
    return { key: "engine-live", label: ENGINE_LIVE_LABEL, value: runs.length, sublabel: engineLiveLine(running, aborting, runs.length - running - aborting), icon: Radar };
  })();

  const environments: OverviewModel["environments"] = (() => {
    if (summary.state !== "ready") return pending(summary, "findings by environment");
    const rows = summary.data.byEnvironment.map(({ environment, open }) => ({
      env: environment ? humanize(environment) : "No site recorded",
      value: open,
      tone: "hsl(var(--trail))",
    }));
    return rowsOr(
      rows,
      "No open tracked findings to place. This fills in from the sites open findings are recorded on." +
        untrackedCaveat(summary.data),
    );
  })();

  // Least covered first, so a cut at six rows drops the best-covered clients,
  // never the ones with no scan -- and the panel says how many it left out.
  let coverageNote: string | undefined;
  const coverage: OverviewModel["coverage"] = (() => {
    const src = both(both(clients, sites), tests);
    if (src.state !== "ready") return pending(src, "scan coverage");
    const [[clientData, siteList], testList] = src.data;
    const rows = clientData.map((client) => {
      const own = siteList.filter((site) => site.clientId === client.id);
      const scanned = own.filter((site) =>
        testList.some((t) => t.siteId === site.id && t.status === "completed"),
      ).length;
      return own.length === 0
        ? { name: client.name, pct: null, rate: null, detail: "No sites registered" }
        : {
            name: client.name,
            // For the order and the bar only; the figure is drawn by Rate, with its counts.
            pct: (scanned / own.length) * 100,
            // Unknown: a site with no completed scan whose scan the engine does not know, so whether it ran is not known.
            rate: {
              numerator: scanned,
              denominator: own.length,
              unknown: own.filter((site) =>
                !testList.some((t) => t.siteId === site.id && t.status === "completed")
                && testList.some((t) => t.siteId === site.id && notKnownToEngine({ findings: t.findings, status: t.status })),
              ).length,
            },
            detail: `${scanned} of ${plural(own.length, "site")} scanned`,
          };
    });
    rows.sort((a, b) => (a.pct ?? -1) - (b.pct ?? -1));
    const unscanned = clientData.filter((client) => !hasCompletedScan(client, testList)).length;
    if (clientData.length > 0) {
      const shown = Math.min(COVERAGE_ROWS, clientData.length);
      coverageNote = [
        shown < clientData.length
          ? `Showing ${shown} of ${plural(clientData.length, "client")}, least covered first.`
          : `All ${plural(clientData.length, "client")}, least covered first.`,
        unscanned === 0
          ? "Every client has a completed scan."
          : `${unscanned} of ${clientData.length} ${unscanned === 1 ? "has" : "have"} no completed scan.`,
      ].join(" ");
    }
    return rowsOr(
      rows.slice(0, COVERAGE_ROWS),
      "No clients registered yet. Add a client and its sites; each row then shows how many of its sites have a completed scan.",
    );
  })();

  const attention: OverviewModel["attention"] = (() => {
    const src = both(both(clients, summary), tests);
    if (src.state !== "ready") return pending(src, "systems needing attention");
    const [[clientData, counted], testList] = src.data;
    const byClient = new Map(counted.byClient.map((one) => [one.clientId, one]));
    const flagged: Array<{ rank: number; row: { name: string; note: string; sev: Severity | null; ago: string | null } }> = [];
    for (const client of clientData) {
      const own = byClient.get(client.id);
      const tracked = own ? own.critical + own.high : 0;
      // A scan's reported counts that no finding stands behind: a person's
      // record of a pentest, say. Nothing tracks whether those were fixed, so
      // the client is flagged with them rather than cleared.
      // A scan rated critical or high with nothing counted there, or results
      // nobody rated, are flagged too: none of them is on record as tracked.
      const untracked = own?.untrackedScan ?? null;
      const reported = untracked ? untracked.critical + untracked.high : 0;
      const unknown = untracked ? (untracked.ratedNotCounted ?? 0) + (untracked.unrated ?? 0) : 0;
      if (own && (tracked > 0 || reported > 0 || unknown > 0)) {
        const notes = [
          tracked > 0 ? plural(tracked, "open critical/high finding") : null,
          untracked && reported + unknown > 0 ? untrackedNote(untracked) : null,
        ].filter((note): note is string => note !== null);
        const note = notes.join(" · ");
        const times = [own.latestSeriousSeenAt, untracked?.completedAt ?? null]
          .filter((at): at is string => Boolean(at))
          .sort();
        flagged.push({
          rank: tracked + reported + unknown,
          row: {
            name: client.name,
            note: note.charAt(0).toUpperCase() + note.slice(1),
            // No pill for results nobody rated: they are not known to be high.
            sev: own.critical > 0 || (untracked?.critical ?? 0) > 0 ? "critical"
              : own.high > 0 || (untracked?.high ?? 0) > 0 ? "high" : null,
            ago: ago(times[times.length - 1] ?? null),
          },
        });
      } else if (!hasCompletedScan(client, testList)) {
        flagged.push({ rank: 0, row: { name: client.name, note: "No completed scan on record", sev: null, ago: null } });
      } else if (!own) {
        // Registered since the summary was counted: its findings are unknown
        // here, which is not the same as none.
        flagged.push({ rank: 0, row: { name: client.name, note: "Not in the findings summary yet: its findings are not counted", sev: null, ago: null } });
      }
    }
    flagged.sort((a, b) => b.rank - a.rank);
    // Only when neither source reports anything, and saying what it covers:
    // tracked findings, and what each client's latest completed scan reported.
    // Exactly what it covers: tracked findings open or in review, the results
    // of each site's latest completed scan, and completed scans. It does not
    // say those scans reported nothing -- a scan whose critical was filed and
    // later accepted or not reported again reported one -- only that nothing they
    // reported at critical or high is without a finding.
    return rowsOr(
      flagged.slice(0, 5).map((one) => one.row),
      clientData.length === 0
        ? "No clients registered yet."
        : "Nothing flagged: no client has an open or in-review critical or high finding, every critical or high result of each site's latest completed scan is tracked as a finding, and every client has a completed scan. Accepted risks, and findings that a retest did not report again, are not counted as open.",
    );
  })();

  const activity: OverviewModel["activity"] = (() => {
    if (tests.state !== "ready") return pending(tests, "recent scans");
    const nameOf = new Map((clients.state === "ready" ? clients.data : []).map((client) => [client.id, client.name]));
    const when = (t: ApiTest) => new Date(t.completedAt || t.startedAt).getTime();
    const rows = tests.data
      .slice()
      .sort((a, b) => when(b) - when(a))
      .slice(0, 5)
      .map((t) => {
        const done = t.status === "completed";
        const failed = t.status === "failed" || t.status === "aborted";
        return {
          icon: done ? CheckCircle2 : failed ? XCircle : ScanLine,
          tone: done ? "text-emerald-400" : failed ? "text-sev-high" : "text-primary",
          text: `${endedByAthena(t) ? ENDED_BY_ATHENA : humanize(t.status)}: ${humanize(t.testType)}`,
          // From the whole record, and never a 0 nobody recorded: a total left
          // at 0 beside "Critical Count: 2" said "0 findings reported", and so
          // did one left at 0 beside "Severity: Critical".
          meta: [nameOf.get(t.clientId) ?? "Unknown client", !done ? null : recentMeta(t)]
            .filter(Boolean)
            .join(" · "),
          ago: ago(t.completedAt || t.startedAt),
        };
      });
    return rowsOr(rows, "No scans recorded yet. Scans started from Athena appear here as they run.");
  })();

  const issues: OverviewModel["issues"] = (() => {
    if (summary.state !== "ready") return pending(summary, "open findings");
    const rows = summary.data.topOpen.map((f) => ({
      t: f.message || humanize(f.type),
      sev: normSev(f.severity),
      meta: f.clientName || undefined,
    }));
    return rowsOr(rows, "No open tracked findings on record." + untrackedCaveat(summary.data));
  })();

  const noStop = nothingStopped({ killSwitch, stopList, deployments }) && underTheBar?.killSwitch.state !== "engaged" && (underTheBar?.achilles ?? []).length === 0;
  const noCritical = noneCritical(summary, deployments, backendRead.state === "ready" && !backendUnread && Array.isArray(backendRead.data) ? backendRead.data : null);

  return {
    watch,
    since: { ask: killSwitch.state !== "loading" && stopList.state !== "loading", plain: !noStop || !noCritical },
    lead: say(WORDS.greeting, {
      hour: new Date().getHours(),
      systems: deployments.state === "ready" ? deployments.data.length : null,
      needPerson: "rows" in watch ? watch.waitsKnown : null,
      unread: unreadRows.includes(NOT_A_LIST) ? null : unreadRows.reduce<number>((sum, one) => sum + Number(one), 0),
      unchecked: clients.state === "ready" && tests.state === "ready" ? clients.data.filter((client) => !hasCompletedScan(client, tests.data)).length : null,
      nothingStopped: noStop,
      noneCritical: noCritical,
    }),
    held: killSwitch.state === "ready" && (killSwitch.data as { killSwitchEnabled?: unknown } | null)?.killSwitchEnabled === true,
    start: startAnswers({ killSwitch, stopList, deployments, someUnread, summary, caveat: untrackedCaveat }),
    record: { backendFindings, ownFindings, engineLive },
    metrics,
    posture: {
      note:
        "Not scored. Athena does not compute an overall risk score, so none is shown. " +
        "The open findings below are the tracked findings on record; the Risks page lists each one." +
        (summary.state === "ready" ? untrackedCaveat(summary.data) : ""),
    },
    postureFigures: [
      { value: figure(summary, (s) => s.open.total), label: "Open Findings" },
      { value: figure(summary, (s) => s.open.critical), label: "Critical" },
      { value: figure(summary, (s) => s.open.high), label: "High" },
    ],
    trend:
      summary.state === "ready"
        ? rowsOr(
            trendFromSummary(summary.data.byMonth),
            "No tracked findings recorded yet. The trend fills in as scans record findings, by the month each was first seen." +
              untrackedCaveat(summary.data),
          )
        : pending(summary, "the findings trend"),
    environments,
    coverage,
    coverageNote,
    attention,
    activity,
    issues,
  };
}

/* ---- rendering ---------------------------------------------------------- */

function Panel({
  id,
  title,
  caption,
  link,
  sample,
  children,
}: {
  id: string;
  title: string;
  caption?: string;
  link?: { href: string; label: string };
  sample: boolean;
  children: ReactNode;
}) {
  return (
    <GlassCard hover={false} data-testid={`overview-panel-${id}`}>
      {sample && <SamplePanelLabel className="mb-3" />}
      <div className="flex items-center justify-between gap-3">
        <Label>{title}</Label>
        {link && (
          <Link href={link.href} className="flex shrink-0 items-center gap-1 text-[12px] text-primary hover:underline">
            {link.label} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
      {caption && <p className="mt-1 text-[11px] text-muted-foreground">{caption}</p>}
      {children}
    </GlassCard>
  );
}

/** One figure without a box: its name, its value, and what it counts. */
function Figure({ metric, testId, tag }: { metric: OverviewMetric; testId: string; tag?: ReactNode }) {
  return (
    <div data-testid={testId}>
      {tag && <div className="mb-2">{tag}</div>}
      <h3 className="text-[13px] font-medium leading-[18px] text-muted-foreground">{metric.label}</h3>
      <p className="flex flex-wrap items-baseline gap-x-2"><span className="athena-figure text-[28px] font-medium leading-10">{metric.value}</span>{metric.delta && <Delta {...metric.delta} />}</p>
      {metric.sublabel && <p className="break-words text-[13px] leading-[18px] text-muted-foreground">{metric.sublabel}</p>}
    </div>
  );
}

const deploymentKey = (row: WatchRow) => row.uuid;
const DEPLOYMENT_FIND = { label: "Find a deployment", text: (row: WatchRow) => `${row.name} ${row.environment} ${row.words}` };
const DEPLOYMENT_SHOWS = [
  { key: "asks", label: "Asks for something", fits: (row: WatchRow) => row.kind === "bad" || row.kind === "look" || row.kind === "held" },
  { key: "ready", label: "Ready", fits: (row: WatchRow) => row.kind === "ok" },
  { key: "unknown", label: "No decision", fits: (row: WatchRow) => row.kind === "unk" },
];
const DEPLOYMENT_COLUMNS: Array<Column<WatchRow>> = [
  { id: "name", head: "Deployment", value: (row) => row.name, cell: (row) => <Link href={`/authority/release?deployment=${encodeURIComponent(row.uuid)}`} className="font-medium hover:underline">{row.name}</Link> },
  { id: "environment", head: "Environment", value: (row) => row.environment, cell: (row) => row.environment || <span className="text-muted-foreground">not said</span>, less: true },
  { id: "decision", head: "Decision", value: (row) => row.words, cell: (row) => <State kind={row.kind}>{row.words}</State> },
  { id: "since", head: "Since", value: (row) => (row.since === null ? "not known" : -row.since), text: (row) => row.sinceFull ?? row.sinceWords, cell: (row) => <span className="text-muted-foreground">{row.sinceFull ?? row.sinceWords}</span>, less: true },
];

function Note({ text }: { text: string }) {
  return <p className="mt-4 text-[12px] leading-relaxed text-muted-foreground">{text}</p>;
}

function RiskRing({ pct, label }: { pct: number; label: string }) {
  const size = 150;
  const stroke = 12;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--track) / 0.35)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="hsl(var(--sev-medium))"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${pct * c} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
        <span className="text-[15px] font-medium text-foreground">{label}</span>
      </div>
    </div>
  );
}

export function OverviewView({ model, sample }: { model: OverviewModel; sample: boolean }) {
  const tag = sample ? <SamplePanelLabel /> : undefined;
  const watched = "rows" in model.watch ? model.watch : null;
  return (
    <>
      <div className="scene" data-held={model.held || undefined} aria-hidden="true" />
      <div className="mx-auto max-w-[1240px] px-4 pb-14 pt-[104px] min-[900px]:pt-6 md:px-8">
        <PageHeader title="Overview" description={model.lead} className="min-[900px]:max-w-[60%]" />
        {model.since && <SinceLastVisit {...model.since} />}
        {sample ? <SampleModeBanner />
          // Rows the installer wrote are real rows, so they are counted -- and
          // this says how many there are, with the means to remove them.
          : <SampleDataNotice counts={["clients", "sites", "tests", "findings"]} className="mt-5" />}
        {!sample && <WeakenedForWhoMayLook />}
        <Watch model={model.watch} tag={tag} />
        <StartAnswers stopped={model.start.stopped} waiting={model.start.waiting} tag={tag} />

        {/* In numbers. */}
        <section className="figures" aria-label="In numbers">
          {model.metrics.map((m) => <Figure key={m.key} testId={`overview-metric-${m.key}`} metric={m} tag={tag} />)}
        </section>
      {/* Which record each counting tile counts (lib/sourceLabels.ts): scans
          this dashboard dispatched itself, and the backend's assessments, are
          two populations, labelled by source and not reconciled here. */}
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground" data-testid="text-overview-sources">
        {OVERVIEW_SOURCES}
      </p>

      {/* The record by source (lib/sourceLabels.ts, decision 1): the backend's
          findings, this dashboard's own ledger and the engine's live runs are
          three populations. Each tile is its own figure; nothing adds them. */}
      {model.record && (
        <>
          <div className="figures mt-5" data-of="3" data-testid="overview-record-tiles">
            {[model.record.backendFindings, model.record.ownFindings, model.record.engineLive].map((m) => (
              <Figure key={m.key} testId={`overview-record-${m.key}`} metric={m} tag={tag} />
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground" data-testid="text-overview-record-sources">
            {OVERVIEW_RECORD_SOURCES}
          </p>
        </>
      )}

      {watched !== null && watched.rest.length > 0 && (
        <section id="all-deployments" className="mt-10 scroll-mt-20">
          <h2 className="section-title">All deployments</h2>
          <DataTable id="deployments" caption="All deployments and their release decisions" columns={DEPLOYMENT_COLUMNS} rows={[...watched.rows, ...watched.rest]}
            keyOf={deploymentKey} find={DEPLOYMENT_FIND} shows={DEPLOYMENT_SHOWS} />
        </section>
      )}

      {/* posture / trend / env */}
      <div className="mt-8 grid grid-cols-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)_300px] min-[1440px]:grid-cols-[360px_minmax(0,1fr)_360px]">
        <Panel id="posture" title="Overall Risk Posture" sample={sample}>
          {"pct" in model.posture ? (
            <>
              <div className="mt-4">
                <div className="mx-auto w-[180px]">
                  <RiskRing pct={model.posture.pct} label={model.posture.label} />
                </div>
              </div>
              <p className="mt-4 text-center text-[12px] leading-relaxed text-muted-foreground">{model.posture.summary}</p>
            </>
          ) : (
            <Note text={model.posture.note} />
          )}
          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-border/40 pt-4 text-center">
            {model.postureFigures.map((x) => (
              <div key={x.label}>
                <p className="athena-figure text-xl font-semibold text-foreground">{x.value}</p>
                <p className="mt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{x.label}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          id="trend"
          title="Findings Trend"
          caption="New findings by the month they were first recorded, critical to low."
          sample={sample}
        >
          {"rows" in model.trend ? (
            <>
              <div className="mt-3 flex flex-wrap gap-3">
                {TREND_SERIES.map((s) => (
                  <span key={s.key} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <svg viewBox="0 0 20 4" className="h-1 w-5" aria-hidden="true"><path d="M0 2H20" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} /></svg>
                    {s.label}
                  </span>
                ))}
              </div>
              <div className="mt-4 h-[240px]">
                <Later load={trendChart} what="The chart" props={{ rows: model.trend.rows }} />
              </div>
              {/* Never dropped silently: findings no severity rates are not a series here, and are said. */}
              {(() => {
                const rows = (model.trend as { rows: TrendRow[] }).rows;
                const unrated = rows.reduce((sum, row) => sum + (row.unrated ?? 0), 0);
                return unrated > 0 ? (
                  <p className="mt-2 text-[11px] text-muted-foreground" data-testid="text-trend-unrated">
                    {plural(unrated, "finding")} with no severity recorded in these months {unrated === 1 ? "is" : "are"}{" "}
                    not drawn: {unrated === 1 ? "it is" : "they are"} not rated, and may be critical.
                  </p>
                ) : null;
              })()}
            </>
          ) : (
            <Note text={model.trend.note} />
          )}
        </Panel>

        <Panel
          id="environments"
          title="Open Findings by Environment"
          caption="The environment of the site each open finding was recorded on."
          sample={sample}
        >
          {"rows" in model.environments ? (
            <EnvironmentBars rows={model.environments.rows} />
          ) : (
            <Note text={model.environments.note} />
          )}
        </Panel>
      </div>

      {/* coverage / attention */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_460px]">
        <Panel
          id="coverage"
          title="Scan Coverage by Client"
          caption="Registered sites with at least one completed scan."
          link={{ href: "/clients", label: "View all systems" }}
          sample={sample}
        >
          {"rows" in model.coverage ? (
            <ul className="mt-4 space-y-3.5">
              {model.coverage.rows.map((p) => (
                <li key={p.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                  <span className="min-w-0">
                    <span className="block break-words text-[13px] text-muted-foreground">{p.name}</span>
                    {p.detail && <span className="block text-[11px] text-muted-foreground">{p.detail}</span>}
                  </span>
                  {p.pct === null || p.rate === null ? (
                    <span className="text-[12px] text-muted-foreground">—</span>
                  ) : (
                    <div className="flex items-center gap-3">
                      <div className="h-2 w-40 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className={cn("h-full rounded-full", p.pct >= 70 ? "bg-emerald-500" : "bg-surface-2")}
                          style={{ width: `${p.pct}%`, background: p.pct >= 70 ? undefined : "hsl(var(--muted-foreground) / 0.5)" }}
                        />
                      </div>
                      <Rate counts={p.rate} of="sites scanned" compact className="min-w-9 justify-end" figureClassName="text-right text-[12px] font-medium text-foreground" />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Note text={model.coverage.note} />
          )}
          {model.coverageNote && (
            <p className="mt-4 text-[11px] text-muted-foreground" data-testid="overview-coverage-note">
              {model.coverageNote}
            </p>
          )}
        </Panel>

        <Panel
          id="attention"
          title="Systems Needing Attention"
          caption="Open or in-review critical or high findings, scan results no finding stands behind, or no completed scan."
          link={{ href: "/clients", label: "View all" }}
          sample={sample}
        >
          {"rows" in model.attention ? (
            <ul className="mt-3 divide-y divide-border/40">
              {model.attention.rows.map((a) => (
                <li key={a.name} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-[13px] font-medium text-foreground">{a.name}</p>
                    <p className="break-words text-[12px] text-muted-foreground">{a.note}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {a.sev && <SeverityPill severity={a.sev} />}
                    {a.ago && <span className="w-14 text-right text-[11px] text-muted-foreground">{a.ago}</span>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Note text={model.attention.note} />
          )}
        </Panel>
      </div>

      {/* activity / issues */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel id="activity" title="Recent Activity" link={{ href: "/tests", label: "View all scans" }} sample={sample}>
          {"rows" in model.activity ? (
            <ul className="mt-3 space-y-3">
              {model.activity.rows.map((a, i) => {
                const Icon = a.icon;
                return (
                  <li key={i} className="flex items-start gap-3">
                    <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", a.tone)} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] text-foreground">{a.text}</p>
                      <p className="text-[12px] text-muted-foreground">{a.meta}</p>
                    </div>
                    {a.ago && <span className="shrink-0 text-[11px] text-muted-foreground">{a.ago}</span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Note text={model.activity.note} />
          )}
        </Panel>

        <Panel id="issues" title="Top Open Issues" link={{ href: "/findings", label: "View all" }} sample={sample}>
          {"rows" in model.issues ? (
            <ol className="mt-3 space-y-2.5">
              {model.issues.rows.map((o, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span className="w-4 shrink-0 text-[12px] font-medium text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-words text-[13px] text-foreground" title={o.t}>{o.t}</span>
                    {o.meta && <span className="block break-words text-[11px] text-muted-foreground">{o.meta}</span>}
                  </span>
                  <SeverityPill severity={o.sev} />
                </li>
              ))}
            </ol>
          ) : (
            <Note text={model.issues.note} />
          )}
        </Panel>
      </div>
      </div>
    </>
  );
}

function EnvironmentBars({ rows }: { rows: { env: string; value: number; tone: string }[] }) {
  const max = Math.max(...rows.map((e) => e.value), 1);
  return (
    <ul className="mt-4 space-y-4">
      {rows.map((e) => (
        <li key={e.env}>
          <div className="mb-1.5 flex items-center justify-between text-[13px]">
            <span className="text-muted-foreground">{e.env}</span>
            <span className="font-medium text-foreground">{e.value}</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full" style={{ width: `${(e.value / max) * 100}%`, background: e.tone }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The list is served to administrators and operators; a role that is not known hides nothing. */
function WeakenedForWhoMayLook() {
  const role = useContext(AccountRole);
  return role !== null && !changesClients(role) ? null : <WeakenedOnTheFirstPage />;
}

function LiveOverview() {
  return <OverviewView model={useLiveOverview()} sample={false} />;
}

export default function Overview() {
  // The sample figures are asked for only on the sample branch, and
  // overviewSample() refuses outright when sample mode is off.
  return isSampleMode() ? <OverviewView model={overviewSample()} sample /> : <LiveOverview />;
}
