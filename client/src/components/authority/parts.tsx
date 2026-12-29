/**
 * What the four authority screens share: the chips, the digests, the instants,
 * and the words for what is absent.
 *
 * Every value is shown as Athena-Backend served it. What it did not serve is said
 * in words ("not recorded", "not served", "not declared"), never drawn as a zero,
 * a blank or a green chip. Green is kept for a verdict the backend itself reached
 * on recorded data (a proven hop, a READY decision); an unknown or unread value
 * is never green.
 */
import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import GlassCard from "@/components/GlassCard";
import { Sign, type StateKind } from "@/components/look/marks";
import { errorMessage, type Loaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { NOT_A_LIST } from "./types";

/** How a chip reads. `positive` is reserved for a verdict the backend reached on recorded data. */
export type Tone = "positive" | "info" | "caution" | "warning" | "critical" | "neutral";

const TONE_CLASS: Record<Tone, string> = {
  positive: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  info: "text-sky-400 border-sky-500/30 bg-sky-500/10",
  caution: "text-amber-400 border-amber-500/30 bg-amber-500/10",
  warning: "text-orange-400 border-orange-500/30 bg-orange-500/10",
  critical: "text-sev-high border-sev-high/40 bg-sev-high/10",
  neutral: "text-muted-foreground border-border/60 bg-surface-1/50",
};

const TONE_SIGN: Partial<Record<Tone, StateKind>> = { positive: "ok", caution: "look", warning: "look", critical: "bad" };

export function Chip({ tone, children, testId }: { tone: Tone; children: ReactNode; testId?: string }) {
  return (
    <span
      data-tone={tone}
      data-testid={testId}
      className={cn("inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-1.5 pr-2.5 text-[12px] font-medium", TONE_CLASS[tone])}
    >
      {TONE_SIGN[tone] ? <Sign kind={TONE_SIGN[tone]} className="h-3.5 w-3.5" /> : <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

const VERDICTS: Record<string, { label: string; hop: string; tone: Tone }> = {
  proven: { label: "Proven", hop: "Proven hop", tone: "positive" },
  unproven: { label: "Unproven", hop: "Unproven hop", tone: "caution" },
  broken: { label: "Broken", hop: "Broken hop", tone: "critical" },
};

/** A chain's or a hop's verdict. Outside proven/unproven/broken it is not read as any of them. */
export function VerdictChip({ verdict, hop = false, testId }: { verdict: string; hop?: boolean; testId?: string }) {
  const known = VERDICTS[verdict];
  if (!known) {
    return (
      <Chip tone="neutral" testId={testId}>
        {verdict ? `verdict not recognised here: ${verdict}` : "no verdict served"}
      </Chip>
    );
  }
  return (
    <Chip tone={known.tone} testId={testId}>
      {hop ? known.hop : known.label}
    </Chip>
  );
}

/** Something the backend did not serve, or served as absent: said in words, muted. */
export function Absent({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <span data-absent="true" data-testid={testId} className="italic text-muted-foreground">
      {children}
    </span>
  );
}

/** A digest in full, monospaced: a reader compares digests, so none is cut short. */
export function Digest({ value, absent = "not recorded", testId }: { value: string | null; absent?: string; testId?: string }) {
  if (!value) return <Absent testId={testId}>{absent}</Absent>;
  return (
    <code data-testid={testId} className="break-all font-mono text-[11px] text-foreground">
      {value}
    </code>
  );
}

/** An instant as served (ISO 8601), or what stands in its place when none was. */
export function When({ iso, absent = "not recorded", testId }: { iso: string | null; absent?: string; testId?: string }) {
  if (!iso) return <Absent testId={testId}>{absent}</Absent>;
  return (
    <time data-testid={testId} dateTime={iso} className="font-mono text-[11px] text-foreground">
      {iso}
    </time>
  );
}

const IN_WORDS = { timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } as const;
/**
 * The same instant as an American reader says it, always in UTC: "Dec 22, 2026, 3:20 PM UTC". `exact`:
 * with its seconds and thousandths, where a record is about them. What is no instant is shown as served.
 */
export function Moment({ iso, absent = "not recorded", exact = false }: { iso: string | null; absent?: string; exact?: boolean }) {
  if (!iso) return <Absent>{absent}</Absent>;
  const at = new Date(iso), known = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T.*(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(iso) && !Number.isNaN(at.getTime());
  if (!known) return <span className="text-foreground [overflow-wrap:anywhere]">{iso}</span>;
  const words = at.toLocaleString("en-US", exact ? { ...IN_WORDS, second: "2-digit", fractionalSecondDigits: 3 } : IN_WORDS);
  return <time dateTime={iso} className="text-foreground">{words.replace(/\u202f/g, " ")} UTC</time>;
}

/** A day as served ("2027-03-28", or the day of an instant), as an American reader says it: "Mar 28, 2027". What is no day is shown as served. */
export function dayWords(served: string): string {
  const at = /^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T|$)/.test(served) ? new Date(`${served.slice(0, 10)}T00:00:00Z`) : null;
  return at === null || Number.isNaN(at.getTime()) ? served : at.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
}

/** A count as served, or "not said" when the backend served none: never a zero nobody measured. */
export function Count({ value, testId }: { value: number | null; testId?: string }) {
  if (value === null) return <Absent testId={testId}>not said</Absent>;
  return (
    <span data-testid={testId} className="font-mono text-foreground">
      {value}
    </span>
  );
}

/** What holds `unreadable` (server/assurance.ts rowsOf): a count by list, or NOT_A_LIST for a list that was not one. */
type HoldsUnreadable = { unreadable?: Record<string, number | string> } | null | undefined;

/** Whether the value served for `list` was not a list at all, so none of it could be read. */
export function notAListIn(from: HoldsUnreadable, list: string): boolean {
  return from?.unreadable?.[list] === NOT_A_LIST;
}

/**
 * How many rows of `list` the server could not read (server/assurance.ts rowsOf);
 * 0 when it named none. A list that was not a list at all counts as 1, so that no
 * screen reads it as empty: how many rows it held is not known.
 */
export function unreadableIn(from: HoldsUnreadable, list: string): number {
  if (notAListIn(from, list)) return 1;
  const count = from?.unreadable?.[list];
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? count : 0;
}

/**
 * Rows of a list the backend served that could not be read: counted beside the
 * list, never dropped unsaid. What they held is not shown, since it could not be
 * read. A list served as something that is not a list: "The list could not be
 * read". Nothing when every row was read.
 */
export function UnreadableRows({ from, list, label }: { from: HoldsUnreadable; list: string; label?: string }) {
  const named = label === undefined ? "" : `: ${label}`;
  if (notAListIn(from, list)) {
    return (
      <p className="text-[12px] text-amber-400" data-testid="unreadable-rows" data-list={list} data-count={NOT_A_LIST}>
        The list could not be read{named}
      </p>
    );
  }
  const count = unreadableIn(from, list);
  if (count === 0) return null;
  return (
    <p className="text-[12px] text-amber-400" data-testid="unreadable-rows" data-list={list} data-count={count}>
      {count === 1 ? "1 row" : `${count} rows`} could not be read{named}
    </p>
  );
}

/** A list's name in `unreadable` as a reader says it: "principals.effectiveReach" is "principals › effective reach". */
export function listLabel(list: string): string {
  return list
    .split(".")
    .map((part) => part.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase())
    .join(" › ");
}

/**
 * Every list of a read that has rows the server could not read
 * (server/assurance.ts rowsOf), one named line each: "2 rows could not be read:
 * principals › gaps". The read is shown with the rows that could be read; the
 * rest are said here, never dropped unsaid. Nothing when every row was read.
 * Only `from.unreadable` is read, so any read can be handed in as it came.
 */
export function UnreadableLists({ from }: { from: unknown }) {
  const held = from !== null && typeof from === "object" ? (from as { unreadable?: unknown }).unreadable : undefined;
  if (held === null || typeof held !== "object" || Array.isArray(held)) return null;
  const counted = { unreadable: held as Record<string, number | string> };
  const lists = Object.keys(counted.unreadable).filter((list) => unreadableIn(counted, list) > 0);
  if (lists.length === 0) return null;
  return (
    <div className="mb-2 space-y-0.5" data-testid="unreadable-lists">
      {lists.map((list) => (
        <UnreadableRows key={list} from={counted} list={list} label={listLabel(list)} />
      ))}
    </div>
  );
}

/** A labelled fact on one line. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </div>
  );
}

/** A screen's section: a card with a heading. */
export function Section({
  title,
  icon,
  children,
  testId,
  ruling = false,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  testId?: string;
  ruling?: boolean;
}) {
  return (
    <GlassCard hover={false} glow={false} ruling={ruling} bodyClassName="p-5 space-y-3 text-[13px]" data-testid={testId}>
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-[16px] font-semibold leading-[22px] text-foreground">{title}</h2>
      </div>
      {children}
    </GlassCard>
  );
}

/**
 * What Athena-Backend records and does not serve to this console, named on the
 * screen that would show it, so its absence is never read as an empty record.
 */
export function NotServed({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p
      data-not-served="true"
      data-testid={testId}
      className="rounded-md border border-dashed border-border/70 bg-surface-1/40 px-3 py-2 text-[12px] leading-relaxed text-muted-foreground"
    >
      {children}
    </p>
  );
}

/**
 * A source as a screen may read it. Like lib/loaded.ts, and stricter: data kept
 * on screen from the PREVIOUS key while the next one loads (the app's
 * keepPreviousData default) is another deployment's, so it reads as loading here.
 */
export function served<T>(query: UseQueryResult<T>): Loaded<T> {
  if (query.isError) return { state: "error", message: errorMessage(query.error) };
  if (query.data === undefined || query.isPlaceholderData) return { state: "loading" };
  return { state: "ready", data: query.data };
}

/** What a screen shows while its source is not in hand: reading, or why it could not be read. */
export function NotInHand({ source, what }: { source: Loaded<unknown>; what: string }) {
  if (source.state === "error") {
    return (
      <p data-testid="read-error" className="text-[13px] text-muted-foreground">
        Could not read {what}: {source.message}
      </p>
    );
  }
  return (
    <p data-testid="read-loading" className="text-[13px] text-muted-foreground">
      Reading {what}…
    </p>
  );
}

// ---- the seven-state decision, in the backend's own labels ----

/** athena-backend assurance/models.py Deployment.Decision, value -> label. */
export const DECISION_LABELS: Record<string, string> = {
  ready: "Ready",
  ready_restricted: "Ready with restrictions",
  needs_more_evidence: "Requires additional evidence",
  audit_incomplete: "Audit incomplete",
  needs_remediation: "Requires remediation",
  not_recommended: "Not recommended",
  paused: "Deployment paused",
};

/**
 * How a decision state reads. Only READY is positive, and only as the decision
 * itself: AUDIT_INCOMPLETE says parts of the system were never assessed, and is
 * never drawn as a clear result. A state this console does not know is neutral.
 */
export function decisionTone(state: string | null, { asInput = false } = {}): Tone {
  switch (state) {
    case "ready":
      return asInput ? "info" : "positive";
    case "ready_restricted":
      return "info";
    case "needs_more_evidence":
    case "audit_incomplete":
      return "caution";
    case "needs_remediation":
      return "warning";
    case "not_recommended":
      return "critical";
    default:
      return "neutral";
  }
}

/** A decision state's label: the backend's, the one served beside it, or the raw value marked as unknown here. */
export function decisionLabel(state: string, served?: string | null): string {
  return DECISION_LABELS[state] ?? served ?? `not recognised here: ${state}`;
}

// ---- a tool registration ----

/** The registration kinds that carry a tool contract (athena-backend assurance/tool_contract.py TOOL_KINDS). */
export const TOOL_KINDS = ["tool", "mcp_server", "skill"] as const;

const TOOL_KIND_LABELS: Record<string, string> = { tool: "Tool", mcp_server: "MCP server", skill: "Agent skill" };

export function toolKindLabel(kind: string): string {
  return TOOL_KIND_LABELS[kind] ?? kind;
}

/** A tool as an approval or an effect names it: its kind and its identifier. */
export function ToolName({ kind, identifier }: { kind: string; identifier: string }) {
  return (
    <span className="text-foreground">
      <span className="text-muted-foreground">{toolKindLabel(kind)}</span>{" "}
      {identifier ? <code className="font-mono text-[12px]">{identifier}</code> : <Absent>no identifier</Absent>}
    </span>
  );
}

/** A composition's status census, every status as served with its count. */
export const CENSUS_LABELS: Record<string, string> = {
  held: "Held",
  violated: "Violated",
  incomplete: "Incomplete",
  not_demonstrated: "Not demonstrated",
};

export function censusTone(status: string): Tone {
  if (status === "violated") return "critical";
  if (status === "incomplete" || status === "not_demonstrated") return "caution";
  return "neutral";
}
