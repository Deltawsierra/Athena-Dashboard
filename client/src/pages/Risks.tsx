/**
 * Risks: every open finding across the estate, read from the engine's own
 * record. The severity heatmap, the category donut, the register and the
 * headline counts are all derived from `/api/findings`; the reasoning card
 * quotes the sharpest open finding. Where the backend has no source -- the
 * ripple effects are illustrative -- the copy says as much rather than
 * inventing a number.
 *
 * A findings request that failed, or had not answered yet, used to render as
 * "0 open" and "No open findings. Nothing here needs attention right now." A
 * source nobody read is not a zero and not an all-clear: every figure here
 * reads "…" while it loads and "—" with the reason when it failed, and the
 * all-clear appears only for a successful, empty answer.
 *
 * "Open" here is open or acknowledged (in review): an acknowledged critical
 * is still there, and used to drop out of every open figure -- so the
 * reasoning card said "nothing here needs attention" above a register row
 * reading "Critical · Acknowledged". Accepted risks, and findings a retest did
 * not report again, are not open, and the all-clear says it does not count them.
 *
 * A finding whose retest the engine answered `closed` is told as "Finding closed on
 * retest" only where the engine said that word; every other one is "Not reported
 * again on retest", counted apart (shared/scan-verdict.ts).
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import {
  AlertTriangle,
  Flame,
  TriangleAlert,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  MoreHorizontal,
  X,
  ShieldAlert,
  Radio,
  Share2,
  UserX,
} from "lucide-react";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/mythos/StatCard";
import GlassCard from "@/components/GlassCard";
import CameTo from "@/components/CameTo";
import { NewsShown } from "@/components/SinceLastVisit";
import ExportFindings from "@/components/ExportFindings";
import { UnreadableLists } from "@/components/authority/parts";
import SampleDataNotice from "@/components/SampleDataNotice";
import { Owl } from "@/components/look/marks";
import { SEV_LABEL, SeverityPill, StatusPill, severityFrom, type Severity, type StatusTone } from "@/components/mythos/atoms";
import { cn } from "@/lib/utils";
import {
  DASHBOARD_DIRECT, LEDGER_READ_ONLY, RISKS_BACKEND_EMPTY, RISKS_BACKEND_READING, RISKS_BACKEND_SOURCE, RISKS_BACKEND_UNREAD,
  RISKS_NO_ENGAGEMENT_AT_BACKEND, SCAN_NOT_YET_ADOPTED,
} from "@/lib/sourceLabels";
import {
  BACKEND_RECORD_TITLE, OPEN_SCAN, RETEST_CHECKS_COLUMN, RETEST_CHECKS_NONE, RETEST_CHECK_RECORDED, engineRunRef, findingsInRecord,
  retestCheckLine, retestChecksCount,
} from "@/lib/backendRecordCopy";
import type { RetestCheckView } from "@shared/backend-record";
import type { FindingRepair } from "@shared/repair-and-standing";
import RepairStanding from "@/components/RepairStanding";
import { figure, loaded, notInHand, type Loaded } from "@/lib/loaded";
import Rate from "@/components/Rate";
import { NOT_REPORTED_AGAIN, SCAN_WORD_LABEL, closedOnRetest, notReportedAgain, scanVerdictOf } from "@shared/scan-verdict";
import Disagreement, { verdictsSplit } from "@/components/Disagreement";
import { FINDING_NEWS, isFindingNews, newsAsked } from "@shared/since-last-visit";
import { isOpenStatus, untrackedResults, type FindingsSummary, type UntrackedScan } from "@shared/findings-summary";

/* ---- live types (subset of the API shapes) ---------------------------- */
interface ApiClient { id: string; name: string; status: string; lastTestDate: string | null }
interface ApiFinding {
  id: string; type: string; severity: string | null; message: string | null;
  target: string | null; endpoint: string | null; status: string; ownerId: string | null;
  /** For the stored status `fixed`: the engine's word for the retest behind it; null when it did not say. */
  fixedScanWord?: string | null;
  firstSeenAt?: string | null; fixedAt?: string | null; reopenedAt?: string | null;
}
interface FindingsView { findings: ApiFinding[]; counts: Record<string, number> }
interface ApiUser { id: string; username: string }
/** A finding in the Athena-Backend record, with the scan it came from and the row here for that scan (GET /api/record/clients/:id/findings). */
interface RecordFinding {
  uuid: string; title: string; severity: string; status: string; statusLabel: string; findingType: string;
  deploymentUuid: string | null; scanUuid: string | null; engineRunId: string | null;
  test: { id: string; status: string } | null;
  /** The engine's retest verdicts the backend recorded against it as RETEST CHECKS (latest ten); never closure evidence. */
  retestChecks: RetestCheckView[];
  /** The closure gate's verdict, as relayed; null or absent when not served. */
  closure?: { standing: string } | null;
  /** What its repair stands on (athena-backend #248): absent from an older backend; null when not readable. */
  repair?: FindingRepair | null;
}
interface ClientRecordFindings {
  clientId: string; engagementId: number | null; deployments: Array<{ uuid: string; name: string }>; findings: RecordFinding[]; readAt: string;
  /** Rows of the lists that could not be read, by the list; absent when every one was. */
  unreadable?: Record<string, number | string>;
}

// "unrated" (no severity recorded) ranks below low and above info: it may be critical.
const SEV_ORDER: Severity[] = ["critical", "high", "medium", "low", "unrated", "info"];
// The heatmap's columns: the four bands, and the findings no severity rates,
// which were counted in none of them.
const SEV_COLS = ["Critical", "High", "Medium", "Low", "Not rated"] as const;
const SEV_HUE = ["--sev-critical", "--sev-high", "--sev-medium", "--sev-low", "--muted-foreground"];
const CAT_COLORS = ["hsl(var(--chart-1))", "hsl(var(--chart-2))", "hsl(var(--chart-3))", "hsl(var(--chart-4))", "hsl(var(--chart-5))", "hsl(var(--unk))"];

/** A finding's severity, read as every reader reads it (any case, trimmed); "unrated" when it has none, never info. */
function normSev(s: string | null): Severity {
  return severityFrom(s);
}
function humanize(t: string | undefined): string {
  if (typeof t !== "string") return "Not said";
  return t.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
/** The impact a severity implies; none is invented for a finding no severity rates. */
function impactOf(sev: Severity): "High" | "Medium" | "Low" | "Unknown" {
  if (sev === "critical" || sev === "high") return "High";
  if (sev === "medium") return "Medium";
  if (sev === "unrated") return "Unknown";
  return "Low";
}
const STATUS_TONE: Record<string, { label: string; tone: StatusTone }> = {
  open: { label: "Open", tone: "review" },
  acknowledged: { label: "Acknowledged", tone: "progress" },
  accepted: { label: "Accepted", tone: "neutral" },
  // The two halves of the stored word `fixed` (statusOf): what a retest alone did not report again is no success.
  closed_on_retest: { label: SCAN_WORD_LABEL.finding_closed_on_retest, tone: "complete" },
  not_reported_again: { label: NOT_REPORTED_AGAIN, tone: "neutral" },
};
/** A finding's status as it is told and filtered by here. */
const statusOf = (f: ApiFinding): string => (closedOnRetest(f) ? "closed_on_retest" : notReportedAgain(f) ? "not_reported_again" : f.status);

/** What the list shows when it was asked for what is new. */
const NEWS_SAID = { new: "new findings", confirmed: "repairs confirmed by a later check", back: "findings that came back" } as const;

const RIPPLE = [
  { icon: ShieldAlert, text: "Exposure of additional customer PII across connected systems" },
  { icon: Radio, text: "Potential regulatory investigation (PCI, GLBA, GDPR)" },
  { icon: Share2, text: "Increased attack surface for adversarial data extraction" },
  { icon: UserX, text: "Reputational damage and customer churn" },
];

function Donut({ segments, center, sub }: { segments: { value: number; color: string }[]; center: ReactNode; sub: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = 52, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="relative h-[150px] w-[150px] shrink-0">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="hsl(var(--track) / 0.25)" strokeWidth="14" />
        {segments.map((s, i) => {
          const len = (s.value / total) * c;
          const el = <circle key={i} cx="70" cy="70" r={r} fill="none" stroke={s.color} strokeWidth="14" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
          offset += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="athena-figure text-[24px] font-semibold text-foreground">{center}</span>
        <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{sub}</span>
      </div>
    </div>
  );
}

function HeatCell({ hue, count }: { hue: string; count: number }) {
  if (count === 0) return <td className="border border-border/30 px-2 py-2.5 text-center text-[12px] text-muted-foreground">0</td>;
  const alpha = 0.2 + Math.min(count, 5) / 5 * 0.55;
  return <td className="border border-border/30 px-2 py-2.5 text-center text-[12px] font-semibold text-foreground" style={{ background: `hsl(var(${hue}) / ${alpha})` }}>{count}</td>;
}

/**
 * The Athena-Backend record of the selected client's findings: the findings of
 * every deployment ingested under the client's engagement, read as the person
 * (lib/sourceLabels.ts, decision 1). Its own section with its own source line,
 * never counted into the ledger's figures above or the register below. A
 * client with no engagement at the backend has nothing in that record, and is
 * told so; a read that failed is said to have failed, never shown empty.
 */
function BackendRecordSection({ record }: { record: Loaded<ClientRecordFindings> }) {
  return (
    <GlassCard hover={false} bodyClassName="p-0" data-testid="panel-risks-backend-record">
      <div className="flex items-center justify-between border-b border-border/50 px-5 py-3">
        <p className="athena-label" data-testid="text-risks-backend-title">
          {BACKEND_RECORD_TITLE}
          {record.state === "ready" && record.data.engagementId !== null ? (
            <span className="text-muted-foreground"> ({findingsInRecord(record.data.findings.length)})</span>
          ) : null}
        </p>
      </div>
      <p className="px-5 pt-3 text-[11px] text-muted-foreground" data-testid="text-risks-backend-source">{RISKS_BACKEND_SOURCE}</p>
      {record.state === "ready" && record.data.unreadable !== undefined && <div className="px-5 py-2"><UnreadableLists from={record.data} /></div>}
      {record.state === "loading" ? (
        <p className="px-5 py-6 text-center text-[13px] text-muted-foreground">{RISKS_BACKEND_READING}</p>
      ) : record.state === "error" ? (
        <p className="px-5 py-6 text-center text-[13px] text-muted-foreground" data-testid="text-risks-backend-unread">{RISKS_BACKEND_UNREAD}: {record.message}</p>
      ) : record.data.engagementId === null ? (
        <p className="px-5 py-6 text-center text-[13px] text-muted-foreground" data-testid="text-risks-backend-no-engagement">{RISKS_NO_ENGAGEMENT_AT_BACKEND}</p>
      ) : record.data.findings.length === 0 && record.data.unreadable !== undefined ? null : record.data.findings.length === 0 ? (
        <p className="px-5 py-6 text-center text-[13px] text-muted-foreground" data-testid="text-risks-backend-empty">{RISKS_BACKEND_EMPTY}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                {["Severity", "Finding", "Status", "Repair", "Deployment", "Engine run", "Scan", RETEST_CHECKS_COLUMN].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {record.data.findings.map((one) => {
                const deployment = record.data.deployments.find((d) => d.uuid === one.deploymentUuid);
                return (
                  <tr key={one.uuid} className="border-t border-border/40" data-testid={`record-finding-${one.uuid}`}>
                    <td className="px-3 py-2.5"><SeverityPill severity={severityFrom(one.severity)} /></td>
                    <td className="px-3 py-2.5 text-[12px] text-foreground" data-testid="text-record-finding-title">{one.title}</td>
                    <td className="px-3 py-2.5"><StatusPill tone="neutral">{one.statusLabel || one.status}</StatusPill></td>
                    {/* The backend's repair state, per property; where it and the status or the closure gate disagree, both are said. */}
                    <td className="min-w-[220px] px-3 py-2.5 align-top" data-testid={`cell-record-finding-repair-${one.uuid}`}>
                      {one.repair === undefined ? (
                        <span className="text-[12px] text-muted-foreground">not served</span>
                      ) : (
                        <RepairStanding repair={one.repair} old={{ status: one.status, closureStanding: one.closure?.standing ?? null }} testId={`record-finding-repair-${one.uuid}`} />
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] text-muted-foreground">{deployment?.name ?? "—"}</td>
                    <td className="athena-mono px-3 py-2.5 text-[12px] text-muted-foreground" data-testid="text-record-finding-run">
                      {one.engineRunId !== null ? engineRunRef(one.engineRunId) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      {one.test !== null ? (
                        <Link href={`/athena?test=${encodeURIComponent(one.test.id)}`} className="text-primary underline-offset-2 hover:underline" data-testid="link-record-finding-scan">{OPEN_SCAN}</Link>
                      ) : one.scanUuid !== null ? (
                        <span className="text-muted-foreground" data-testid="text-record-finding-scan">{SCAN_NOT_YET_ADOPTED}</span>
                      ) : "—"}
                    </td>
                    {/* The backend's retest checks of this finding, as served: each the engine's verdict the backend pulled
                        and recorded -- a retest check, never closure evidence (lib/backendRecordCopy.ts). */}
                    <td className="px-3 py-2.5 text-[12px]" data-testid="cell-record-finding-retest-checks">
                      {(one.retestChecks ?? []).length === 0 ? (
                        <span className="text-muted-foreground" data-testid="text-record-finding-no-retest-checks">{RETEST_CHECKS_NONE}</span>
                      ) : (
                        <>
                          {verdictsSplit(one.retestChecks.map((check) => check.verdict)) && (
                            <Disagreement
                              title="The recorded retest checks of this finding disagree"
                              sides={(["closed", "still_open"] as const).map((verdict) => {
                                const said = one.retestChecks.filter((check) => check.verdict === verdict);
                                return {
                                  source: `${said.length} recorded check${said.length === 1 ? "" : "s"}`,
                                  says: verdict === "closed" ? "not reported again (the engine's verdict closed)" : "still open",
                                  at: said.map((check) => check.engineCheckedAt).filter((when) => when !== null).sort().at(-1) ?? null,
                                };
                              })}
                              className="mb-1"
                              testId={`record-finding-retest-checks-disagree-${one.uuid}`}
                            />
                          )}
                        <details data-testid={`record-finding-retest-checks-${one.uuid}`}>
                          <summary className="cursor-pointer text-primary" data-testid="text-record-finding-retest-checks-count">
                            {retestChecksCount(one.retestChecks.length)}
                          </summary>
                          <p className="mt-1 text-[11px] text-muted-foreground" data-testid="text-record-finding-retest-checks-label">{RETEST_CHECK_RECORDED}</p>
                          <ul className="mt-1 space-y-1">
                            {one.retestChecks.map((check) => (
                              <li key={check.engineRunId} className="text-[11px] text-muted-foreground" data-testid={`retest-check-${check.engineRunId}`}>
                                <CameTo verdict={check.scanVerdict} lead="It came to" testId={`retest-check-${check.engineRunId}-came-to`} />
                                <span className="athena-mono block">{retestCheckLine(check)}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </GlassCard>
  );
}

function FilterSelect({
  label, value, onChange, options,
}: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="flex min-w-[9.5rem] flex-1 flex-col gap-1">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      <select
        value={value}
        title={options.find((o) => o.value === value)?.label}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-border/60 bg-surface-1/50 px-3 py-2 text-[13px] text-foreground"
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** Brings the row a link named into view, once, where the browser can. */
const showIt = (row: HTMLElement | null) => row?.scrollIntoView?.({ block: "center" });

export default function Risks() {
  const clientsQ = loaded(useQuery<ApiClient[]>({ queryKey: ["/api/clients"] }));
  const clients = clientsQ.state === "ready" ? clientsQ.data : [];
  const { data: tests = [] } = useQuery<{ clientId: string; startedAt: string; completedAt: string | null }[]>({ queryKey: ["/api/tests"] });
  // `?client=` opens this page at that engagement, and `?finding=` marks one of its rows (the assistant's page links so).
  const linked = new URLSearchParams(useSearch());
  const marked = linked.get("finding");
  // `?news=` and `?since=` narrow it to what is new since then (the start page's counts link so).
  const [news, setNews] = useState(() => newsAsked(linked.toString(), FINDING_NEWS));
  const [selClient, setSelClient] = useState(linked.get("client") ?? "");
  // default to the most recently scanned engagement so fresh results surface
  const latestTest = tests.slice().sort((a, b) =>
    new Date(b.completedAt || b.startedAt).getTime() - new Date(a.completedAt || a.startedAt).getTime(),
  )[0];
  const defaultClient = latestTest?.clientId
    ?? clients.find((c) => c.status === "active")?.id ?? clients[0]?.id ?? "";
  const clientId = selClient || defaultClient;
  const { data: users = [] } = useQuery<ApiUser[]>({ queryKey: ["/api/users/assignable"] });
  const findingsQ = useQuery<FindingsView>({
    queryKey: ["/api/findings", { clientId }],
    enabled: clientId !== "",
  });
  // What the findings figures read: the engagements first (no engagement is
  // not an empty one), then the chosen engagement's findings.
  const noEngagement = clientsQ.state === "ready" && clients.length === 0;
  const source: Loaded<FindingsView> =
    clientsQ.state === "error"
      ? { state: "error", message: `engagements: ${clientsQ.message}` }
      : noEngagement
        ? { state: "error", message: "no engagement on record" }
        : loaded(findingsQ);
  const ready = source.state === "ready";
  /** Why the findings figures are not shown, in a sentence. */
  const unavailable = clientsQ.state === "error"
    ? `Could not load engagements: ${clientsQ.message}`
    : noEngagement
      ? "No engagement on record yet. Add a client and run a scan; its findings appear here."
      : notInHand(source, "findings");

  // What this engagement's latest completed scan reported, when no finding row
  // stands behind it (a scan a person recorded on the Tests screen). The
  // findings ledger cannot see those counts, so "nothing needs attention" is
  // said only once the summary has answered that there are none.
  const summaryQ = loaded(useQuery<FindingsSummary>({ queryKey: ["/api/findings/summary"] }));
  // The Athena-Backend record of this client's findings, read as the person: its
  // own population, shown in its own section and never summed with the ledger's.
  const record$ = loaded(useQuery<ClientRecordFindings>({ queryKey: [`/api/record/clients/${clientId}/findings`], enabled: clientId !== "" }));
  const untracked: Loaded<UntrackedScan | null> = (() => {
    if (summaryQ.state !== "ready") return summaryQ;
    const own = summaryQ.data.byClient.find((one) => one.clientId === clientId);
    return own
      ? { state: "ready", data: own.untrackedScan }
      : { state: "error", message: "this engagement is not in the findings summary yet" };
  })();

  const data = ready ? source.data : undefined;
  const findings = data?.findings ?? [];
  const counts = data?.counts ?? {};
  const count = (read: (view: FindingsView) => number) => (noEngagement ? "—" : figure(source, read));
  const userName = (id: string | null) => users.find((u) => u.id === id)?.username ?? (id ? "Assigned" : "Unassigned");

  // headline counts, from the full engagement record (unaffected by the filters)
  const allOpen = findings.filter((f) => isOpenStatus(f.status));
  const crit = allOpen.filter((f) => normSev(f.severity) === "critical").length;
  const high = allOpen.filter((f) => normSev(f.severity) === "high").length;
  const sharpest = allOpen.slice().sort((a, b) => SEV_ORDER.indexOf(normSev(a.severity)) - SEV_ORDER.indexOf(normSev(b.severity)))[0];

  // filters -- narrow the register and the charts, live over the findings
  const [sevF, setSevF] = useState("all");
  const [statusF, setStatusF] = useState("all");
  const [catF, setCatF] = useState("all");
  const [search, setSearch] = useState("");
  const catOptions = Array.from(new Set(findings.map((f) => humanize(f.type)))).sort();
  const q = search.trim().toLowerCase();
  const view = findings.filter((f) =>
    (news === null || isFindingNews(news.which, f, news.since)) &&
    (sevF === "all" || normSev(f.severity) === sevF) &&
    (statusF === "all" || statusOf(f) === statusF) &&
    (catF === "all" || humanize(f.type) === catF) &&
    (q === "" || (f.message ?? "").toLowerCase().includes(q) || (f.target ?? "").toLowerCase().includes(q) || f.type.toLowerCase().includes(q)),
  );
  const filtersActive = sevF !== "all" || statusF !== "all" || catF !== "all" || q !== "" || news !== null;
  const clearFilters = () => { setSevF("all"); setStatusF("all"); setCatF("all"); setSearch(""); setNews(null); };
  const open = view.filter((f) => isOpenStatus(f.status));

  // category (by finding type) breakdown for the donut + legend
  const byCat = new Map<string, number>();
  open.forEach((f) => byCat.set(humanize(f.type), (byCat.get(humanize(f.type)) ?? 0) + 1));
  const cats = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const donut = cats.map(([label, value], i) => ({ label, value, color: CAT_COLORS[i % CAT_COLORS.length] }));

  // category x severity heatmap
  const heat = cats.map(([label]) => {
    const rows = open.filter((f) => humanize(f.type) === label);
    const cells = SEV_ORDER.slice(0, 5).map((sv) => rows.filter((f) => normSev(f.severity) === sv).length);
    return { name: label, cells, total: rows.length };
  });

  // register, worst first (filtered)
  const listed = [...view].sort((a, b) => SEV_ORDER.indexOf(normSev(a.severity)) - SEV_ORDER.indexOf(normSev(b.severity)));
  /** The filters in force, in words, for the name of an exported file. */
  const filterWords = [
    sevF === "all" ? null : `severity ${sevF}`, statusF === "all" ? null : `status ${statusF.replace(/_/g, " ")}`,
    catF === "all" ? null : `category ${catF}`, q === "" ? null : `search ${q}`,
    news === null ? null : `${NEWS_SAID[news.which]} since ${news.since.toISOString()}`,
  ].filter(Boolean).join(", ") || "everything";
  const register = listed
    .map((f, i) => ({
      n: i + 1, id: f.id, sev: normSev(f.severity), finding: f.message || humanize(f.type),
      category: humanize(f.type), system: f.target || f.endpoint || "—",
      impact: impactOf(normSev(f.severity)), owner: userName(f.ownerId),
      status: STATUS_TONE[statusOf(f)] ?? { label: humanize(f.status), tone: "neutral" as StatusTone },
      // What the engine said the retest came to, for one it did not report again and did not call closed.
      retest: notReportedAgain(f) ? { verdict: f.fixedScanWord ? scanVerdictOf({ word: f.fixedScanWord }, "retest") : null } : null,
    }));

  // A share of nothing is not 0%: with no findings in hand there is no
  // share to show ("—"), and with none on record it is not known.
  // Read from the one list, numerator and denominator alike; unknown: a finding
  // in no status this screen reads.
  const closedPct: ReactNode = ready
    ? (
      <Rate
        counts={{
          numerator: findings.filter(closedOnRetest).length,
          denominator: findings.length,
          unknown: findings.filter((f) => !Object.hasOwn(STATUS_TONE, statusOf(f))).length,
        }}
        of="findings closed on retest"
        compact
        figureClassName="athena-figure text-[20px] font-semibold text-foreground"
        testId="risks-closed-rate"
      />
    )
    : "—";
  const closed = findings.filter(closedOnRetest).length, again = findings.filter(notReportedAgain).length;
  const remediation = [
    { label: SCAN_WORD_LABEL.finding_closed_on_retest, value: closed, color: "hsl(var(--ok))" },
    { label: NOT_REPORTED_AGAIN, value: again, color: "hsl(var(--look))" },
    { label: "Acknowledged", value: counts.acknowledged ?? 0, color: "hsl(var(--trail))" },
    { label: "Open", value: counts.open ?? 0, color: "hsl(var(--unk))" },
  ];

  const empty = ready && view.length === 0;
  const emptyReason = findings.length === 0
    ? "No findings recorded for this engagement yet. Run a scan from the Athena screen and results will appear here."
    : "No findings match the current filters.";

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-6 md:px-8">
      <PageHeader
        title="Risks"
        description="Discover, prioritize, and remediate AI risks before they become real-world problems."
      />
      {/* The engagement picker lists seeded demo clients like any other, and a
          seeded test's counts can reach the reasoning panel; this says how many. */}
      <SampleDataNotice counts={["clients", "tests"]} className="mt-5" />

      {/* stats -- all live from the findings ledger */}
      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-3 min-[1584px]:grid-cols-6">
        <StatCard label="Total Open Risks" value={count((v) => (v.counts.open ?? 0) + (v.counts.acknowledged ?? 0))} icon={AlertTriangle}
          sublabel={source.state === "error" ? "Not in hand" : "Open or in review, this engagement"} />
        <StatCard label="Critical Risks" value={count(() => crit)} icon={Flame} accent="critical" />
        <StatCard label="High Risks" value={count(() => high)} icon={TriangleAlert} accent="high" />
        <StatCard label="Acknowledged" value={count((v) => v.counts.acknowledged ?? 0)} icon={ShieldCheck} sublabel="in review" />
        <StatCard label="Closed on retest" value={count(() => closed)} icon={CheckCircle2} sublabel="and ordinary work still succeeded" />
        <StatCard label="Not reported again" value={count(() => again)} icon={RotateCcw} sublabel="on retest, and not shown to be closed" />
      </div>

      {/* filters -- all live: engagement switches the query, the rest filter the view */}
      <GlassCard hover={false} className="mt-5" bodyClassName="flex flex-wrap items-end gap-4">
        <FilterSelect label="Engagement" value={clientId} onChange={setSelClient}
          options={clients.map((c) => ({ value: c.id, label: c.name }))} />
        <FilterSelect label="Severity" value={sevF} onChange={setSevF}
          options={[{ value: "all", label: "All severities" }, ...SEV_ORDER.map((s) => ({ value: s, label: SEV_LABEL[s] }))]} />
        <FilterSelect label="Status" value={statusF} onChange={setStatusF}
          options={[{ value: "all", label: "All statuses" }, { value: "open", label: "Open" }, { value: "acknowledged", label: "Acknowledged" }, { value: "accepted", label: "Accepted" }, { value: "closed_on_retest", label: SCAN_WORD_LABEL.finding_closed_on_retest }, { value: "not_reported_again", label: NOT_REPORTED_AGAIN }]} />
        <FilterSelect label="Category" value={catF} onChange={setCatF}
          options={[{ value: "all", label: "All categories" }, ...catOptions.map((c) => ({ value: c, label: c }))]} />
        <label className="flex min-w-[180px] flex-1 flex-col gap-1">
          <span className="text-[11px] font-medium text-muted-foreground">Search</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search findings…"
            className="rounded-lg border border-border/60 bg-surface-1/50 px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        </label>
        {filtersActive && (
          <button onClick={clearFilters} className="flex items-center gap-1.5 pb-2 text-[12px] font-medium text-primary hover:text-primary"><X className="h-3.5 w-3.5" /> Clear filters</button>
        )}
      </GlassCard>

      {news !== null && <NewsShown says={NEWS_SAID[news.which]} since={news.since} onAll={() => setNews(null)} />}

      <div className="mt-5 grid grid-cols-1 gap-5 min-[1584px]:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
            <GlassCard hover={false}>
              <p className="athena-label mb-3">Risks by Category and Severity</p>
              {!ready ? (
                <p className="py-8 text-center text-[12px] text-muted-foreground">{unavailable}</p>
              ) : heat.length === 0 ? (
                <p className="py-8 text-center text-[12px] text-muted-foreground">No open tracked findings to chart.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                        <th className="px-2 py-1.5 font-medium"></th>
                        {SEV_COLS.map((s) => <th key={s} className="px-2 py-1.5 text-center font-medium">{s}</th>)}
                        <th className="px-2 py-1.5 text-center font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {heat.map((c) => (
                        <tr key={c.name}>
                          <td className="px-2 py-2.5 text-[12px] text-foreground">{c.name}</td>
                          {c.cells.map((n, i) => <HeatCell key={i} hue={SEV_HUE[i]} count={n} />)}
                          <td className="border border-border/30 px-2 py-2.5 text-center text-[12px] font-semibold text-foreground">{c.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>

            <GlassCard hover={false} className="relative overflow-hidden">
              <p className="athena-label mb-3">Open Risks by Category</p>
              <div className="flex items-center gap-4">
                <Donut segments={donut.length ? donut : [{ value: 1, color: "hsl(var(--track) / 0.4)" }]} center={String(count(() => open.length))} sub="Open Risks" />
                <ul className="min-w-0 flex-1 space-y-1.5">
                  {!ready ? (
                    <li className="text-[12px] text-muted-foreground">{unavailable}</li>
                  ) : donut.length === 0 ? (
                    <li className="text-[12px] text-muted-foreground">No open tracked findings.</li>
                  ) : donut.map((d) => (
                    <li key={d.label} className="flex items-center gap-2 text-[12px]">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: d.color }} />
                      <span className="min-w-0 flex-1 break-words text-muted-foreground">{d.label}</span>
                      <span className="font-semibold text-foreground">{d.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </GlassCard>
          </div>

          {clientId !== "" && !noEngagement ? <BackendRecordSection record={record$} /> : null}

          {/* Outside the register's own card, which is read-only and holds no control. */}
          {ready && (
            <ExportFindings
              findings={listed}
              engagement={clients.find((c) => c.id === clientId)?.name ?? clientId}
              filter={filterWords}
            />
          )}

          <GlassCard hover={false} bodyClassName="p-0">
            <div className="flex items-center justify-between border-b border-border/50 px-5 py-3">
              <p className="athena-label">Risk Register <span className="text-muted-foreground">({ready ? `${view.length}${filtersActive ? ` of ${findings.length}` : ""}` : count(() => 0)})</span></p>
            </div>
            {/* Where these findings are recorded (lib/sourceLabels.ts): here, from
                the engine; no backend verdict, claim or report applies to them. */}
            <p className="px-5 pt-3 text-[11px] text-muted-foreground" data-testid="text-risks-source">{DASHBOARD_DIRECT}.</p>
            <p className="px-5 pt-1 text-[11px] text-muted-foreground" data-testid="text-risks-ledger-read-only">{LEDGER_READ_ONLY}</p>
            {!ready ? (
              <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">{unavailable}</p>
            ) : empty ? (
              <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">{emptyReason}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      {["#", "Severity", "Finding", "Category", "Affected System", "Impact", "Owner", "Status", ""].map((h, i) => (
                        <th key={i} className="px-3 py-2 font-medium">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {register.map((r) => (
                      <tr key={r.n} className={cn("border-t border-border/40 hover:bg-surface-1/40", r.id === marked && "bg-surface-2 outline outline-1 outline-gold")}
                        aria-current={r.id === marked ? "true" : undefined} ref={r.id === marked ? showIt : undefined}>
                        <td className="px-3 py-2.5 text-[12px] text-muted-foreground">{r.n}</td>
                        <td className="px-3 py-2.5"><SeverityPill severity={r.sev} /></td>
                        <td className="px-3 py-2.5 text-[12px] text-foreground">{r.finding}</td>
                        <td className="px-3 py-2.5 text-[12px] text-muted-foreground">{r.category}</td>
                        <td className="min-w-[10rem] px-3 py-2.5 text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{r.system}</td>
                        <td className="px-3 py-2.5"><span className={cn("text-[12px] font-medium", r.impact === "High" ? "text-sev-high" : r.impact === "Medium" ? "text-sev-medium" : "text-sky-400")}>{r.impact}</span></td>
                        <td className="px-3 py-2.5 text-[12px] text-muted-foreground">{r.owner}</td>
                        <td className="px-3 py-2.5">
                          <StatusPill tone={r.status.tone}>{r.status.label}</StatusPill>
                          {r.retest !== null && <div className="mt-1"><CameTo verdict={r.retest.verdict} lead="The retest came to" testId="finding-came-to" /></div>}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground"><MoreHorizontal className="h-4 w-4" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>

        {/* right rail */}
        <div className="space-y-5">
          <GlassCard hover={false} ruling>
            <div className="mb-3 flex items-center justify-between">
              <p className="athena-label">Athena Reasoning</p>
              <span className="text-[11px] text-muted-foreground">From the findings on record</span>
            </div>
            <div className="flex gap-3">
              <Owl size={34} />
              {/* The all-clear is said only about an answer that came back
                  empty -- never about one that failed or has not arrived. */}
              <p className="min-w-0 break-words text-[13px] italic text-foreground">
                {!ready
                  ? unavailable
                  : sharpest
                    ? `"${sharpest.message || humanize(sharpest.type)}": ${normSev(sharpest.severity) === "unrated" ? "no severity recorded" : `${normSev(sharpest.severity)} severity`} on ${sharpest.target || "the target"}.`
                    : untracked.state !== "ready"
                      ? `"No open or in-review tracked findings." ${notInHand(untracked, "what the latest completed scan reported")}`
                      : untracked.data
                        ? `"No open or in-review tracked findings, but ${(untracked.data.scans ?? 1) > 1 ? `${untracked.data.scans} latest completed scans (one per site)` : "the latest completed scan"} reported ${untrackedResults(untracked.data)}."`
                        // Exactly what it covers. Not "the latest scan reported
                        // no critical": one it reported and filed, then
                        // accepted or not reported again, is not open and not untracked. And never
                        // beside a scan rated critical or high that counted
                        // nothing there, or results nobody rated: the summary
                        // flags those (untrackedScan), since none is on record
                        // as tracked.
                        : "\"No open or in-review tracked findings, and every critical or high result of this engagement's latest completed scans is tracked as a finding. Nothing here needs attention right now. Accepted risks, and findings that a retest did not report again, are not counted.\""}
              </p>
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
              {ready && sharpest
                ? "This is the sharpest open finding on record. Repair it, then run a retest: it says whether the finding is still reported."
                : "When a scan records a finding, Athena's read on the most pressing one shows here."}
            </p>
          </GlassCard>

          {/* RIPPLE is a fixed list written here, drawn from no finding, scan
              or target: it sits beside the sharpest real finding, so it says
              plainly that it is general guidance and not about anything on
              this screen. Never "likely": that is a judgement nobody made. */}
          <GlassCard hover={false} data-testid="card-ripple-guidance">
            <p className="athena-label mb-1">Possible Ripple Effects</p>
            <p className="mb-3 text-[11px] leading-snug text-muted-foreground" data-testid="text-ripple-guidance">
              General guidance on what a serious finding can lead to. Not an observation about any finding or target on
              this screen, and not from scan data.
            </p>
            <ul className="space-y-3">
              {RIPPLE.map((r) => {
                const Icon = r.icon;
                return (
                  <li key={r.text} className="flex items-start gap-2.5">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="text-[12px] leading-snug text-muted-foreground">{r.text}</span>
                  </li>
                );
              })}
            </ul>
          </GlassCard>

          <GlassCard hover={false} className="relative overflow-hidden">
            <div className="mb-3 flex items-center justify-between">
              <p className="athena-label">Where the findings stand</p>
            </div>
            <div className="flex items-center gap-4">
              <Donut segments={ready && remediation.some((r) => r.value) ? remediation : [{ value: 1, color: "hsl(var(--track) / 0.4)" }]} center={closedPct} sub="Closed" />
              <ul className="min-w-0 flex-1 space-y-1.5">
                {remediation.map((r) => (
                  <li key={r.label} className="flex items-center gap-2 text-[12px]">
                    <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                    <span className="font-semibold text-foreground">{count(() => r.value)}</span>
                    <span className="text-muted-foreground">{r.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
