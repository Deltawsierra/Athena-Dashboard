/**
 * Costs that rise together: what a person stated of them, in words, and the average and the bad year
 * of the same run with and without it. The words stand for a step that nobody measured here, and it
 * is said so. Where nobody stated anything, a bad year can look better than it is. One statement for
 * one version, before its first run; several links and a common cause are stated on Athena-Backend.
 */
import { useState } from "react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { badYear, figureWords, grouped, joined, type At } from "@/lib/exposure";
import { NOTE, WARN, useForms, type FormWrite } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Form, useFields } from "./forms";
import { Amount, Figures, Known, Modelled, Notes, Panel, Table, TEXT, rowsOf, useRead, useReport } from "./parts";

function Stated({ links }: { links: Doc[] }) {
  return <ul className="space-y-2" data-testid="stated-links">{links.map((one, index) => (
    <li key={index} className={TEXT}><strong>{text(one.cause) !== null ? <>All of these follow “{text(one.cause)}”: {joined(rowsOf(one.follow).map((held) => `${figureWords(held.figure)}, ${text(held.how) ?? "not said how far"}`))}</> : <>{joined(list(one.figures).map(figureWords)).replace(/^./, (letter) => letter.toUpperCase())} rise {text(one.how) ?? "to a degree that is not known"} together</>}.</strong> <span className="text-muted-foreground">Why: <Known value={text(one.because)} /></span></li>
  ))}</ul>;
}

function StateForm({ doc, write }: { doc: Doc; write: FormWrite }) {
  const levels = rowsOf(doc.levels), figures = rowsOf(doc.figures).filter((one) => text(one.figure) !== null), [chosen, choose] = useState<string[]>([]);
  const { form, problem, setProblem, input, select } = useFields({ how: "", because: "" }, write.pending);
  const send = () => {
    if (chosen.length < 2) return setProblem("Choose at least two costs that rise together.");
    if (form.how === "" || form.because.trim() === "") return setProblem("Say how far they rise together, and how you know it.");
    write.send({ links: [{ figures: chosen, how: form.how, because: form.because.trim() }] });
  };
  return (
    <Form write={write} problem={problem} onSend={send} button="State that these rise together" testId="together-form">
      <p className={NOTE}>State only what you have seen. Where nothing is known, state nothing. A version takes one statement, before its first completed run.</p>
      <fieldset className="space-y-1"><legend className="text-[12px] text-muted-foreground">What rises together</legend>{figures.map((one) => { const name = text(one.figure)!; return <label key={name} className="flex items-center gap-2 text-[13px] text-foreground"><input type="checkbox" checked={chosen.includes(name)} disabled={write.pending} onChange={(event) => { setProblem(null); choose(event.target.checked ? [...chosen, name] : chosen.filter((held) => held !== name)); }} data-testid="choose-figure" />{figureWords(name)}</label>; })}</fieldset>
      <div className="grid gap-2 md:grid-cols-2">{select("how", "How far", { "": "Choose one", ...Object.fromEntries(levels.map((one) => [text(one.how) ?? "", `${text(one.how) ?? ""}: ${text(one.means) ?? ""}`])) })}{input("because", "How you know it")}</div>
    </Form>
  );
}

function WithAndWithout({ report }: { report: Doc }) {
  const held = obj(report.together), code = text(inside(report, "currency", "code")), kept = held?.headline === "retained_cash" ? "after insurance" : held?.headline === "gross_cash" ? "before insurance" : "before or after insurance is not known", bad = badYear(inside(report, "summary", "severe_percentile"));
  if (held === null) return <p className={TEXT}>This result does not say whether its costs were drawn together: it was made before that was kept.</p>;
  if (held.stated !== true) return <p className={TEXT} data-testid="drawn-apart"><Known value={text(held.says)} /></p>;
  const sides = [["without_it", "With every cost on its own"], ["with_it", "As it was stated"], ["in_lockstep", "In complete lockstep, a bound"]].filter(([key]) => obj(held[key]) !== null), apart = list(inside(held, "drawn_apart", "figures"));
  return (
    <>
      <Table testId="with-table" caption={`The same simulated years and the same values, ${kept}. Only which year gets which value differs.`} columns={["", "The average year", `The bad year: ${bad}`, "The average of the worst years"]}
        rows={sides.map(([key, words]) => { const side = obj(held[key]); return { key, mark: key === "with_it", cells: [words, <Amount key="m" value={side?.mean} currency={code} />, <Amount key="b" value={side?.severe_plausible} currency={code} />, <Amount key="w" value={side?.worst_years} currency={code} />] }; })} />
      <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><Modelled />Before insurance the average moves by chance in the draw alone. How far a word goes is an assumption: nobody measured it here.</p>
      {rowsOf(held.pairs).map((one, index) => { const far = obj(one.costliest_twentieth); return <p key={index} className={TEXT}>{joined(list(one.figures).map(figureWords))}: of the {typeof far?.draws === "number" ? grouped(String(far.draws)) : "unknown number of"} draws in which the first is in its costliest twentieth, the second is too in {typeof far?.of_them_both === "number" ? grouped(String(far.of_them_both)) : "an unknown number"}.</p>; })}
      {apart.length > 0 && <p className={TEXT}>Not stated: {joined(apart.map(figureWords))}, {text(inside(held, "drawn_apart", "statement")) ?? "drawn on their own"}.</p>}
      {text(held.in_lockstep_means) !== null && <Notes of={[`Lockstep: ${text(held.in_lockstep_means)}`]} />}
    </>
  );
}

export default function Together({ at }: { at: At }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/together`;
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/together`], "which costs rise together", { enabled: at.scenario !== null }), report = useReport(at);
  const forms = useForms({ what: "this statement", recorded: "Recorded by Athena-Backend. The next run of this version is drawn with it.", feeds: url, refused: { together_after_run: "Nothing was recorded: this version has a completed run without the statement. State it on a new version of the scenario.", together_held: "Nothing was recorded: this version holds another statement already. Another one needs a new version." } });
  const statement = obj(read.doc?.statement), linkable = rowsOf(read.doc?.figures);
  return (
    <>
      <Panel title="Which costs rise together?" id="together" says="In a long outage the overtime, the lost sales and the penalties are high at the same time. Say so in words, and the bad year is drawn that way.">
        {forms.became}
        {read.doc === null ? read.instead : statement !== null ? (
          <><Stated links={rowsOf(inside(statement, "said", "links"))} />{statement.verified !== true && <p className={WARN}>It no longer matches its own digest, so it is not used.</p>}<p className={NOTE}>Stated by <Known value={text(statement.by)} />.</p></>
        ) : (
          <>
            <p className={TEXT} data-testid="nothing-stated">Nobody has said which costs rise together: {text(read.doc.without_a_statement) ?? "how they are drawn is not known"}. A bad year can then look better than it is.</p>
            {linkable.length < 2 ? <p className={NOTE}>{text(read.doc.figures_not_known) !== null ? "Which costs could be linked is not known." : "This scenario has fewer than two costs that can be linked."}</p>
              : <OnDemand label="the form to state it" testId="state-it" open={forms.open === "state"} onToggle={forms.toggle("state")}>{() => <StateForm doc={read.doc!} write={forms.form("state", url)} />}</OnDemand>}
          </>
        )}
      </Panel>
      <Panel title="What it does to the figures" id="with-and-without"><Figures read={report}>{(doc) => <WithAndWithout report={doc} />}</Figures></Panel>
    </>
  );
}
