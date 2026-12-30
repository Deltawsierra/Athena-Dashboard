/**
 * "Was this a break-in?": each incident on record of a deployment in three judgments, what happened, who did it and
 * what it did (athena-backend assurance/records/incident_records.py). None is filled in from another, and one that
 * nobody made reads "not known". The sentences are the backend's own. It changes no recommendation, and nothing here
 * stops anything.
 */
import { useState } from "react";
import { Printer, SearchCheck } from "lucide-react";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Moment, Section, type Tone } from "@/components/authority/parts";
import { NOTE, Say, WARN, lines, recordsAt, useAdmin, useForms, type Forms } from "@/components/records/parts";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { FromBackend, Pager, WordBox, useStored } from "./FromTheBackend";
import { KeysOf, KeysSay } from "./IncidentKeys";
import { Looked, Points, Steps, Verdict, type Step } from "./Question";

const ASKED: Record<string, string> = { happened: "what happened", who: "who did it", access: "whether somebody got in", action: "whether something was done" };
const NEXT: Record<string, string> = {
  happened: "Say what happened, by the record that shows it.", access: "Find out whether somebody got in: sign-ins, sessions and keys used at that time.",
  action: "Find out whether something was done: what was sent, changed or read.", who: "Say who did it only on evidence of its own. It may stay not known.",
};
/** The first sentence: from whether somebody got in, and nothing else. */
function verdictOf(record: Doc | null): [string, Tone] {
  const access = text(obj(obj(obj(record?.document)?.effect)?.access)?.answer), happened = obj(obj(record?.document)?.happened);
  if (record === null || text(record.because) !== null) return ["Not known: what is on record of this could not be read.", "neutral"];
  if (record.document === null || record.document === undefined) return ["Not known: nobody has judged this incident yet.", "warning"];
  if (access === null || lines(record.not_known).includes("access")) return [`Not known whether somebody got in${text(happened?.what) === null ? "" : `. What is on record: ${text(happened?.what)!.replace(/-/g, " ")}`}.`, "warning"];
  return [`Whether somebody got in is on record as: ${access.replace(/_/g, " ")}.`, access === "confirmed" ? "critical" : "neutral"];
}

export function IncidentRecord({ incident, deployment, forms, admin }: { incident: Doc; deployment: string; forms: Forms; admin: boolean }) {
  const record = obj(incident.record), beside = obj(incident.beside), subject = obj(incident.subject), times = obj(incident.times), exposure = obj(times?.exposure), word = obj(record?.word);
  const [said, tone] = verdictOf(record), unknown = lines(record?.not_known), ref = text(subject?.ref), kind = text(subject?.kind);
  const steps: Step[] = ["happened", "access", "action", "who"].filter((one) => unknown.includes(one)).map((one) => ({ what: NEXT[one] }));
  const document = obj(record?.document), start = document ?? { happened: obj(record?.unanswered)?.happened, who: obj(record?.unanswered)?.who, effect: { access: obj(record?.unanswered)?.access, action: obj(record?.unanswered)?.action } };
  const key = `${kind} ${ref}`, query = kind === "finding" ? "finding" : "own_incident";
  return (
    <li className="space-y-3 rounded-lg border border-border/60 bg-surface-1/30 p-4" data-testid="incident-record">
      <h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={beside?.title} absent="An incident whose title was not served" /> <span className={NOTE}>{kind === "own_incident" ? "in a product of ours" : "a finding"}</span></h3>
      <Verdict tone={tone}>{said}</Verdict>
      <Looked at={lines(record?.sentences)} not={unknown.map((one) => ASKED[one] ?? one)} />
      <Steps steps={steps} none="Each question about this incident has an answer on record." />
      {list(incident.actions).map(obj).map((action, i) => (
        <section key={i} className="space-y-1">
          <h4 className="text-[13px] font-semibold text-foreground">The action <Say value={action?.action} /></h4>
          <Points title="Four verdicts, each by itself" items={lines(action?.sentences)} none={text(action?.because) ?? "None could be read."} />
          <Points title="To look at" items={list(action?.to_look_at).map(obj).map((one) => text(one?.says) ?? "something that could not be read")} />
        </section>
      ))}
      <KeysSay counts={obj(beside?.keys)} />
      {ref !== null && (kind === "finding" || kind === "own_incident") && obj(beside?.keys) !== null && <OnDemand label="the keys of this incident" testId="incident-keys-of" open={forms.open === `keys ${key}`} onToggle={forms.toggle(`keys ${key}`)}>{() => <KeysOf deployment={deployment} incident={{ kind, ref }} />}</OnDemand>}
      <OnDemand label="how long each step took" testId="incident-times">{() => (
        <div className="space-y-1">
          {list(times?.stages).map(obj).map((stage, i) => <Fact key={i} label={text(stage?.is) ?? "a step"}><Say value={stage?.reads} absent="not known" />{text(stage?.because) === null ? "" : ` (${text(stage?.because)})`}</Fact>)}
          <p className={NOTE}><Say value={exposure?.says} absent="What could still have happened meanwhile is not known." /></p>
        </div>
      )}</OnDemand>
      {list(incident.figures_without_a_label).map(obj).map((figure, i) => <p key={i} className={WARN}>{sentence(`${text(figure?.what) ?? "A figure"}: ${whole(figure?.at_least) ?? "not known"} to ${whole(figure?.at_most) ?? "not known"}. How it is known: not known`)}</p>)}
      {word !== null && <p className={NOTE}>Said by <Say value={word.by} />, <Moment iso={text(word.at)} />.</p>}
      {ref !== null && <a href={recordsAt(deployment, `incident-records?${query}=${encodeURIComponent(ref)}`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline"><Printer className="h-3.5 w-3.5" aria-hidden="true" /> The whole record as served</a>}
      {admin && ref !== null && <OnDemand label="the box to judge it" testId="judge" open={forms.open === key} onToggle={forms.toggle(key)}>{() => (
        <WordBox label="The judgments, as Athena-Backend takes them. Leave out of a first one what nobody knows; a correction names all of them." start={start} again={word !== null} testId="incident-word"
          write={forms.form(key, recordsAt(deployment, "incident-records"))}
          body={(made, why) => ({ subject: { kind, ref }, part: "record", document: made, ...(word === null ? {} : { supersedes: text(word.digest), why }) })} />
      )}</OnDemand>}
    </li>
  );
}

export function IncidentRecords({ answer, deployment, forms, admin }: { answer: Doc; deployment: string; forms: Forms; admin: boolean }) {
  if (!Array.isArray(answer.incidents)) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so what is on record of an incident is not known here.</p>;
  const total = whole(answer.total);
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="incidents-count">{total === null ? "How many incidents are judged here is not known." : total === 0 ? "No incident of this deployment has been judged. That does not say that there was none." : `${total} ${total === 1 ? "incident" : "incidents"} on record.`}</p>
      <ul className="space-y-3">{list(answer.incidents).map(obj).map((one, i) => (one === null ? <li key={i} className={WARN}>An incident that could not be read.</li> : <IncidentRecord key={text(obj(one.subject)?.ref) ?? i} incident={one} deployment={deployment} forms={forms} admin={admin} />))}</ul>
    </div>
  );
}

export default function WasItABreakIn({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0), [typed, setTyped] = useState(""), [finding, setFinding] = useState(""), admin = useAdmin();
  const forms = useForms({
    what: "this", recorded: "Athena-Backend recorded it. The page is read again from it.", feeds: [recordsAt(deployment, "incident-records")],
    refused: { supersedes_not_head: "Not recorded: somebody has said something new of this. It is being read again: read it, then decide." }, changed: ["supersedes_not_head"],
  });
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/incident-records`, { finding, offset: offset === 0 ? "" : offset }]);
  return (
    <Section title="Each incident, in three judgments" icon={<SearchCheck className="h-4 w-4 text-primary" />} testId="was-it-a-break-in">
      <p className={NOTE}>What happened, who did it and what it did are judged one by one. No answer is filled in from another. What is kept: the judgments and their evidence by name, in Athena-Backend. Put in the names of records, never what is in them.</p>
      {forms.became}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); setOffset(0); setFinding(typed.trim()); }}>
        <label className="min-w-0 flex-1 space-y-1 text-[12px] text-muted-foreground"><span>One finding, by its id. It is answered for also where nobody has judged it yet</span><input className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-[12px] text-foreground" value={typed} onChange={(event) => setTyped(event.target.value)} data-testid="incident-finding" /></label>
        <button type="submit" className="rounded-md border border-border px-3 py-1.5 text-[12px] font-medium text-foreground hover:bg-muted">{typed.trim() === "" ? "Show all" : "Show it"}</button>
      </form>
      <FromBackend read={read} what="what is on record of an incident">{(answer) => (
        <><IncidentRecords answer={answer} deployment={deployment} forms={forms} admin={admin} /><Pager answer={answer} offset={offset} onOffset={setOffset} /></>
      )}</FromBackend>
      {!admin && <p className={NOTE}><Chip tone="neutral">Read only</Chip> An administrator records a judgment.</p>}
    </Section>
  );
}
