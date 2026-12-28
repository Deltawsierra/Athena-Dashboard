/**
 * The first range of a confirmed round: the run is started by a person's press and is arithmetic
 * alone, and what came of it is read from the report of the scenario, as every page here reads one.
 * It says at once what its grade means, what would cost nothing in many years, what is left out, and
 * which answer moves the result the most. It is a range to talk about and no budget.
 */
import { list, obj, text, at as inside, type Doc } from "@/lib/economics";
import { badYear, grouped, percent, type At } from "@/lib/exposure";
import { GRADE, askedAs } from "@/lib/firstAnswer";
import { useRecordWrite, WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, NOTE, WARN } from "@/components/records/parts";
import { cn } from "@/lib/utils";
import { Amount, Figures, Modelled, PageLink, Panel, Table, TEXT, rowsOf, useReport } from "./parts";

/** The run draws this many simulated years from this seed, so whoever repeats it finds the same. */
const RUN = { seed: 7, policy: "quick_10k" };

function Range({ report, questions, left }: { report: Doc; questions: Doc[]; left: string[] }) {
  const code = text(inside(report, "currency", "code")), annual = inside(report, "summary", "basis") === "annual_loss", line = obj(inside(report, "summary", "lines", "gross_cash")), one = annual ? obj(inside(report, "summary", "per_occurrence", "gross_cash")) : line;
  const grade = text(report.grade), draws = inside(report, "simulation", "draws"), least = left.length > 0 || inside(report, "summary", "complete") !== true, bad = text(inside(report, "summary", "severe_percentile")) ?? "";
  const none = "it was not worked out", cell = (held: Doc | null, key: string) => <>{least && "at least "}<Amount value={held?.[key]} currency={code} why={text(obj(held?.not_reported)?.[key]) ?? none} /></>;
  const rows: Array<[string, string, JSX.Element]> = [
    ["event", "One such event, on average", cell(one, "mean")], ["event-bad", `One such event, when it goes badly: ${bad === "95" ? "one in twenty costs more" : "few cost more"}`, cell(one, "severe_plausible")],
    ...(annual ? [["year", "An average year", cell(line, "expected_annual_loss")], ["year-90", `A bad year: ${badYear("90")}`, cell(line, "p90")], ["year-bad", `A very bad year: ${badYear(bad)}`, cell(line, "severe_plausible")]] as Array<[string, string, JSX.Element]> : []),
  ];
  const moves = rowsOf(obj(report.sensitivity)?.tornado).slice(0, 3);
  return (
    <div className="space-y-4" data-testid="first-range">
      <Table testId="range-table" caption={`From ${typeof draws === "number" ? grouped(String(draws)) : "an unknown number of"} simulated years, before insurance.`} columns={["What it could cost", "Amount"]} rows={rows.map(([key, words, amount]) => ({ key, mark: key === "year", cells: [words, amount] }))} />
      <p className={TEXT}><Modelled /> {annual && /^0(\.0+)?$/.test(text(line?.p50) ?? "") && <span data-testid="half-nothing">At least half of the simulated years cost nothing, because nothing happened in them.</span>}</p>
      {!annual && <p className={TEXT}>How often it happens is open, so there is a cost for each time and none for a year.</p>}
      {left.length > 0 && <p className={WARN} data-testid="at-least">At least, because these costs are left out: {left.join(", ")}. Nobody knows a figure in them yet. They were not counted as nought.</p>}
      <p className="text-[15px] text-foreground" data-testid="grade"><strong>Grade {grade ?? "not known"}</strong>{grade !== null && Object.hasOwn(GRADE, grade) ? `: ${GRADE[grade]}.` : "."} It is a first range to talk about, and not a figure to budget with.</p>
      {moves.length > 0 && (
        <div data-testid="helps-most"><h3 className="text-[14px] font-semibold text-foreground">What would help most to know better</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-[13px] text-foreground">{moves.map((move, index) => <li key={text(move.name) ?? index}>{askedAs(move.name, questions) ?? "a figure without a name"} <span className="text-muted-foreground">It carries {percent(move.importance) ?? "a share not known"} of what moves the result.</span></li>)}</ol>
        </div>
      )}
      {list(report.limitations).length > 0 && <p className={NOTE}>The whole report lists what this model does not cover.</p>}
    </div>
  );
}

export default function FirstRange({ at, url, confirmed, questions, left }: { at: At; url: string; confirmed: Doc; questions: Doc[]; left: string[] }) {
  const scenario = text(confirmed.scenario), run = text(confirmed.run), of: At = { deployment: at.deployment, scenario, simulation: run }, report = useReport({ ...of, scenario: run === null ? null : scenario });
  const start = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(scenario ?? "")}/simulate`;
  const write = useRecordWrite<Record<string, unknown>>({ what: "the run", recorded: "The run is done.", feeds: [url, "/api/economics/"], refused: {}, onRecorded: () => undefined, send: (body) => [start, body] });
  return (
    <Panel title="A first range" id="range" says="What the answers come to, in many simulated years. Somebody estimated or assumed most of it: nobody measured it.">
      {run === null ? (
        <div className="space-y-2">
          <p className={TEXT}>The scenario is built and was not run yet, so there is no figure.</p>
          <button type="button" className={cn(BUTTON, "px-4 py-2 text-[13px]")} disabled={write.busy || scenario === null} onClick={() => write.send(RUN)} data-testid="button-run">{write.pending ? "Working it out…" : "Work out the first range"}</button>
          {write.pending && <p role="status" className={NOTE}>Athena-Backend draws 10,000 simulated years. This is arithmetic: nothing is scanned.</p>}
        </div>
      ) : <Figures read={report}>{(doc) => <Range report={doc} questions={questions} left={left} />}</Figures>}
      <WhatBecame said={write.said} testId="run-said" />
      {run !== null && <p className="flex flex-wrap gap-4"><PageLink view="glance" at={of}>At a glance</PageLink><PageLink view="report" at={of}>The whole report</PageLink><PageLink view="measure" at={of}>What to measure next</PageLink></p>}
    </Panel>
  );
}
