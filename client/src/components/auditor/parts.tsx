/**
 * What the pages under "One workflow, one package" share: the lines of the agreement a test runs under, whether a run
 * counts, and how a page of a list is turned.
 *
 * EVERY SENTENCE IS THE BACKEND'S (athena-backend assurance/records/agreement_words.py) and is drawn whole, in its
 * order and as text. This console adds no word of its own to one, and makes no agreement out of none: what was not
 * said is said to be not known, and a word it does not know stays as it came. No Stop is on these parts.
 */
import type { ReactNode } from "react";
import { Sign } from "@/components/look/marks";
import { NOTE, WARN } from "@/components/records/parts";
import { Absent, Digest, Fact, Moment } from "@/components/authority/parts";
import { answeredFor } from "@/components/authority/history";
import { Pager } from "@/components/asked/FromTheBackend";
import { whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { cn } from "@/lib/utils";

export const LEAD = "text-[13px] leading-relaxed text-foreground [overflow-wrap:anywhere]";
/** Each text of a list; one that is none is said, never dropped. */
export const texts = (value: unknown): string[] => list(value).map((one) => text(one) ?? "one that could not be read");
export const rowsIn = (value: unknown): { rows: Doc[]; unread: number } => {
  const served = list(value).map(obj), rows = served.filter((one): one is Doc => one !== null);
  return { rows, unread: Array.isArray(value) ? served.length - rows.length : 1 };
};
export const Unread = ({ count, what }: { count: number; what: string }) => (count === 0 ? null : <p className={WARN} data-testid="rows-unread">{what}: not all of it could be read.</p>);

/**
 * The first lines wherever a test is spoken of: every one, unchanged and in the order served. The warning that the
 * gate and the agreement differ is drawn as one, to everybody alike. `said` is a record's `now`, or `tested_under`.
 */
export function AgreementLines({ said }: { said: { known?: unknown; lines?: unknown; warning?: unknown } | null }) {
  const lines = texts(said?.lines), warning = text(said?.warning);
  const shown = warning !== null && !lines.includes(warning) ? [warning, ...lines] : lines;
  if (shown.length === 0) return <p className={WARN} data-testid="agreement-lines-unread">Which agreement this system is tested under could not be read. None is to be assumed.</p>;
  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface-0/50 p-4" data-testid="agreement-lines">
      {shown.map((line, i) => (line === warning ? (
        <p key={i} role="note" className="flex gap-2 rounded-md border-2 border-amber-400 p-3 text-[13px] font-semibold leading-relaxed text-amber-400" data-testid="gate-and-agreement-differ">
          <Sign kind="look" className="mt-0.5" /><span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
        </p>
      ) : <p key={i} className={LEAD}>{line}</p>))}
    </div>
  );
}

/** The same lines beside a release decision, which they are no part of. An older backend does not say them. */
export function DecisionTestedUnder({ said }: { said: { known: boolean; lines: string[]; warning: string | null } | undefined }) {
  if (said === undefined) return <p className={NOTE} data-testid="tested-under-not-served">Not known: this Athena-Backend does not say which agreement a test runs under. A newer version does.</p>;
  return <div className="space-y-1" data-testid="decision-tested-under"><AgreementLines said={said} /><p className={NOTE}>This is no part of the decision below.</p></div>;
}

const CONTRACTS = ["A", "B", "crossover"];
/** The agreement by its own name. None is none, with why; one this console does not know stays as it came. */
export function Contract({ value, because }: { value: unknown; because?: unknown }) {
  const served = text(value);
  if (served === null) return <Absent>none: {text(because) ?? "why was not said"}</Absent>;
  return CONTRACTS.includes(served) ? <strong className="text-foreground">{served}</strong> : <span className="text-amber-400">not recognized here: {served}</span>;
}

/** The mode of a gate as the record spells it. */
const MODES: Record<string, string> = { watch_only: "watch only", enforce: "enforce", "not known": "not known" };
export function GateMode({ value }: { value: unknown }) {
  const served = text(value);
  return served === null || served === "not known" ? <Absent>not known</Absent> : <span className="text-foreground">{Object.hasOwn(MODES, served) ? MODES[served] : `not recognized here: ${served}`}</span>;
}

/** What holds now: the lines first, then the record behind them. */
export function AgreementNow({ now }: { now: Doc | null }) {
  const gate = obj(now?.gate), none = text(now?.contract) === null;
  return (
    <div className="space-y-3">
      <AgreementLines said={now} />
      {now !== null && (
        <div className="grid gap-x-6 gap-y-1 md:grid-cols-2" data-testid="agreement-facts">
          <Fact label="Agreement"><Contract value={now.contract} because={now.none_because} /></Fact>
          <Fact label="Gate and agreement differ">{now.differs === true ? <span className="text-amber-400">yes</span> : now.differs === false ? "no" : <Absent>not known</Absent>}</Fact>
          {!none && <Fact label="Holds from"><Moment iso={text(now.holds_from)} /></Fact>}
          {!none && <Fact label="Until"><Moment iso={text(now.until)} absent="no end was agreed" /></Fact>}
          {gate !== null && <Fact label="Newest run that states a mode"><GateMode value={gate.mode} />, <Moment iso={text(gate.at)} absent="when was not said" />, {text(gate.from) ?? "on whose word was not said"}</Fact>}
          {!none && <Fact label="Version"><span className="text-foreground">{whole(now.version) ?? "not said"}</span> <Digest value={text(now.digest)} /></Fact>}
        </div>
      )}
      {text(now?.is_no_permission) !== null && <p className={NOTE} data-testid="no-permission">{text(now?.is_no_permission)}</p>}
    </div>
  );
}

/** One that does not count is drawn quieter, and never hidden. */
export const quiet = (agreement: unknown): string => (obj(agreement)?.counts === false ? "border-dashed [&_.text-foreground]:text-muted-foreground" : "");
/** Whether a run counts as evidence, in the backend's whole sentence, and what it does not show. */
export function RunCounts({ agreement }: { agreement: unknown }) {
  const said = obj(agreement);
  if (said === null) return <p className={NOTE} data-testid="run-counts" data-counts="not known">Whether this counts as evidence under an agreement was not said.</p>;
  return (
    <div className="space-y-0.5" data-testid="run-counts" data-counts={typeof said.counts === "boolean" ? String(said.counts) : "not known"}>
      <p className={cn("text-[12px] font-medium [overflow-wrap:anywhere]", said.counts === true ? "text-foreground" : "text-muted-foreground")}>{text(said.says) ?? "Whether this counts as evidence under an agreement was not said."}</p>
      {[said.gate_says, said.does_not_show].map(text).filter(Boolean).map((line, i) => <p key={i} className={NOTE}>{line}</p>)}
    </div>
  );
}

/** An answer about another system is not drawn as this one's. */
export function OfThisSystem({ served, deployment, children }: { served: unknown; deployment: string | null; children: ReactNode }) {
  return deployment === null || answeredFor(text(served), deployment) ? <>{children}</>
    : <p className={WARN} data-testid="other-deployment">Athena-Backend answered for another deployment, so nothing is shown as this one&apos;s.</p>;
}

/** The buttons of a list that has more pages; where its count was not said, that more may be there. */
export function Turn({ answer, counted, offset, onOffset }: { answer: Doc; counted: string; offset: number; onOffset: (offset: number) => void }) {
  if (whole(answer[counted]) === null) return <p className={WARN}>How many are on record was not said, so there may be more than these.</p>;
  return <Pager answer={{ page_size: answer.page_size, total: answer[counted] }} offset={offset} onOffset={onOffset} />;
}
