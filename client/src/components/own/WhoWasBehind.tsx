/**
 * Who was behind an incident (athena-backend assurance/records/attribution.py): an address, an account, a tool, a
 * group and a person, side by side. Each stands on evidence of its own and none follows from another, so they are
 * never drawn as a ladder that fills up.
 *
 * THE NAME OF A PERSON is drawn only where the answer holds the yes of a second person that has not ended, given by
 * somebody other than whoever recorded the name. A name that comes without one is not shown, and the page says so.
 * Athena-Backend serves a name to an administrator there alone.
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { known, sentence } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, FIELD, Labelled, NOTE, Say, WARN, recordsAt, type FormWrite, type Forms } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame } from "@/components/authority/recordWrite";
import { Chip, Moment, NotInHand, served } from "@/components/authority/parts";

const STEPS: Record<string, string> = { address: "An address", account: "An account", tool: "A tool", group: "A group", person: "A person" };
/** The longest a yes stands, in days. */
const LONGEST = 90, DAY = 86_400_000;

/** Whether the answer's yes lets a name be drawn: it has not ended, and somebody else recorded the name. */
export function yesStands(yes: Doc | null, word: Doc | null, now = Date.now()): boolean {
  const by = text(yes?.by), until = Date.parse(text(yes?.until) ?? ""), recorder = text(word?.by);
  return by !== null && recorder !== null && by !== recorder && until > now;
}

function StepForm({ subject, step, needs, word, write }: { subject: object; step: string; needs: Doc; word: Doc | null; write: FormWrite }) {
  const [says, setSays] = useState(""), [value, setValue] = useState(""), [why, setWhy] = useState(""), [refs, setRefs] = useState<Record<string, string>>({}), [problem, setProblem] = useState<string | null>(null);
  const named = says === "named", asked = Object.keys(needs);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const missing = says === "" ? "Choose what you say of it." : named && value.trim() === "" ? "Name it." : named && asked.some((one) => (refs[one] ?? "").trim() === "") ? "Each line of evidence is needed, and each for this step by itself."
      : (!named || word !== null) && why.trim() === "" ? "Say why." : null;
    if (missing !== null) return setProblem(missing);
    write.send({ subject, step, says, why: why.trim(), supersedes: text(word?.digest), ...(named ? { value: value.trim(), evidence: asked.map((one) => ({ needs: one, kind: "elsewhere", ref: refs[one].trim() })) } : {}) });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid={`step-form-${step}`}>
      <Labelled label="What do you say of it"><select className={FIELD} value={says} onChange={(e) => { setSays(e.target.value); setProblem(null); }}><option value="">Choose</option><option value="named">I can name it</option><option value="not_known">It is not known</option>{word !== null && <option value="withdrawn">I take back what was said</option>}</select></Labelled>
      {named && <Labelled label={known(STEPS, step) ?? "Its name"}><input className={FIELD} value={value} maxLength={300} onChange={(e) => setValue(e.target.value)} /></Labelled>}
      {named && asked.map((one) => <Labelled key={one} label={`Where is ${text(needs[one]) ?? "the evidence"}`}><input className={FIELD} value={refs[one] ?? ""} maxLength={300} onChange={(e) => setRefs({ ...refs, [one]: e.target.value })} /></Labelled>)}
      {says !== "" && (!named || word !== null) && <Labelled label="Why"><input className={FIELD} value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} /></Labelled>}
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Record this"}</button>
      <WhatBecame said={write.said} testId="step-became" />
    </form>
  );
}

function YesForm({ subject, write }: { subject: object; write: FormWrite }) {
  const [why, setWhy] = useState(""), [days, setDays] = useState("14"), count = Number(days), ready = why.trim() !== "" && Number.isInteger(count) && count >= 1 && count <= LONGEST;
  return (
    <form className="space-y-2" data-testid="yes-form" onSubmit={(event) => { event.preventDefault(); if (ready) write.send({ subject, to: "name_a_person", why: why.trim(), until: new Date(Date.now() + count * DAY - 60_000).toISOString() }); }}>
      <p className={NOTE}>Your yes lets somebody else record the name of a person for this incident. You cannot record it yourself under your own yes.</p>
      <Labelled label="Why"><input className={FIELD} value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} /></Labelled>
      <Labelled label={`For how many days, 1 to ${LONGEST}`}><input className={FIELD} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></Labelled>
      <button type="submit" className={BUTTON} disabled={write.busy || !ready}>{write.pending ? "Recording…" : "Say yes"}</button>
      <WhatBecame said={write.said} testId="yes-became" />
    </form>
  );
}

export function StepsToAPerson({ answer, deployment, forms }: { answer: Doc; deployment: string; forms: Forms }) {
  const steps = list(answer.steps).map(obj), yes = obj(answer.yes_to_naming_a_person), served = obj(answer.subject), subject = { kind: text(served?.kind), ref: text(served?.ref) }, at = `${subject.ref} `;
  return (
    <div className="space-y-3">
      <p className={NOTE}>Each stands on its own evidence. None follows from the one before: an address is not an account, and an account is not a person.</p>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5" data-testid="five-steps">
        {Object.entries(STEPS).map(([step, label]) => {
          const one = steps.find((each) => each?.step === step) ?? null, word = obj(one?.word), value = text(one?.value), reads = text(one?.reads) ?? "not known", evidence = list(one?.evidence).map(obj);
          const held = step === "person" && value !== null && !yesStands(yes, word), key = at + step;
          return (
            <li key={step} className="space-y-1 rounded-md border border-border/60 p-3" data-testid={`behind-${step}`}>
              <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">{label} <Chip tone={reads === "named" ? "info" : "neutral"}>{reads}</Chip></p>
              {held ? <p className={WARN} data-testid="name-held">A name came without the standing yes of a second person, so it is not shown.</p>
                : value !== null && reads === "named" ? <p className="text-[14px] text-foreground [overflow-wrap:anywhere]">{value}</p> : null}
              {!held && text(one?.because) !== null && text(one?.because) !== "" && <p className={NOTE}>{sentence(text(one?.because)!)}</p>}
              {one === null && <p className={NOTE}>This step was not served.</p>}
              {!held && evidence.map((each, i) => <p key={i} className={NOTE}>Shown by: <Say value={each?.ref} />{each?.looked_at_here === true ? "" : ". Nobody looked at it here"}{each?.stands === false && ". It no longer stands"}.</p>)}
              {word !== null && <p className={NOTE}>Said by <Say value={word.by} />, <Moment iso={text(word.at)} /></p>}
              {one !== null && <OnDemand label="the form" testId={`say-${step}`} open={forms.open === key} onToggle={forms.toggle(key)}>{() => <StepForm subject={subject} step={step} needs={obj(one.needs) ?? {}} word={word} write={forms.form(key, recordsAt(deployment, "attributions"))} />}</OnDemand>}
            </li>
          );
        })}
      </ul>
      <p className="text-[12px] text-foreground" data-testid="the-yes">{yes === null ? "Nobody has said yes to naming a person here, so no name can be recorded or shown." : <>Yes to naming a person: <Say value={yes.by} />, until <Moment iso={text(yes.until)} absent="an end that was not said" />.</>}</p>
      <OnDemand label="the form to say yes to naming a person" testId="say-yes" open={forms.open === `${at}yes`} onToggle={forms.toggle(`${at}yes`)}>{() => <YesForm subject={subject} write={forms.form(`${at}yes`, recordsAt(deployment, "attributions/yes"))} />}</OnDemand>
    </div>
  );
}

export default function WhoWasBehind({ deployment, incident, forms }: { deployment: string; incident: string; forms: Forms }) {
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/attributions`, { own_incident: incident }] }), source = served(query);
  if (source.state !== "ready") return <NotInHand source={source} what="who was behind it" />;
  const one = obj(list(obj(source.data)?.incidents)[0]);
  return one === null ? <p className={WARN}>The answer could not be read, so who was behind it is not known here.</p> : <StepsToAPerson answer={one} deployment={deployment} forms={forms} />;
}
