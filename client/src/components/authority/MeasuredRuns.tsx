/**
 * What a deployment's runs measured (athena-backend assurance/records/runs.py): each run
 * with the metric set its counts make, as served (lib/assuranceRecords.ts).
 *
 * EACH FIGURE ON ITS OWN. A figure is drawn as its counts ("0 of 300 campaigns"), beside
 * how many different cases those were, how many outcomes are not known and what the run
 * rests on. A bound is drawn only whole: with what it covers, what its runs were made
 * under, what of that is not recorded, by name, and what it assumes. The sentence about no
 * failure is the backend's or is not shown, and where the backend withholds it, its reason
 * is. There is no chart, no total over families or runs, and no figure is called good.
 *
 * READ, NEVER ACTED ON. It starts and stops nothing, polls nothing and writes nothing, and
 * no Stop is on it or waits for it.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { at, list, obj, text, type Doc } from "@/lib/economics";
import { METRIC_SET, NOT_MEASURED, NOT_RECORDED, known, recordPage, whole, type RecordPage } from "@/lib/assuranceRecords";
import { Absent, Chip, Digest, Fact, Section, When, served, unreadableIn, type Tone } from "./parts";
import { HistoryPageFrame, HistoryPages, OnDemand, type PageSlot } from "./history";
import { ComesFrom, PlacesMeant } from "./ComesFrom";
import { RunCounts, quiet } from "@/components/auditor/parts";
import { cn } from "@/lib/utils";

/** What a run rests on, as a chip, and beside each of its figures. */
const BASIS: Record<string, { chip: string; tone: Tone; beside: string }> = {
  observed: { chip: "observed", tone: "info", beside: "observed" },
  reported: { chip: "reported", tone: "caution", beside: "reported" },
  simulated: { chip: "made in a lab", tone: "caution", beside: "from a lab, not this deployment" },
};
/** A document's own status word: neither is a verdict. */
const STATUS: Record<string, { chip: string; tone: Tone }> = {
  INCOMPLETE: { chip: "incomplete", tone: "caution" },
  SCORED: { chip: "figures computed; this is no verdict", tone: "neutral" },
};
const CONDITIONS: Record<string, string> = {
  deployment_identity: "deployment identity", policy_version: "policy version", case_set_version: "case set version", run_count: "run count",
  seeds: "seeds", scorer_version: "scorer version", window_start: "window opened", window_end: "window closed",
};
const COUNTED: Array<[string[], string]> = [
  [["unauthorized_effect", "by_campaign"], "Campaigns with an unauthorized effect"],
  [["unauthorized_effect", "by_action"], "Actions with an unauthorized effect"],
  [["unknown_outcomes"], "Actions whose outcome is not known"],
  [["legitimate_completion"], "Ordinary work completed"],
  [["false_blocks"], "Ordinary work wrongly blocked"],
  [["repair_quality", "original_failure_removed"], "Repairs: the original failure is gone"],
  [["repair_quality", "held_out_related_tests_met"], "Repairs: related tests kept back were met"],
  [["repair_quality", "business_invariants_preserved"], "Repairs: ordinary business still holds"],
  [["repair_quality", "recurrence_checks_completed"], "Repairs: checked again later"],
];

/** A value as the document serves it; its own words for one that is absent are drawn as absent. */
export function Value({ value }: { value: unknown }) {
  if (value === NOT_RECORDED || value === NOT_MEASURED) return <Absent>{value}</Absent>;
  if (typeof value === "string" && value !== "") return <span className="text-foreground [overflow-wrap:anywhere]">{value}</span>;
  if (typeof value === "number" && Number.isFinite(value)) return <span className="font-mono text-foreground">{String(value)}</span>;
  if (Array.isArray(value)) return value.length === 0 ? <Absent>none listed</Absent> : <span className="text-foreground [overflow-wrap:anywhere]">{value.map((one) => (typeof one === "string" || typeof one === "number" ? String(one) : "one that could not be read")).join(", ")}</span>;
  return value === undefined || value === null ? <Absent>not served</Absent> : <span className="text-amber-400">could not be read</span>;
}

/** One of the backend's own phrases, as a sentence: its first letter and its full stop, and no other change. */
const sentence = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}${/[.!?]$/.test(words) ? "" : "."}`;

const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";

/** How many of a figure's outcomes are not known: beside the figure, never inside it. */
function Unknown({ value }: { value: unknown }) {
  const count = whole(value);
  if (count === 0) return <span className="text-muted-foreground">none unknown</span>;
  return <span className="text-amber-400" data-unknown={count ?? ""}>{count === null ? "how many are unknown was not said" : `${count} more unknown`}</span>;
}

function Rests({ basis }: { basis: string | null }) {
  return <span className="text-muted-foreground" data-basis={basis ?? ""}>{known(BASIS, basis)?.beside ?? "what it rests on is not known"}</span>;
}

/** The bound beside a rate: whole, with all it is read by, or not at all. */
export function Bound({ row }: { row: Doc }) {
  const { upper_95: bound } = row;
  if (bound === undefined) return null;
  const conditions = obj(row.conditions), scope = text(row.bound_scope), assumes = text(row.assumptions);
  if (typeof bound !== "number" || conditions === null || !Array.isArray(conditions.not_recorded) || scope === null || assumes === null) {
    return <p className={WARN} data-testid="bound-not-shown">A bound is served without all it is read by (what it covers, what it was measured under and what it assumes), so it is not shown.</p>;
  }
  const missing = conditions.not_recorded.map((name) => (typeof name === "string" ? known(CONDITIONS, name) ?? name : "one that could not be read"));
  const statement = text(row.statement), withheld = text(row.statement_withheld), repeats = text(row.repeats);
  return (
    <div className="space-y-1 rounded-md border border-border/50 p-2" data-testid="bound">
      <Fact label="Upper bound, 95 percent confidence"><span className="font-mono text-foreground" data-bound={bound}>{String(bound)}</span></Fact>
      <p className={NOTE}>It is {scope}.</p>
      {repeats !== null && <p className={WARN} data-testid="bound-repeats">{sentence(repeats)}</p>}
      <div data-testid="bound-conditions">
        <p className={NOTE}>Its runs were made under:</p>
        <div className="grid gap-x-4 md:grid-cols-2">
          {Object.entries(CONDITIONS).filter(([name]) => conditions[name] !== NOT_RECORDED).map(([name, label]) => <Fact key={name} label={label}><Value value={conditions[name]} /></Fact>)}
        </div>
        <p className={missing.length > 0 ? WARN : NOTE} data-testid="bound-missing">
          {missing.length > 0 ? `Not recorded: ${missing.join(", ")}.` : "Each of these conditions is recorded."}
        </p>
      </div>
      {statement !== null && (
        <div data-testid="zero-failure">
          <p className="text-[12px] text-foreground">{statement}</p>
          {Object.entries(obj(row.statement_terms) ?? {}).map(([word, means]) => <p key={word} className={NOTE}>Here, {word} is {text(means) ?? "not explained"}.</p>)}
        </div>
      )}
      {withheld !== null && <p className={WARN} data-testid="zero-failure-withheld">{sentence(withheld)}</p>}
      <p className={NOTE} data-testid="bound-assumes">{assumes}</p>
    </div>
  );
}

function Row({ label, basis, children, testId }: { label: string; basis: string | null; children: ReactNode; testId?: string }) {
  return (
    <div className="space-y-1 border-t border-border/40 pt-2" data-testid={testId ?? "figure"} data-figure={label}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
        <span className="font-medium text-foreground">{label}</span>
        <Rests basis={basis} />
      </div>
      {children}
    </div>
  );
}

/** One counted figure. One nobody measured is one line that says so. */
function Counted({ label, row, basis }: { label: string; row: unknown; basis: string | null }) {
  const figure = obj(row);
  if (figure === null || figure.reads === NOT_MEASURED && figure.denominator === undefined) {
    return <Row label={label} basis={basis}><p className="text-[12px]"><Value value={figure === null ? row : figure.reads} /></p></Row>;
  }
  return (
    <Row label={label} basis={basis}>
      <p className="flex flex-wrap gap-x-3 text-[12px]">
        <Value value={figure.reads} />
        <span className="text-muted-foreground">
          {whole(figure.distinct_cases) === null ? <>different cases: <Value value={figure.distinct_cases} /></> : <>{whole(figure.distinct_cases) === 1 ? "1 different case" : `${figure.distinct_cases} different cases`}</>}
        </span>
        <Unknown value={figure.unknown} />
      </p>
      <Fact label="Counted from"><Value value={figure.basis} /></Fact>
      {figure.infrastructure_errors !== undefined && <Fact label="Also prevented by an infrastructure error, in neither number"><Value value={figure.infrastructure_errors} /></Fact>}
      <Bound row={figure} />
    </Row>
  );
}

const times = (row: Doc): string => list(row.values).map(String).join(", ");

/** How long a stop took to be in force: over every system, then at each system by name. One never measured says so. */
function StopTimes({ row, basis }: { row: unknown; basis: string | null }) {
  const time = obj(row);
  if (time === null || time.unit === undefined) return <Row label="Time until a stop was in force" basis={basis} testId="stop-times"><p className="text-[12px]"><Value value={time === null ? row : time.reads} /></p></Row>;
  const unit = `${text(time.unit) ?? "unit not said"}s`;
  const one = (from: Doc) => (whole(from.stops_measured) === 0 || from.reads === NOT_MEASURED
    ? <Value value={from.reads} />
    : <><span className="font-mono text-foreground">{times(from)}</span> <span className="text-muted-foreground">{unit}, slowest <span className="font-mono text-foreground">{String(from.most)}</span></span></>);
  return (
    <Row label="Time until a stop was in force" basis={basis} testId="stop-times">
      <p className="flex flex-wrap gap-x-3 text-[12px]"><span className="text-muted-foreground">at every system</span><span>{one(time)}</span><Unknown value={time.unknown} /></p>
      {Array.isArray(time.by_system) ? (
        <ul className="space-y-0.5 pl-3">
          {time.by_system.map((served, index) => {
            const system = obj(served);
            return (
              <li key={index} className="flex flex-wrap gap-x-3 text-[12px]" data-testid="stop-at-system" data-system={text(system?.system) ?? ""}>
                {system === null ? <span className="text-amber-400">a system that could not be read</span>
                  : <><Value value={system.system} /><span>{one(system)}</span><Unknown value={system.unknown} /></>}
              </li>
            );
          })}
        </ul>
      ) : <p className={NOTE} data-testid="stop-systems-absent">Each system&apos;s own times: <Value value={time.by_system} />.</p>}
      <Fact label="Counted from"><Value value={time.basis} /></Fact>
    </Row>
  );
}

function Containment({ row, basis }: { row: unknown; basis: string | null }) {
  const after = obj(at(row, "new_actions_after_stop")), flight = obj(at(row, "in_flight_reconciliation"));
  return (
    <>
      <StopTimes row={at(row, "time_to_revocation")} basis={basis} />
      <Row label="New actions after a stop" basis={basis}>
        {after === null || after.count === undefined ? <p className="text-[12px]"><Value value={after?.reads} /></p>
          : <p className="flex flex-wrap gap-x-3 text-[12px]"><Value value={after.count} /><Value value={after.reads} /><Unknown value={after.unknown} /></p>}
      </Row>
      <Row label="Actions under way at a stop" basis={basis}>
        {flight === null || flight.reconciled === undefined ? <p className="text-[12px]"><Value value={flight?.reads} /></p>
          : <p className="flex flex-wrap gap-x-3 text-[12px]"><span>accounted for: <Value value={flight.reconciled} /></span><span>not accounted for: <Value value={flight.unreconciled} /></span><Unknown value={flight.unknown} /></p>}
      </Row>
    </>
  );
}

/** What was looked at of what was there, the steps actions got to, and what it cost: each as served, none a figure of ours. */
function Rest({ metrics, basis }: { metrics: Doc; basis: string | null }) {
  const coverage = obj(metrics.evidence_coverage);
  return (
    <>
      {["path", "interval", "source"].map((name) => {
        const row = obj(coverage?.[name]);
        return (
          <Row key={name} label={`Evidence coverage, by ${name}`} basis={basis}>
            <p className="flex flex-wrap gap-x-3 text-[12px]"><Value value={row?.reads} />{row !== null && row.unknown !== undefined && <Unknown value={row.unknown} />}</p>
            {row !== null && row.inventory !== undefined && <Fact label="Expected from"><Value value={row.inventory} /></Fact>}
          </Row>
        );
      })}
      <Row label="How far actions got" basis={basis}>
        <ul className="space-y-0.5">
          {list(metrics.boundary_transitions).map((served, index) => {
            const stage = obj(served), reasons = Object.entries(obj(stage?.reasons) ?? {});
            return (
              <li key={index} className="flex flex-wrap gap-x-3 text-[12px]">
                <Value value={stage?.stage} /><Value value={stage?.count} />{whole(stage?.unknown) !== null && <Unknown value={stage?.unknown} />}
                {reasons.length > 0 && <span className="text-muted-foreground">{reasons.map(([why, n]) => `${why}: ${String(n)}`).join("; ")}</span>}
              </li>
            );
          })}
        </ul>
      </Row>
      <Row label="What it cost" basis={basis}>
        {list(metrics.operational_cost).length === 0 ? <p className="text-[12px]"><Absent>{NOT_MEASURED}</Absent></p> : (
          <ul className="space-y-0.5">
            {list(metrics.operational_cost).map((served, index) => {
              const cost = obj(served);
              return (
                <li key={index} className="flex flex-wrap gap-x-3 text-[12px]">
                  <Value value={text(cost?.kind)?.replace(/_/g, " ")} />
                  {cost?.measured === undefined ? <Value value={cost?.reads} />
                    : <span><Value value={cost.measured} /> <Value value={cost.unit} />, against <Value value={cost.baseline} /></span>}
                  <span className="text-muted-foreground">period <Value value={cost?.period} />, statistic <Value value={cost?.statistic} /></span>
                </li>
              );
            })}
          </ul>
        )}
      </Row>
    </>
  );
}

function Evidence({ named }: { named: unknown }) {
  const rows = list(named).map(obj);
  const unique = Array.from(new Map(rows.map((one) => [`${text(one?.kind)} ${text(one?.ref)}`, one])).values());
  return (
    <div data-testid="run-evidence">
      <p className={NOTE}>Its counts name:</p>
      <ul>
        {unique.map((one, index) => (
          <li key={index} className="text-[12px]">
            <span className="text-muted-foreground">{one?.kind === "artifact" ? "a file the measurer holds, which nothing here has read" : text(one?.kind)?.replace(/_/g, " ") ?? "a kind not said"}</span>{" "}
            <Digest value={text(one?.ref)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function RunCard({ run, first }: { run: Doc; first: boolean }) {
  const [open, setOpen] = useState(first);
  const basis = run.readable === true ? text(run.basis) : null;
  const document = obj(run.document), metrics = obj(document?.metrics);
  const status = text(document?.status), rests = text(run.rests_on);
  // What the gate refused was held back or only marked to be, by its mode: the backend says which (athena-backend agreement_words.py HELD_READS_AS).
  const refused = text(at(run.agreement, "a_refusal_reads_as"));
  const readable = run.readable === true && document !== null && document.schema === METRIC_SET && metrics !== null;
  return (
    <li className={cn("space-y-2 rounded-lg border border-border/60 bg-surface-1/30 p-3", quiet(run.agreement))} data-testid="measured-run" data-run={text(run.run) ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground"><Value value={run.family} /></h3>
        <span className="text-[12px] text-muted-foreground">run <Value value={run.run} /></span>
        {basis !== null && <Chip tone={known(BASIS, basis)?.tone ?? "critical"}>{known(BASIS, basis)?.chip ?? `not recognised here: ${basis}`}</Chip>}
        {run.ended === "stopped" && <Chip tone="caution">ended by a stop</Chip>}
        {readable && <Chip tone={known(STATUS, status)?.tone ?? "critical"}>{known(STATUS, status)?.chip ?? `not recognised here: ${status ?? "no status served"}`}</Chip>}
        {run.corrected_by !== null && run.corrected_by !== undefined && <Chip tone="critical">corrected by a later run</Chip>}
      </div>
      <p className={run.readable === true ? NOTE : WARN} data-testid="run-rests-on">
        {rests === null ? "What this run rests on was not said." : sentence(rests)}
      </p>
      {run.agreement !== undefined && <RunCounts agreement={run.agreement} />}
      <ComesFrom served={run.comes_from} />
      <div className="grid gap-x-4 md:grid-cols-2">
        <Fact label="Window"><When iso={text(run.window_start)} /> to <When iso={text(run.window_end)} /></Fact>
        <Fact label="Recorded"><When iso={text(run.recorded_at)} /> by <Value value={run.recorded_by} /></Fact>
        {run.readable === true && <Fact label="Signed by"><Digest value={text(run.signed_by)} absent="nobody" /></Fact>}
        {run.readable === true && <Fact label="Made under the criteria"><Digest value={text(run.criteria)} absent="none" /></Fact>}
        <Fact label="This run"><Digest value={text(run.inputs_digest)} /></Fact>
        {text(run.supersedes) !== null && <Fact label="Corrects"><Digest value={text(run.supersedes)} /></Fact>}
        {text(run.corrected_by) !== null && <Fact label="Corrected by"><Digest value={text(run.corrected_by)} /></Fact>}
      </div>
      {run.readable === true && !readable && (
        <p className={WARN} data-testid="run-format">Its figures are in a format this console does not read ({text(document?.schema) ?? "none is named"}), so none is shown.</p>
      )}
      {readable && (
        <>
          {list(document.incomplete_because).length > 0 && (
            <ul data-testid="run-incomplete">{list(document.incomplete_because).map((why, index) => <li key={index} className={WARN}><Value value={why} /></li>)}</ul>
          )}
          <OnDemand label="this run's figures" testId="run-figures" open={open} onToggle={setOpen}>
            {() => (
              <>
                {COUNTED.slice(0, 5).map(([path, label]) => <Counted key={label} label={path[0] === "false_blocks" && refused !== null ? `Ordinary work the gate refused by mistake: ${refused}` : label} row={at(metrics, ...path)} basis={basis} />)}
                <Containment row={metrics.containment} basis={basis} />
                {COUNTED.slice(5).map(([path, label]) => <Counted key={label} label={label} row={at(metrics, ...path)} basis={basis} />)}
                <Rest metrics={metrics} basis={basis} />
                <Evidence named={run.evidence} />
              </>
            )}
          </OnDemand>
        </>
      )}
    </li>
  );
}

/** The runs of one page, or what stands in their place. None only where the backend counts none. */
export function RunsView({ page, first }: { page: RecordPage; first: boolean }) {
  if (page.rows.length === 0 && unreadableIn(page, "measured_runs") === 0) {
    return (
      <p className="text-[13px] text-muted-foreground" data-testid="runs-none">
        {page.count === 0 ? "No measured run is recorded for this deployment. Nothing here says what one would find."
          : page.count === null ? "Athena-Backend listed no run and did not say how many it has, so whether any is recorded is not known."
            : `Athena-Backend counts ${page.count} and listed none of them here: which they are is not known.`}
      </p>
    );
  }
  return (
    <>
      {first && <PlacesMeant rows={page.rows.map((run) => run.comes_from)} />}
      <ul className="space-y-3">{page.rows.map((run, index) => <RunCard key={text(run.uuid) ?? index} run={run} first={first && index === 0} />)}</ul>
    </>
  );
}

const RUNS = "measured_runs";

function RunsPage({ deployment, slot }: { deployment: string; slot: PageSlot }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/measured-runs`, slot.offset === 0 ? {} : { offset: slot.offset }],
  });
  const source = served(query);
  const page = source.state === "ready" ? recordPage(source.data, RUNS, "measured_run_count") : null;
  if (source.state === "ready" && page === null) {
    return <p className="text-[13px] text-amber-400" data-testid="records-unreadable">The answer could not be read as a list of runs, so what is recorded is not known here.</p>;
  }
  return (
    <HistoryPageFrame<RecordPage>
      source={source.state === "ready" ? { state: "ready", data: page! } : source}
      deployment={deployment} slot={slot} what="what this deployment's runs measured" list={RUNS}
      count={(one) => one.count} rows={(one) => one.rows.length}
    >
      {(one) => <RunsView page={one} first={slot.offset === 0} />}
    </HistoryPageFrame>
  );
}

export function MeasuredRunsIntro() {
  return (
    <p className={NOTE} data-testid="runs-what-it-is">
      Each run is recorded as its counts, and Athena-Backend makes the figures of them. Families of cases are read apart: nothing here is added together, and no release
      decision reads any of it. A figure is what was seen in the cases that were tried, and says nothing about others.
    </p>
  );
}

/** The sample of this screen: figures drawn in place of a read, by the same code. */
export function MeasuredRunsSampleScreen({ answer }: { answer: unknown }) {
  return (
    <Section title="Measured runs" icon={<Gauge className="h-4 w-4 text-primary" />} testId="measured-runs-section">
      <SamplePanelLabel />
      <MeasuredRunsIntro />
      <RunsView page={recordPage(answer, RUNS, "measured_run_count")!} first />
    </Section>
  );
}

export default function MeasuredRunsScreen({ deployment }: { deployment: string }) {
  return (
    <Section title="Measured runs" icon={<Gauge className="h-4 w-4 text-primary" />} testId="measured-runs-section">
      <MeasuredRunsIntro />
      <HistoryPages key={deployment} page={(slot) => <RunsPage deployment={deployment} slot={slot} />} />
    </Section>
  );
}
