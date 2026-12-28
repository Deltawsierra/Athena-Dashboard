/**
 * How often each event comes: its own frequency in the simulated years; the three parts a frequency
 * is counted from, with whether each was measured or is a guess; and the four levels of what the
 * AI may do alone, every line of which is true only if the study holds here. A frequency from
 * records and a level of oversight are long documents: they are shown, and recorded elsewhere.
 */
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { partsOf, percent, rate, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { NOTE } from "@/components/records/parts";
import { Amount, FIGURE, Figures, Known, Notes, Panel, Table, TEXT, economicsAt, useRead, useReport } from "./parts";

const COMES: Record<string, string> = { own_frequency: "at a frequency stated for it", measured_parts: "from the three parts below", scenario_frequency: "at the one frequency of the scenario", together: "together with another event" };
const word = (value: unknown) => (typeof value === "string" ? value.replace(/^ev-/, "").replace(/[-_]/g, " ") : null);
const between = (low: unknown, high: unknown) => `${rate(low) ?? "not known"} to ${rate(high) ?? "not known"}`;

export const Standing = ({ part }: { part: Doc }) => (part.standing === "measured" ? <Chip tone="positive">measured</Chip> : <Chip tone="caution">{part.standing === undefined ? "not known" : "a guess"}</Chip>);

function Events({ report }: { report: Doc }) {
  const occurrence = obj(report.occurrence), events = list(occurrence?.events).map((one) => obj(one) ?? {});
  if (occurrence === null) return <p className={TEXT} data-testid="no-occurrence">Nobody has stated how often each event comes by itself, so every event of this scenario comes together, at its one frequency.</p>;
  return (
    <Table testId="events-table" caption="Each event in the simulated years. The range in brackets is the simulation's own and not the doubt in what it was given. Shares are of the loss kept after insurance."
      columns={["Event", "Times a year", "In how many years it comes", "Share of the expected loss", "Share of the bad years"]}
      rows={events.map((one, index) => ({ key: text(one.event_key) ?? String(index), cells: [
        <><Known value={word(one.event_key)} /><span className="block text-[12px] font-normal text-muted-foreground">{COMES[text(one.comes) ?? ""] ?? "how it comes is not known"}</span></>,
        <><span className={FIGURE}>{rate(one.times_a_year) ?? "not known"}</span> ({between(...(list(one.times_a_year_interval) as [unknown, unknown]))})</>,
        percent(one.years_it_came_in) ?? "not known", percent(one.share_of_total) ?? "not known", percent(one.share_of_bad_years) ?? "not known",
      ] }))} />
  );
}

function Parts({ evidence }: { evidence: Doc }) {
  const statement = obj(evidence.statement);
  if (statement === null) return <p className={TEXT} data-testid="no-evidence">{list(evidence.failed).length > 0 ? "What was stated from records does not verify, so it is not shown." : `Nothing is counted from records for this scenario: ${text(evidence.without_a_statement) ?? "how often it comes rests on what somebody stated"}.`}</p>;
  return (
    <>
      {list(statement.events).map((one, index) => {
        const event = obj(one) ?? {}, parts = partsOf({ events: [event] });
        return (
          <div key={text(event.event_key) ?? index} className="space-y-3" data-testid="evidence-event">
            <h3 className="text-[14px] font-semibold text-foreground"><Known value={word(event.event_key)} />: {rate(event.times_a_year_at_base) ?? "not known"} times a year, from three parts multiplied</h3>
            <div className="grid gap-3 md:grid-cols-3">
              {parts.map((part, at) => (
                <div key={text(part.name) ?? at} className="space-y-2 rounded-lg border border-border p-3" data-testid="evidence-part" data-standing={text(part.standing) ?? "not known"}>
                  <p className="text-[12px] text-muted-foreground"><Known value={text(part.words)} /></p>
                  <p className="flex flex-wrap items-center gap-2 text-2xl font-semibold text-foreground"><span className="tabular-nums">{rate(part.base) ?? "not known"}</span><span className="text-[12px] font-normal leading-none"><Standing part={part} /></span></p>
                  <p className="text-[12px] text-foreground">could be {between(part.low, part.high)}</p>
                  <p className="text-[12px] text-muted-foreground">At its low the event comes {rate(part.frequency_at_low) ?? "an unknown number of"} times a year, at its high {rate(part.frequency_at_high) ?? "an unknown number of"}.</p>
                  <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">Rests on {(text(part.rests_on) ?? "something that was not said").replace(/, sha256:[\s\S]*$/, "")}{text(part.author) !== null && `, by ${text(part.author)}`}. Stated by <Known value={text(part.stated_by)} />.</p>
                  <Notes of={list(part.marks).map(text)} />
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <p className={NOTE}>The widest part moves the figure most: that is what to measure next.</p>
      <Notes of={list(evidence.does_not_say).map(text)} />
    </>
  );
}

/** Why a level has no figure: the run of it was refused, in the backend's words. */
const whyNot = (level: Doc) => (obj(level.refused) === null ? null : `its run was refused (${text(obj(level.refused)?.detail) ?? text(obj(level.refused)?.code) ?? "no reason was served"})`);

function Levels({ report }: { report: Doc }) {
  const oversight = obj(inside(report, "occurrence", "oversight")), code = text(inside(report, "currency", "code")), study = obj(oversight?.study);
  if (oversight === null) return <p className={TEXT} data-testid="no-levels">Nobody has stated how much the AI may do alone in this scenario, so what another level would cost is not known.</p>;
  const levels = list(oversight.levels).map((one) => obj(one) ?? {});
  return (
    <>
      <Table testId="levels-table" caption="Four levels of what the AI may do alone. The marked one is chosen. Amounts are kept after insurance." columns={["Level", "Times as often (middle, and 8 in 10 draws)", "Expected loss a year", "Bad year"]}
        rows={levels.map((one, index) => ({ key: text(one.level) ?? String(index), mark: one.chosen === true, cells: [
          <><span className="block text-[12px] font-normal text-muted-foreground">If the study holds here:</span><Known value={text(one.words)} />{one.chosen === true && <strong> (chosen)</strong>}
            {(text(one.standing) ?? "").startsWith("an assumption") && <span className="block text-[12px] font-normal text-muted-foreground">an assumption, not a finding</span>}</>,
          <>{rate(inside(one, "times_as_often", "p50")) ?? "not known"} ({between(inside(one, "times_as_often", "p10"), inside(one, "times_as_often", "p90"))})</>,
          <Amount key="year" value={inside(one, "figures", "expected_annual_exposure")} currency={code} why={whyNot(one)} />, <Amount key="bad" value={inside(one, "figures", "severe_plausible")} currency={code} why={whyNot(one)} />,
        ] }))} />
      <p className={NOTE}>What the approvals themselves cost is in none of these figures.</p>
      {study !== null && (
        <div className="space-y-1" data-testid="study">
          <h3 className="text-[13px] font-semibold text-foreground">Where the factor comes from, and what it does not show</h3>
          <p className={NOTE}>“<Known value={text(study.title)} />”, <Known value={text(study.where)} />, <span className="break-all">{text(study.address) ?? "address not known"}</span>: in {rate(study.incidents) ?? "an unknown number of"} incidents, <Known value={text(study.finding)} /> (range {between(study.low, study.high)}). It does not show:</p>
          <Notes of={list(study.does_not_show).map(text)} />
        </div>
      )}
    </>
  );
}

export default function HowOften({ at }: { at: At }) {
  const report = useReport(at), evidence = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/frequency-evidence`], "the frequency counted from records", { enabled: at.scenario !== null && report.over });
  return (
    <>
      <Panel title="How often does each event come?" id="often" says="A small mishap that comes often can make most of an ordinary year, and a rare event most of a bad one. This is counted in simulated years; it is not a count of anything that happened.">
        <Figures read={report}>{(doc) => <><Events report={doc} />{inside(doc, "occurrence", "oversight", "moves_the_figure") === true && <p className={NOTE} data-testid="levels-move-it">These counts already include the chosen level of what the AI may do alone, so they can differ from a frequency that was stated for another level.</p>}</>}</Figures>
      </Panel>
      <Panel title="Measured, or a guess?" id="evidence" says="A frequency can be counted from your own records in three parts: how many attempts there are, how many of them succeed, and how many of those do harm. Each part says whether it was measured or is somebody's guess. The weakest part decides how far the figure can be trusted.">
        {evidence.doc === null ? evidence.instead : <Parts evidence={evidence.doc} />}
        <p className={NOTE}>It is stated on Athena-Backend, from measured runs and tests (its frequency-evidence route), before the scenario is first run. This console only shows it.</p>
      </Panel>
      <Panel title="How much may the AI do alone?" id="levels" says="The less a person looks, the more often a failure turns into harm: that is what one study found. Each line below is true only if the study holds here, and nobody has shown that it does.">
        <Figures read={report}>{(doc) => <Levels report={doc} />}</Figures>
        <p className={NOTE}>A level is stated on Athena-Backend with a scenario (its occurrence route). Choosing one here is not possible, and changing it changes no right of the AI.</p>
      </Panel>
    </>
  );
}
