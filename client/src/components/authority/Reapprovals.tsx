/**
 * The approvals a stop cancelled, for their approvers to sign again: read from
 * GET /api/action-gate/reapprovals (server/action-gate.ts), which asks the action gate.
 *
 * It needs no deployment and no sign-in to Athena-Backend, so it is drawn without either.
 * An administrator reads it: it names approvers and what they approved. For anyone else
 * nothing is asked.
 *
 * READ, NEVER ACTED ON. It approves nothing and offers no "approve all". It is read when
 * the screen opens and on a press of its own button; it polls nothing, and no Stop and no
 * failsafe control is on it or waits for it.
 *
 * NOT KNOWN IS NEVER NONE. "The gate lists none" is said only when the gate read its rows,
 * listed none and counted none. Each other answer has its own words.
 */
import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import {
  GATE_LATE, GATE_NO_ANSWER, GATE_NOT_CONFIGURED, GATE_NOT_SERVED, GATE_REFUSED_KEY, GATE_TOO_LONG, KEPT_IN_LEDGER, KEPT_IN_MEMORY, REAPPROVAL_CANCELLED,
  REAPPROVAL_NOT_KNOWN,
  type Reapproval, type Reapprovals,
} from "@shared/reapprovals";
import { SamplePanelLabel } from "@/sample";
import { isAdmin } from "@/utils/auth";
import type { PublicUser } from "@shared/schema";
import { Absent, Chip, Fact, NotInHand, Section, ToolName, UnreadableRows, When, served, toolKindLabel, unreadableIn } from "./parts";

const BUTTON = "rounded-md bg-primary/15 px-3 py-1 text-[12px] font-medium text-primary hover:bg-primary/25 disabled:opacity-60";

/** What is true of the list whatever it holds: always on the screen. */
const WHAT_IT_IS =
  "This list approves nothing. Each approver signs again, one at a time, outside this console. A cancelled approval stays listed after it is " +
  "signed again, until it expires, is spent or is revoked. An approval nobody had presented to the gate before the stop is cancelled too, and is not listed.";

/** Each way the list is not in hand, in words; any other code is said with the server's own. */
const NOT_READ: Record<string, string> = {
  [GATE_NOT_CONFIGURED]: "No action gate is set for this console, so this list cannot be read.",
  // A gate with no reviewer role refuses in the same way: it knows no key of that role.
  [GATE_REFUSED_KEY]: "The gate refused this console's key: it is not one the gate knows, or not of its reviewer role. Which approvals a stop cancelled is not known here.",
  [GATE_NOT_SERVED]: "This gate does not serve the list, so which approvals a stop cancelled is not known here.",
  [GATE_NO_ANSWER]: "The gate could not be reached, or its answer stopped before its end, so which approvals a stop cancelled is not known here.",
  [GATE_LATE]: "The gate did not answer in time: read it again. Until it answers, which approvals a stop cancelled is not known here.",
  [GATE_TOO_LONG]: "The gate's answer is longer than this console reads, so which approvals a stop cancelled is not known here.",
};

/** A field as served, or what stands in its place. */
function Said({ from, field, value, none = "not said" }: { from: Reapproval; field: string; value: string | null; none?: string }) {
  if (value !== null) return <span className="text-foreground [overflow-wrap:anywhere]">{value}</span>;
  return from.unreadableFields?.includes(field) ? <span className="text-amber-400">could not be read</span> : <Absent>{none}</Absent>;
}

/** The tool as every screen names one: its kind, then its identifier. "Tool" is the label's own word, so a plain tool goes by its identifier. A part not in hand is said apart. */
function ToolNamed({ entry }: { entry: Reapproval }) {
  const { tool } = entry;
  if (tool === null) return <Said from={entry} field="tool" value={null} />;
  if (tool.kind === "tool" && tool.identifier !== null) return <Said from={entry} field="tool.identifier" value={tool.identifier} />;
  if (tool.kind !== null && tool.identifier !== null) return <ToolName kind={tool.kind} identifier={tool.identifier} />;
  return (
    <>
      <Said from={entry} field="tool.kind" value={tool.kind === null ? null : toolKindLabel(tool.kind)} none="kind not said" />{", "}
      <Said from={entry} field="tool.identifier" value={tool.identifier} none="name not said" />
    </>
  );
}

function StatusChip({ entry }: { entry: Reapproval }) {
  if (entry.status === REAPPROVAL_CANCELLED) return <Chip tone="caution">cancelled by a stop</Chip>;
  if (entry.status === REAPPROVAL_NOT_KNOWN) return <Chip tone="critical">not known: the gate could not read this entry in full</Chip>;
  return <Chip tone="critical">{entry.status === null ? "where it stands was not said" : `not recognised here: ${entry.status}`}</Chip>;
}

function EntryCard({ entry }: { entry: Reapproval }) {
  const { grantedFor } = entry;
  return (
    <li className="space-y-1.5 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-testid="reapproval" data-status={entry.status ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold"><Said from={entry} field="step" value={entry.step} none="no step named" /></h3>
        <StatusChip entry={entry} />
      </div>
      <div className="grid gap-1 md:grid-cols-2">
        <Fact label="Approver"><Said from={entry} field="approver" value={entry.approver} /></Fact>
        <Fact label="Tool"><ToolNamed entry={entry} /></Fact>
        <Fact label="Effect class"><Said from={entry} field="effectClass" value={entry.effectClass} /></Fact>
        <Fact label="Single use">
          <Said from={entry} field="singleUse" value={entry.singleUse === null ? null : entry.singleUse ? "yes" : "no"} />
        </Fact>
        <Fact label="Issued"><Instant from={entry} field="issuedAt" value={entry.issuedAt} /></Fact>
        <Fact label="Expires"><Instant from={entry} field="expiresAt" value={entry.expiresAt} /></Fact>
      </div>
      <Fact label="Granted for action"><Said from={entry} field="grantedFor.action" value={grantedFor.action} /></Fact>
      <Fact label="Granted for resource"><Said from={entry} field="grantedFor.resource" value={grantedFor.resource} /></Fact>
      <Fact label="Granted for destination"><Said from={entry} field="grantedFor.destination" value={grantedFor.destination} /></Fact>
      <Fact label="Approval"><Said from={entry} field="approval" value={entry.approval} none="no id said" /></Fact>
    </li>
  );
}

function Instant({ from, field, value }: { from: Reapproval; field: string; value: string | null }) {
  return value === null ? <Said from={from} field={field} value={null} /> : <When iso={value} />;
}

/** What stands in the list's place when no entry is in it. None only where the gate read its rows and counts none. */
function noEntryWords(data: Reapprovals): string | null {
  if (data.entries.length > 0 || unreadableIn(data, "entries") > 0 || data.rowsUnreadable !== null) return null;
  if (data.total === 0) return "The gate lists no approval that a pause, stand-down or terminate cancelled.";
  return data.total === null ? "The gate listed no approval and did not say how many it counts, so which approvals a stop cancelled is not known."
    : `The gate counts ${data.total} and listed none of them: which they are is not known.`;
}

/** How many entries the gate could not read. It counts them over all it has, so fewer may be on the screen, which is then said. */
function notKnownWords(data: Reapprovals): string | null {
  const { notKnown } = data;
  if (notKnown === null || notKnown === 0) return null;
  const shown = data.entries.filter((entry) => entry.status === REAPPROVAL_NOT_KNOWN).length;
  const words = notKnown === 1 ? "1 entry is not known: the gate could not read it in full." : `${notKnown} entries are not known: the gate could not read them in full.`;
  return shown >= notKnown ? words : `${words} ${shown === 0 ? "None" : shown} of them ${shown > 1 ? "are" : "is"} shown here.`;
}

/** Where the gate keeps what it lists: with memory alone, what went before it started is not there to be listed. */
function keptWords(kept: string | null): string {
  if (kept === KEPT_IN_LEDGER) return "The gate reads these from its ledger file, which outlasts a restart.";
  if (kept === KEPT_IN_MEMORY) return "The gate keeps these in memory: an approval cancelled before the gate last started is not listed.";
  return kept ? `Where the gate keeps these is not recognised here: ${kept}.` : "The gate did not say whether what it lists outlasts a restart.";
}

export function ReapprovalsView({ data }: { data: Reapprovals }) {
  const none = noEntryWords(data);
  const unknown = notKnownWords(data);
  return (
    <div className="space-y-3" data-testid="reapprovals">
      {data.rowsUnreadable !== null && (
        <p className="text-[13px] text-amber-400" data-testid="reapprovals-rows-unreadable">
          The gate could not read its approval rows: which approvals a stop cancelled is not known. It says: {data.rowsUnreadable}
        </p>
      )}
      {data.truncated === true && (
        <p className="text-[12px] text-amber-400" data-testid="reapprovals-truncated">
          Showing the newest {data.returned ?? data.entries.length} of {data.total ?? "more: how many was not said"}.
        </p>
      )}
      {unknown !== null && <p className="text-[12px] text-amber-400" data-testid="reapprovals-not-known">{unknown}</p>}
      {none !== null && <p className="text-[13px] text-muted-foreground" data-testid="reapprovals-none">{none}</p>}
      {data.entries.length > 0 && (
        <ul className="space-y-2">{data.entries.map((entry, i) => <EntryCard key={`${entry.approval}-${i}`} entry={entry} />)}</ul>
      )}
      <UnreadableRows from={data} list="entries" label="cancelled approvals" />
      <p className="text-[11px] text-muted-foreground" data-testid="reapprovals-kept">
        {keptWords(data.rowsKept)} Read at <When iso={data.readAt} />.
      </p>
    </div>
  );
}

/** Whether an answer is the shape this console's server sends. */
function isReapprovals(data: unknown): data is Reapprovals {
  const entries = data !== null && typeof data === "object" ? (data as { entries?: unknown }).entries : undefined;
  return Array.isArray(entries) && entries.every((one) => one !== null && typeof one === "object" && (one as Reapproval).grantedFor !== undefined);
}

function ReapprovalsRead() {
  const query = useQuery<unknown>({ queryKey: ["/api/action-gate/reapprovals"], retry: false, refetchOnMount: "always", refetchOnReconnect: false });
  const source = served(query);
  const code = (query.error as { body?: { code?: unknown } | null } | null)?.body?.code;
  return (
    <div className="space-y-3">
      {source.state === "loading" ? (
        <NotInHand source={source} what="the approvals a stop cancelled" />
      ) : source.state === "ready" && isReapprovals(source.data) ? (
        <ReapprovalsView data={source.data} />
      ) : source.state === "ready" ? (
        <p className="text-[13px] text-amber-400" data-testid="reapprovals-unread">The answer could not be read, so which approvals a stop cancelled is not known here.</p>
      ) : typeof code === "string" && Object.hasOwn(NOT_READ, code) ? (
        <p className="text-[13px] text-amber-400" data-testid="reapprovals-unread" data-code={code}>{NOT_READ[code]}</p>
      ) : (
        <NotInHand source={source} what="the approvals a stop cancelled" />
      )}
      <button type="button" className={BUTTON} data-testid="button-reapprovals-again" disabled={query.isFetching} onClick={() => void query.refetch()}>
        {query.isFetching ? "Reading the gate's list" : "Read again"}
      </button>
    </div>
  );
}

/** `sample`: figures drawn in place of a read. */
export default function ReapprovalsScreen({ sample }: { sample?: Reapprovals }) {
  const session = served(useQuery<{ user?: PublicUser | null }>({ queryKey: ["/api/auth/check"], enabled: sample === undefined }));
  return (
    <Section title="Approvals a stop cancelled" icon={<RotateCcw className="h-4 w-4 text-primary" />} testId="reapprovals-section">
      <p className="text-[12px] text-muted-foreground" data-testid="reapprovals-what-it-is">{WHAT_IT_IS}</p>
      {sample !== undefined ? (
        <>
          <SamplePanelLabel />
          <ReapprovalsView data={sample} />
        </>
      ) : session.state !== "ready" ? (
        <NotInHand source={session} what="who is signed in" />
      ) : isAdmin(session.data.user ?? null) ? (
        <ReapprovalsRead />
      ) : (
        <p className="text-[13px] text-muted-foreground" data-testid="reapprovals-admin-only">Only an administrator reads this list.</p>
      )}
    </Section>
  );
}
