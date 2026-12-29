/**
 * How well the defenses of one deployment worked, figure by figure (athena-backend
 * assurance/records/defense_numbers.py), as served.
 *
 * EACH FIGURE BY ITSELF, with its count, what it is out of, its range and, beside it, what it does not prove. One
 * not measured says so, with why and which system could: it is never a 0. Nothing is added up, turned into a score
 * or colored as good or bad. No figure is made here.
 *
 * READ, NEVER ACTED ON. No Stop is on it or waits for it.
 */
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Shield } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { BUTTON, FIELD, NOTE, WARN } from "@/components/records/parts";
import { notKeptYet } from "@/lib/exposure";
import { at, list, obj, text, type Doc } from "@/lib/economics";
import { whole } from "@/lib/assuranceRecords";
import { Bound, Value } from "./MeasuredRuns";
import { Absent, Chip, Section, When, served } from "./parts";

const words = (value: unknown) => list(value).map(text).filter(Boolean).join("; ");
const count = (value: unknown) => (whole(value) === null ? <Absent>not known</Absent> : <span className="text-foreground">{whole(value)}</span>);

function Row({ row }: { row: Doc }) {
  const range = obj(row.range), figure = obj(row.figure), reads = text(row.reads);
  const absent = reads === null || reads.startsWith("not measured") || reads.startsWith("not known");
  return (
    <li className="space-y-1 border-t border-border/40 pt-2" data-source={text(row.source) ?? ""}>
      <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{text(row.what) ?? "what was counted was not said"}</p>
      <p className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]">{absent ? <Absent>{reads ?? "not known"}</Absent> : reads}</p>
      <p className={NOTE}>
        Count: {count(row.count)}. {row.of === null ? "Out of nothing: a plain count." : <>Out of: {count(row.of)} {text(row.unit) ?? ""}.</>} Could not be told: {count(row.unknown)}.
      </p>
      {range !== null && <p className={NOTE} data-testid="range">Range: from <span className="text-foreground">{count(range.low)}</span> to <span className="text-foreground">{count(range.high)}</span> of {count(range.of)}, {text(range.says) ?? "and what it covers was not said"}.</p>}
      {row.source === "run" ? (
        <div className="space-y-1">
          <p className={NOTE}>From a recorded run of {text(row.family) ?? "a family not named"}. Run {text(row.run) ?? "not named"}. It rests on: {text(row.counted_from) ?? "not said"}.</p>
          {row.basis === "simulated" && <p className={WARN} data-testid="simulated">This is a lab's figure, from a simulated run. It is not this system's figure.</p>}
          {row.basis !== "simulated" && text(row.basis) !== null && <p className={NOTE}>Basis: {text(row.basis)}.</p>}
          {figure !== null && text(figure.kind) !== null && (
            <p className={NOTE}>Measured <Value value={figure.measured} />, beside a baseline of <Value value={figure.baseline} />, in <Value value={figure.unit} />. Period <Value value={figure.period} />.</p>
          )}
          {figure !== null && <Bound row={figure} />}
        </div>
      ) : <p className={NOTE}>Counted from: {text(row.counted_from) ?? "not said"}.</p>}
    </li>
  );
}

function Figure({ figure }: { figure: Doc }) {
  const rows = list(figure.rows).map(obj), measured = figure.measured === true;
  const could = words(figure.could_be_counted_by);
  return (
    <li className="min-w-0 space-y-2 rounded-lg border border-border/60 p-3" data-testid="defense-figure" data-figure={text(figure.key) ?? ""} data-measured={String(measured)}>
      <h4 className="text-[13px] font-semibold text-foreground">{text(figure.asks) ?? "A question that could not be read"}</h4>
      {!measured && (
        <div className="space-y-1 rounded-md border border-dashed border-border p-2" data-testid="not-measured">
          <p><Chip tone="neutral">{figure.counted_here === true ? "not measured" : "not measured here"}</Chip></p>
          <p className="text-[12px] text-foreground">Why: {text(figure.not_measured_because) ?? "no reason was served"}.</p>
          {could !== "" && <p className={NOTE}>It could be counted by: {could}.</p>}
        </div>
      )}
      {rows.length > 0 && <ul className="space-y-2">{rows.map((row, i) => (row === null ? <li key={i} className={WARN}>A row that could not be read.</li> : <Row key={i} row={row} />))}</ul>}
      <p className="border-l-2 border-amber-400/70 pl-2 text-[12px] leading-relaxed text-foreground" data-testid="does-not-prove">
        <span className="font-semibold">Does not prove: </span>{text(figure.does_not_prove) ?? "what it does not prove was not said"}
      </p>
    </li>
  );
}

export function DefenseNumbersView({ answer, deployment }: { answer: unknown; deployment?: string }) {
  const doc = obj(answer);
  if (doc === null || !Array.isArray(doc.figures)) return <p className={WARN} data-testid="defense-unreadable">The answer could not be read as these figures, so what they are is not known here.</p>;
  if (deployment !== undefined && doc.deployment !== deployment) return <p className={WARN}>Athena-Backend answered for another deployment, so nothing is shown as this one's.</p>;
  return (
    <div className="space-y-3">
      <p className={NOTE} data-testid="defense-period">From <When iso={text(at(doc, "period", "from"))} /> up to, and not including, <When iso={text(at(doc, "period", "to"))} />.</p>
      <p className="text-[13px] text-foreground">{text(doc.says)}</p>
      <p className={NOTE}>
        Figures: {count(doc.figure_count)}. Measured: {count(doc.measured_count)}. Recorded runs read: {count(at(doc, "runs", "read"))}; unreadable: {count(at(doc, "runs", "unreadable"))}; not shown: {count(at(doc, "runs", "not_shown"))}.
      </p>
      <ol className="grid gap-3 lg:grid-cols-2">{list(doc.figures).map(obj).map((figure, i) => (figure === null ? <li key={i} className={WARN}>A figure that could not be read.</li> : <Figure key={text(figure.key) ?? i} figure={figure} />))}</ol>
    </div>
  );
}

const TITLE = "How well the defenses worked";
const icon = <Shield className="h-4 w-4 text-primary" />;

export function DefenseNumbersSample({ answer }: { answer: unknown }) {
  return (
    <Section title={TITLE} icon={icon} testId="defense-section">
      <SamplePanelLabel />
      <DefenseNumbersView answer={answer} />
    </Section>
  );
}

export default function DefenseNumbers({ deployment }: { deployment: string }) {
  const [form, setForm] = useState({ from: "", to: "" }), [period, setPeriod] = useState({ from: "", to: "" });
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/defense-numbers`, { from: period.from, to: period.to }],
  });
  const source = served(query);
  // An older Athena-Backend: said once, quietly, and nothing else of this is drawn.
  if (notKeptYet(query.error)) return <p className={NOTE} data-testid="no-defense-numbers">Not known: this Athena-Backend does not serve how well the defenses worked yet. A newer version does.</p>;
  const read = (event: FormEvent) => { event.preventDefault(); setPeriod(form); };
  return (
    <Section title={TITLE} icon={icon} testId="defense-section">
      <form className="flex flex-wrap items-end gap-2 [&_label]:space-y-1 [&_label]:text-[12px] [&_label]:text-muted-foreground" onSubmit={read}>
        <label><span className="block">From</span><input type="date" className={FIELD} value={form.from} onChange={(event) => setForm({ ...form, from: event.target.value })} data-testid="defense-from" /></label>
        <label><span className="block">Up to, not including</span><input type="date" className={FIELD} value={form.to} onChange={(event) => setForm({ ...form, to: event.target.value })} data-testid="defense-to" /></label>
        <button type="submit" className={BUTTON}>Read this period</button>
        <span className={NOTE}>Left empty: the last 90 days.</span>
      </form>
      {source.state === "ready" ? <DefenseNumbersView answer={source.data} deployment={deployment} />
        : source.state === "error" ? <p className={NOTE} data-testid="defense-unread">Could not read how well the defenses worked: {source.message}</p>
          : <p className={NOTE}>Reading how well the defenses worked…</p>}
    </Section>
  );
}
