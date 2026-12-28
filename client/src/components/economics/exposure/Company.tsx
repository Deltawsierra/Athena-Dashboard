/**
 * Several systems of one customer in one figure: what a bad year of all of them together costs, what
 * each adds, the cause they share, and the systems that are not in it, by name where this reader may
 * read them. The bad years of the single systems added up stand beside it as what they are: a wrong
 * sum, for they do not all fall together. Athena-Backend draws the figure; nothing here adds up.
 *
 * Its line counts once a second person confirmed it, and is said to count only where it does.
 */
import { useState } from "react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, directed, grouped, joined, percent, spaced, units, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, FIELD, Labelled, NOTE, WARN, counted, useForms, type FormWrite, type Forms } from "@/components/records/parts";
import CompanyForm from "./CompanyForm";
import ShareBars from "./ShareBars";
import { Amount, Known, Modelled, Notes, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const SMALL = "block text-[12px] font-normal text-muted-foreground";
const LINES = [["before_insurance", "before insurance"], ["after_insurance", "after insurance"]] as const;
type Key = (typeof LINES)[number][0];
const whole = (value: unknown) => (typeof value === "number" ? grouped(String(value)) : "an unknown number");

function Figure({ total, line, words }: { total: Doc; line: Doc; words: string }) {
  const heavy = (one: Doc) => units(one.adds_to_the_worst_years) ?? BigInt(0), systems = rowsOf(line.systems).sort((a, b) => (heavy(a) > heavy(b) ? -1 : heavy(a) < heavy(b) ? 1 : 0));
  const code = text(inside(total, "figures", "currency")), off = directed(line.that_sum_is_off_by), name = (one: Doc) => <Known value={text(one.name)} />;
  return (
    <>
      <div className="grid gap-4 md:grid-cols-3" data-testid="company-figures">
        {([["severe_plausible", "A bad year of all of them together", `${text(inside(total, "figures", "severe_percentile")) === "95" ? "one simulated year in twenty is worse" : "a few simulated years are worse"}, ${words}`],
          ["mean", "The average year", words], ["average_of_the_worst_years", "The average of the worst years", `the worst ${whole(line.worst_years)} of ${whole(line.of_years)} simulated years, ${words}`]] as const).map(([key, title, what]) => (
          <div key={key} className="rounded-lg border border-border/60 p-3"><p className="text-[12px] text-muted-foreground">{title}</p><p className="text-xl font-semibold text-foreground"><Amount value={line[key]} currency={code} why={text(line.mean_undefined)} /></p><p className="text-[12px] text-muted-foreground">{what}</p></div>
        ))}
      </div>
      <div className="space-y-2" data-testid="wrong-sum">
        <h3 className="text-[13px] font-semibold text-foreground">Why not add up the bad year of each system?</h3>
        <ShareBars label="The bad year of all systems together, and the single bad years added up" bars={[
          { key: "right", name: "All systems together", value: line.severe_plausible, shown: <Amount value={line.severe_plausible} currency={code} />, mark: true },
          { key: "wrong", name: "Each one's own bad year, added up", value: line.sum_of_the_single_bad_years, shown: <><Amount value={line.sum_of_the_single_bad_years} currency={code} /><span className={SMALL}>not a figure to use</span></> },
        ]} />
        <p className={TEXT}>{off === null ? "How far that sum is off is not known." : off.way === "none" ? "Here the sum comes to the same." : <>That sum is <Amount value={off.digits} currency={code} /> too {off.way === "more" ? "much, because the bad years do not all fall together" : "little"}.</>}</p>
      </div>
      <div className="space-y-2">
        <h3 className="text-[13px] font-semibold text-foreground">What each system adds to the worst years</h3>
        <ShareBars label="What each system adds to the average of the worst years" testId="adds" bars={systems.map((one, index) => ({ key: text(one.system) ?? String(index), name: name(one), value: one.adds_to_the_worst_years, shown: <Amount value={one.adds_to_the_worst_years} currency={code} /> }))} />
      </div>
      <Table testId="systems-table" caption={`Each system, ${words}. What each adds comes to the whole; the single bad years do not.`} columns={["System", "Its own average year", "Its own bad year", "Adds to the average year", "Adds to the worst years", "A bad year of the others without it"]}
        rows={systems.map((one, index) => ({ key: text(one.system) ?? String(index), cells: [name(one), <Amount key="a" value={inside(one, "alone", "mean")} currency={code} />, <Amount key="b" value={inside(one, "alone", "severe_plausible")} currency={code} />, <Amount key="c" value={one.adds_to_the_average} currency={code} />, <Amount key="d" value={one.adds_to_the_worst_years} currency={code} />, <Amount key="e" value={one.bad_year_of_the_others} currency={code} />] }))} />
    </>
  );
}

function Causes({ total }: { total: Doc }) {
  const causes = rowsOf(total.causes), drawn = rowsOf(inside(total, "figures", "causes")), systemOf = new Map(rowsOf(total.included).map((one) => [one.scenario, one])), names = obj(total.systems) ?? {};
  if (causes.length === 0) return <p className={TEXT} data-testid="no-cause">Nobody named a cause that these systems share, so they are drawn as if they had nothing to do with each other. A bad year can then look better than it is.</p>;
  return <ul className="space-y-3">{causes.map((one, index) => {
    const held = drawn.find((row) => row.key === one.key), of = list(one.applies_to).map((id) => { const row = systemOf.get(id); return `${text(names[text(row?.system) ?? ""]) ?? "a system without a name"} (${text(row?.title) ?? "a scenario without a title"})`; });
    return (
      <li key={index} className={TEXT} data-testid="cause">Shared cause: <strong><Known value={text(one.name)} /></strong>. It hits {of.length === 0 ? "none of them" : joined(of)} at the same time. <span className="text-muted-foreground">Why: <Known value={text(one.because)} />.</span>
        {typeof held?.years_with_one === "number" && <span className={SMALL}>It came in {whole(held.years_with_one)} of {whole(held.of_years)} simulated years, and is one event in each system it hits.</span>}
        {text(one.says) !== null && <span className={SMALL}>{text(one.says)}</span>}</li>
    );
  })}</ul>;
}

function Confirm({ write, digest }: { write: FormWrite; digest: string }) {
  return <div className="space-y-2"><p className={NOTE}>Confirm only if you read this figure, its systems and its line, and did not state it yourself.</p><button type="button" className={BUTTON} disabled={write.busy} onClick={() => write.send({ digest })} data-testid="button-confirm-line">{write.pending ? "Sending…" : "Confirm the line I read"}</button><WhatBecame said={write.said} testId="form-said" /></div>;
}

function Line({ total, forms, url }: { total: Doc; forms: Forms; url: string }) {
  const line = obj(total.line), uuid = text(total.uuid), digest = text(total.digest), key = `confirm ${uuid}`;
  if (line === null) return <p className={TEXT} data-testid="no-line">No line was stated for this figure, so whether it is within what you accept is not known.</p>;
  const verdict = line.over_the_line === true ? "over the line" : line.over_the_line === false ? "under the line" : "not known on which side of the line";
  return (
    <div className="space-y-2" data-testid="line" data-counts={line.counts === true ? "true" : "false"}>
      <p className={TEXT}><strong>Together they are {verdict}.</strong> Accepted: a chance of {percent(line.accepted) ?? "not known"} that a year costs more than <Amount value={line.amount} currency={text(line.currency)} />, {line.measure === "after_insurance" ? "after insurance" : line.measure === "before_insurance" ? "before insurance" : "not said before or after insurance"}. Found: {percent(line.chance) ?? "not known"}, {whole(line.years_above)} of {whole(line.of_years)} simulated years.</p>
      {line.no_policy_so_before_insurance === true && <p className={NOTE}>No policy is in these scenarios, so it was read before insurance.</p>}
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground">{line.counts === true ? <><Chip tone="info">counts</Chip><span>Stated by <Known value={text(line.set_by)} />, confirmed by <Known value={text(line.confirmed_by)} />.</span></> : <><Chip tone="caution">does not count yet</Chip><span>Stated by <Known value={text(line.set_by)} />. It counts once a second person confirmed it.</span></>}</p>
      {line.counts !== true && uuid !== null && digest !== null && <OnDemand label="the confirmation by a second person" testId="confirm-line" open={forms.open === key} onToggle={forms.toggle(key)}>{() => <Confirm digest={digest} write={forms.form(key, `${url}/${encodeURIComponent(uuid)}/confirm`)} />}</OnDemand>}
    </div>
  );
}

/** The systems that are not in the figure: by name where they may be read, else as a number. */
function NotInIt({ said, left = [] }: { said: Doc | null; left?: Doc[] }) {
  const systems = rowsOf(said?.systems), hidden = typeof said?.more_you_may_not_read === "number" ? said.more_you_may_not_read : 0;
  return (
    <div className="space-y-2" data-testid="not-in-it">
      {systems.length + left.length + hidden === 0 ? <p className={TEXT}>Every system of this customer that is known here is in it.</p> : (
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-foreground">
          {systems.map((one, index) => <li key={`s ${index}`}><strong><Known value={text(one.name)} /></strong>: {text(one.why) ?? "why is not known"}</li>)}
          {left.map((one, index) => <li key={`l ${index}`}><strong><Known value={text(one.title)} /></strong>: {text(one.why) ?? "why is not known"}</li>)}
          {hidden > 0 && <li>{counted(hidden, "more system", "more systems")} that you may not read</li>}
        </ul>
      )}
      {text(said?.others_not_looked_at) !== null && <p className={NOTE}>{text(said?.others_not_looked_at)}.</p>}
      {text(said?.how_the_customer_is_known) !== null && <p className={NOTE}>Counted as this customer: {text(said?.how_the_customer_is_known)}.</p>}
    </div>
  );
}

const ASKS = "What would a bad year of the whole company cost?", MEANS = "Several of your systems in one figure. What they share, such as one provider, hits them in the same hour, and a sum of single figures misses that.";
function Total({ total, forms, url }: { total: Doc; forms: Forms; url: string }) {
  const lines = obj(inside(total, "figures", "lines")), held = LINES.filter(([key]) => obj(lines?.[key]) !== null), [picked, pick] = useState<Key | null>(null), now = held.find(([key]) => key === picked) ?? held[0];
  return (
    <>
      <Panel title={ASKS} id="company-total" says={<>{MEANS} Drawn {dayInWords(total.at) ?? "on a day that is not known"} by {text(total.by) ?? "a person not known"}: {text(inside(total, "said", "why")) ?? "why is not known"}.</>}>
        {text(inside(total, "replaced_since", "says")) !== null && <p role="alert" className={WARN}>{text(inside(total, "replaced_since", "says"))}</p>}
        <div className="max-w-3xl space-y-2" data-testid="company-says">{list(total.says).map((one, index) => <p key={index} className={index === 0 ? "text-lg font-semibold leading-relaxed text-foreground" : "text-[15px] leading-relaxed text-foreground"}><Known value={spaced(text(one) ?? "")} /></p>)}</div>
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><Modelled />From {whole(inside(total, "figures", "draws"))} simulated years. Neither a forecast nor a promise.</p>
        {held.length > 1 && <div className="max-w-xs"><Labelled label="Counted"><select className={FIELD} value={now?.[0]} onChange={(event) => pick(event.target.value as Key)} data-testid="company-line">{held.map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled></div>}
        {now === undefined ? <p className={TEXT}>Its figures are not known.</p> : <Figure total={total} line={obj(lines?.[now[0]])!} words={now[1]} />}
      </Panel>
      <Panel title="What do they share?" id="company-causes"><Causes total={total} /></Panel>
      <Panel title="Is it within what we accept?" id="company-accepted"><Line total={total} forms={forms} url={url} /></Panel>
      <Panel title="What is not in this figure" id="company-left-out">
        <NotInIt said={obj(total.not_in_this_figure)} left={rowsOf(total.left_out)} />
        <OnDemand label="what this figure does not say" testId="does-not-say">{() => <Notes of={list(total.does_not_say).map(text)} />}</OnDemand>
      </Panel>
    </>
  );
}

const REFUSED = {
  stated_second_person_required: "Nothing was confirmed: you stated this figure yourself, and nobody confirms what they stated. Give it to somebody else.",
  stated_read_differs: "Nothing was confirmed: it is not what you read any more. It is being read again.",
  company_cause_timed: "Nothing was drawn: a scenario whose events come at frequencies of their own cannot be brought by a shared cause. Leave it out of the cause.",
  company_nothing_to_total: "Nothing was drawn: none of these scenarios has a figure that can be used in this currency.",
};

export default function Company({ at }: { at: At }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/company`;
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/company`], "the figures of several systems together");
  const forms = useForms({ what: "this", recorded: "Recorded by Athena-Backend.", feeds: url, refused: REFUSED, changed: ["stated_read_differs"] });
  const [picked, pick] = useState<string | null>(null);
  const totals = rowsOf(read.doc?.totals), shown = totals.filter((one) => one.shown === true), hidden = totals.filter((one) => one.shown !== true), now = shown.find((one) => one.uuid === picked) ?? shown[0], customer = obj(read.doc?.systems_of_the_customer);
  return (
    <>
      {forms.became}
      {now !== undefined && <Total key={text(now.uuid) ?? ""} total={now} forms={forms} url={url} />}
      <Panel title={now === undefined ? ASKS : "Other figures, and a new one"} id="company" says={now === undefined ? MEANS : undefined}>
        {read.doc === null ? read.instead : (
          <>
            {now === undefined && <><p className={TEXT} data-testid="no-total">No figure of several systems is recorded yet, so what a bad year of all of them costs is not known.</p><h3 className="text-[13px] font-semibold text-foreground">The systems of this customer</h3><ul className="list-disc pl-5 text-[13px] text-foreground">{rowsOf(customer?.systems).map((one, index) => <li key={index}><Known value={text(one.name)} /></li>)}</ul></>}
            {shown.length > 1 && <div className="max-w-md"><Labelled label="Which figure"><select className={FIELD} value={text(now?.uuid) ?? ""} onChange={(event) => pick(event.target.value)} data-testid="field-total">{shown.map((one, index) => <option key={text(one.uuid) ?? index} value={text(one.uuid) ?? ""}>{dayInWords(one.at) ?? "day not known"}: {text(inside(one, "said", "why")) ?? "why is not known"}{index === 0 ? " (the newest)" : ""}</option>)}</select></Labelled></div>}
            {hidden.length > 0 && <p className={NOTE} data-testid="not-shown">{counted(hidden.length, "figure is", "figures are")} not shown to you: {Array.from(new Set(hidden.map((one) => text(one.why) ?? "why is not known"))).join("; ")}.</p>}
            <OnDemand label="the form for a new figure" testId="new-total" open={forms.open === "new"} onToggle={forms.toggle("new")}>{() => <CompanyForm at={at} systems={rowsOf(inside(read.doc, "systems_of_the_customer", "systems"))} kinds={obj(read.doc?.kinds_of_cause) ?? {}} write={forms.form("new", url)} />}</OnDemand>
          </>
        )}
      </Panel>
    </>
  );
}
