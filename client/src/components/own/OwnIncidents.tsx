/**
 * Incidents in our own products (athena-backend assurance/records/own_incidents.py): eight stages, each said by
 * itself; what was expected to report, and whether it did; which jobs were waiting; and, on demand, who was behind
 * it. It is no finding about the customer's systems, and stands on no page of findings.
 *
 * NO STAGE FOLLOWS FROM ANOTHER, and one that nobody has said reads "not known", also where the answer leaves it
 * out. A product that serves again without a stage before it is shown as a warning. The last four stages are said to
 * be reached only on fresh evidence: Athena-Backend judges it, and whether it came from a cache is asked of the
 * person, never filled in. No Stop is on this page or waits for it, and it stops and restores nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Printer, ShieldAlert } from "lucide-react";
import { known, sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, counted, recordsAt, useForms, type FormWrite, type Forms } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame } from "@/components/authority/recordWrite";
import { Chip, Fact, Moment, NotInHand, Section, served, type Tone } from "@/components/authority/parts";
import { KeysOf } from "@/components/asked/IncidentKeys";
import WhoWasBehind from "./WhoWasBehind";

const LIST = "own-incidents";
export const STAGES: Record<string, string> = {
  suspected: "Somebody suspected it", seen: "It was seen, by a person or by something of ours that watches", attempted: "Something was tried against our product", done: "What was tried had an effect",
  stopped: "What was doing it was stopped", contained: "It cannot reach further", checked: "The parts it could have touched were looked at", back_in_service: "Our product serves again",
};
const PUT_RIGHT = ["stopped", "contained", "checked", "back_in_service"];
const OURS: Record<string, string> = { gateway: "The gateway", backend: "Athena-Backend", engine: "An engine", worker: "A worker", console: "This console", collector: "A collector", signing_key: "A signing key", library: "A library of ours", other: "Another part of ours" };
const CAME: Record<string, string> = { came: "came", did_not_come: "did not come", not_known: "not known" };
const JOB: Record<string, string> = { waiting: "waiting", done_since: "done since", lost: "lost", not_known: "not known" };
const REFUSED: Record<string, string> = {
  supersedes_not_head: "Not recorded: somebody has said something new of this. It is being read again: read it, then decide.",
  raced: "Not recorded: another word was recorded at the same moment. It is being read again: read it first.",
  yes_missing: "Not recorded: the name of a person is recorded only under the yes of somebody who is not the one recording it.",
};
const CHANGED = ["supersedes_not_head", "raced"];
const TEXT = "text-[13px] text-foreground [overflow-wrap:anywhere]", HEAD = "text-[13px] font-semibold text-foreground";
export const toneOf = (reads: string | null): Tone => (reads === "yes" || reads === "named" ? "info" : reads === "no" ? "warning" : "neutral");
/** The moment a person typed, in the form Athena-Backend reads: microseconds, in UTC. */
const micro = (local: string): string | null => (local === "" || Number.isNaN(new Date(local).getTime()) ? null : new Date(local).toISOString().replace(/Z$/, "000Z"));

function StageForm({ incident, stage, word, asks, write }: { incident: string; stage: string; word: Doc | null; asks: Doc | null; write: FormWrite }) {
  const [form, setForm] = useState({ says: "", what: "", at: "", why: "", evidence: "", observed: "", cache: "" }), [problem, setProblem] = useState<string | null>(null);
  const put = (some: Partial<typeof form>) => { setForm({ ...form, ...some }); setProblem(null); };
  const reached = form.says === "reached", needs = PUT_RIGHT.includes(stage), operation = text(obj(asks?.operations)?.[stage]), generation = whole(asks?.generation);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const observed = micro(form.observed);
    const missing = form.says === "" ? "Choose what you say of it." : reached && form.what.trim() === "" ? "Say what happened."
      : (!reached || word !== null) && form.why.trim() === "" ? (reached ? "Say why this replaces the word on record." : "Say why, or what is known.")
        : reached && needs && (operation === null || generation === null) ? "What the evidence has to name was not served: read the page again."
          : reached && needs && (form.evidence.trim() === "" || observed === null || form.cache === "") ? "This stage needs evidence: what it is, when it was seen, and whether it came from a cache." : null;
    if (missing !== null) return setProblem(missing);
    const supersedes = text(word?.digest), why = form.why.trim();
    if (!reached) return write.send({ incident, part: stage, says: form.says, why, supersedes });
    const at = form.at === "" || Number.isNaN(new Date(form.at).getTime()) ? null : new Date(form.at).toISOString();
    write.send({ incident, part: stage, says: "reached", why, supersedes, document: { what: form.what.trim(), at, evidence: needs ? [{ what: form.evidence.trim(), operation, generation, observed_at: observed, from_cache: form.cache === "yes" }] : [] } });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid={`stage-form-${stage}`}>
      <Labelled label="What do you say of it"><select className={FIELD} value={form.says} onChange={(e) => put({ says: e.target.value })} data-testid="stage-says"><option value="">Choose</option><option value="reached">Yes, it happened</option><option value="not_reached">No</option><option value="not_known">It is not known</option></select></Labelled>
      {reached && <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="What happened"><input className={FIELD} value={form.what} maxLength={1000} onChange={(e) => put({ what: e.target.value })} data-testid="stage-what" /></Labelled>
        <Labelled label="When (your time). Leave it empty if it is not known"><input className={FIELD} type="datetime-local" value={form.at} onChange={(e) => put({ at: e.target.value })} /></Labelled>
      </div>}
      {reached && needs && <div className="grid gap-2 md:grid-cols-3">
        <Labelled label="The evidence for this stage"><input className={FIELD} value={form.evidence} maxLength={1000} onChange={(e) => put({ evidence: e.target.value })} data-testid="stage-evidence" /></Labelled>
        <Labelled label="When it was seen (your time)"><input className={FIELD} type="datetime-local" step={1} value={form.observed} onChange={(e) => put({ observed: e.target.value })} data-testid="stage-observed" /></Labelled>
        <Labelled label="Did it come from a cache"><select className={FIELD} value={form.cache} onChange={(e) => put({ cache: e.target.value })} data-testid="stage-cache"><option value="">Choose</option><option value="no">No, it was read just then</option><option value="yes">Yes</option></select></Labelled>
      </div>}
      {(form.says !== "" && (!reached || word !== null)) && <Labelled label={reached ? "Why this replaces the word on record" : "Why, or what is known"}><input className={FIELD} value={form.why} maxLength={1000} onChange={(e) => put({ why: e.target.value })} data-testid="stage-why" /></Labelled>}
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid="button-stage">{write.pending ? "Recording…" : "Record this"}</button>
      <WhatBecame said={write.said} testId="stage-became" />
    </form>
  );
}

function Stages({ incident, id, url, forms }: { incident: Doc; id: string | null; url: string; forms: Forms }) {
  const stages = list(incident.stages).map(obj);
  return (
    <ol className="space-y-2" data-testid="stages">
      {Object.entries(STAGES).map(([name, is]) => {
        const one = stages.find((each) => each?.stage === name) ?? null, reads = text(one?.reads), evidence = list(one?.evidence).map(obj), key = `${id} ${name}`, word = obj(one?.word);
        return (
          <li key={name} className="space-y-1 border-l-2 border-border pl-3" data-testid={`stage-${name}`} data-reads={reads ?? "not known"}>
            <p className="flex flex-wrap items-center gap-2"><span className={HEAD}>{is}</span><Chip tone={toneOf(reads)}>{reads ?? "not known"}</Chip></p>
            <p className={NOTE}>{one === null ? "This stage was not served." : <>{sentence(text(one.because) ?? "why was not said")}{reads === "yes" && (text(one.at) === null ? " When is not known." : <> At <Moment iso={text(one.at)} />.</>)}{word !== null && <> Said by <Say value={word.by} />, <Moment iso={text(word.at)} />.</>}</>}</p>
            {evidence.map((each, i) => <p key={i} className={NOTE}>Rests on: <Say value={each?.what} absent="evidence that was not named" />, seen <Moment iso={text(each?.observed_at)} />{each?.from_cache === true ? ", from a cache" : ""}. {each?.answer === "admitted" ? "It counts." : `It does not count: ${text(each?.answer) ?? "why was not said"}.`}</p>)}
            {id !== null && <OnDemand label="the form" testId={`say-${name}`} open={forms.open === key} onToggle={forms.toggle(key)}>{() => <StageForm incident={id} stage={name} word={word} asks={obj(incident.evidence_asks_for)} write={forms.form(key, url)} />}</OnDemand>}
          </li>
        );
      })}
    </ol>
  );
}

function Reports({ reports, jobs }: { reports: Doc | null; jobs: Doc | null }) {
  const expected = list(reports?.expected).map(obj), waiting = list(jobs?.waiting).map(obj);
  const [came, not, unknown] = ["came", "did_not_come", "not_known"].map((name) => whole(reports?.[name]));
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <section className="space-y-1" data-testid="reports">
        <h4 className={HEAD}>What was expected to report</h4>
        {reports?.reads !== "listed" ? <p className={WARN}>Not known. {sentence(text(reports?.because) || "nobody has said so")}</p> : <>
          <p className={TEXT}>{came === null || not === null || unknown === null ? "How many came is not known." : `${came} of ${expected.length} came, ${not} did not, ${unknown} not known.`} What did not report does not say that nothing happened.</p>
          <ul className="space-y-1">{expected.map((one, i) => <li key={i} className={NOTE}><Say value={one?.who} />, <Say value={one?.what} />: <span className={one?.came === "came" ? "text-foreground" : "text-amber-400"}>{known(CAME, text(one?.came)) ?? "not known"}</span>{one?.came === "came" && <>, <Moment iso={text(one.at)} absent="when is not known" /></>}</li>)}</ul>
        </>}
      </section>
      <section className="space-y-1" data-testid="jobs">
        <h4 className={HEAD}>Which jobs were waiting</h4>
        {jobs?.reads === "listed" ? <ul className="space-y-1">{waiting.map((one, i) => <li key={i} className={NOTE}><Say value={one?.what} />, since <Moment iso={text(one?.since)} absent="not known" />: <span className="text-foreground">{known(JOB, text(one?.state)) ?? "not known"}</span></li>)}</ul>
          : jobs?.reads === "none was waiting" ? <p className={TEXT}>None was waiting. {sentence(text(jobs.because) || "why was not said")}</p> : <p className={WARN}>Not known. {sentence(text(jobs?.because) || "nobody has said so")}</p>}
      </section>
    </div>
  );
}

export function Incident({ incident, deployment, forms }: { incident: Doc; deployment: string; forms: Forms }) {
  const id = text(incident.incident), ours = obj(incident.ours), opened = obj(incident.opened), without = list(incident.back_in_service_without).map((one) => known(STAGES, text(one)) ?? "a stage that could not be read");
  return (
    <li className={CARD} data-testid="own-incident">
      <h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={incident.title} absent="An incident whose title was not served" /></h3>
      <Fact label="Which part of ours"><Say value={ours?.is} absent="not said" />{text(ours?.name) !== null && <>, <Say value={ours?.name} /></>}</Fact>
      <Fact label="Opened by"><Say value={opened?.by} />, <Moment iso={text(opened?.at)} /></Fact>
      {without.length > 0 && <div role="alert" className="rounded-md border border-sev-high/50 bg-sev-high/10 p-2 text-[13px] text-foreground" data-testid="back-without">Our product is said to serve again, and this is not said to be so:<ul className="list-disc pl-5">{without.map((one) => <li key={one}>{one}</li>)}</ul></div>}
      <Stages incident={incident} id={id} url={recordsAt(deployment, LIST)} forms={forms} />
      <Reports reports={obj(incident.reports)} jobs={obj(incident.jobs)} />
      {id !== null && <OnDemand label="who was behind it" testId="behind">{() => <WhoWasBehind deployment={deployment} incident={id} forms={forms} />}</OnDemand>}
      {id !== null && <OnDemand label="the keys of this incident" testId="own-incident-keys" open={forms.open === `keys ${id}`} onToggle={forms.toggle(`keys ${id}`)}>{() => <KeysOf deployment={deployment} incident={{ kind: "own_incident", ref: id }} />}</OnDemand>}
      {id !== null && <a href={recordsAt(deployment, `${LIST}/${encodeURIComponent(id)}/text`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline"><Printer className="h-3.5 w-3.5" aria-hidden="true" /> Open this as a page to print (a new tab)</a>}
    </li>
  );
}

function OpenForm({ write }: { write: FormWrite }) {
  const [form, setForm] = useState({ title: "", ours: "", name: "" }), ready = form.title.trim() !== "" && form.ours !== "" && form.name.trim() !== "";
  return (
    <form className="space-y-2" data-testid="open-incident" onSubmit={(event) => { event.preventDefault(); if (ready) write.send({ incident: null, part: "incident", says: "opened", document: { title: form.title.trim(), ours: form.ours, name: form.name.trim() }, why: "", supersedes: null }); }}>
      <div className="grid gap-2 md:grid-cols-3">
        <Labelled label="What happened, in one line"><input className={FIELD} value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Labelled>
        <Labelled label="Which part of ours"><select className={FIELD} value={form.ours} onChange={(e) => setForm({ ...form, ours: e.target.value })}><option value="">Choose</option>{Object.entries(OURS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></Labelled>
        <Labelled label="Its name"><input className={FIELD} value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Labelled>
      </div>
      <button type="submit" className={BUTTON} disabled={write.busy || !ready}>{write.pending ? "Recording…" : "Open the incident"}</button>
      <WhatBecame said={write.said} testId="open-became" />
    </form>
  );
}

export function IncidentsView({ answer, deployment, forms }: { answer: unknown; deployment: string; forms: Forms }) {
  const incidents = obj(answer)?.incidents, total = whole(obj(answer)?.total);
  if (!Array.isArray(incidents)) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so whether an incident is on record is not known here.</p>;
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="own-count">{total === null ? "How many are on record is not known." : total === 0 ? "Nobody has opened an incident in our products here. That does not say that there was none." : `${counted(total, "incident")} on record.`}</p>
      <ul className="space-y-3">{incidents.map((one, i) => { const incident = obj(one); return incident === null ? <li key={i} className={WARN}>An incident that could not be read.</li> : <Incident key={text(incident.incident) ?? i} incident={incident} deployment={deployment} forms={forms} />; })}</ul>
    </div>
  );
}

export default function OwnIncidentsScreen({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0);
  const forms = useForms({ what: "this", recorded: "Athena-Backend recorded it. The page is read again from it.", feeds: [recordsAt(deployment, LIST), recordsAt(deployment, "attributions")], refused: REFUSED, changed: CHANGED });
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/own-incidents`, { offset: offset === 0 ? "" : offset }] }), source = served(query);
  const answer = source.state === "ready" ? obj(source.data) : null, size = whole(answer?.page_size) ?? 0, total = whole(answer?.total) ?? 0;
  return (
    <Section title="Incidents in our own products" icon={<ShieldAlert className="h-4 w-4 text-primary" />} testId="own-section">
      <p className={NOTE}>An incident in something of ours that runs beside your systems. It is no finding about your systems, is counted in none, and changes no recommendation. Each stage is said by itself, and none follows from the one before.</p>
      {forms.became}
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep incidents in our own products yet. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="the incidents in our own products" /> : <IncidentsView answer={source.data} deployment={deployment} forms={forms} />}
      {size > 0 && total > size && <div className="flex gap-2">
        <button type="button" className={BUTTON} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - size))}>Newer</button>
        <button type="button" className={BUTTON} disabled={offset + size >= total} onClick={() => setOffset(offset + size)}>Older</button>
      </div>}
      <OnDemand label="the form to open one" testId="open-one" open={forms.open === "open"} onToggle={forms.toggle("open")}>{() => <OpenForm write={forms.form("open", recordsAt(deployment, LIST))} />}</OnDemand>
      <p className={NOTE}>This page stops nothing and brings nothing back. Athena-Backend decides who may record a word: an administrator there.</p>
    </Section>
  );
}
