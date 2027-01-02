/**
 * The keys of an incident: which of them their issuer still accepts, and since when (athena-backend
 * assurance/records/incident_keys.py). The ones still accepted stand on top, then what is not known, what nobody
 * tried, what the issuer has refused for less than half an hour, and at the end what is ended. The order and every word
 * are the backend's.
 *
 * ENDED IS SAID ONLY WHERE THE ISSUER HAS REFUSED A KEY OVER HALF AN HOUR, and only as the backend serves it
 * (`refused_since`). One that serves no such field says that the issuer refused the key, and no more is drawn. What our side did stands beside it, under its own heading, and is
 * never drawn as an end. NO KEY IS TRIED OR TURNED OFF HERE, and nothing that turns one off reads this or waits for it.
 */
import { useState } from "react";
import { CircleHelp, Hourglass, KeyRound, LockKeyhole, LockKeyholeOpen, type LucideIcon } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { OnDemand } from "@/components/authority/history";
import { Moment, Section } from "@/components/authority/parts";
import { FIELD, Labelled, NOTE, Say, WARN, counted, recordsAt, useAdmin, useForms, type Forms } from "@/components/records/parts";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { cn } from "@/lib/utils";
import { FromBackend, Pager, useStored } from "./FromTheBackend";
import { AnswerForm, InIncidentForm, NewKeyForm, OurSideForm, OutOfIncidentForm, type Incident } from "./KeyForms";

const HEAD = "text-[13px] font-semibold text-foreground", TEXT = "text-[13px] leading-relaxed text-foreground [overflow-wrap:anywhere]";
/** Each answer with a sign and a border of its own, so that they differ without color. */
const SAYS: Record<string, { sign: LucideIcon; says: string; look: string }> = {
  still_accepted: { sign: LockKeyholeOpen, says: "Still accepted", look: "border-2 border-destructive" },
  not_known: { sign: CircleHelp, says: "Not known", look: "border-2 border-dotted border-muted-foreground" },
  not_tried: { sign: Hourglass, says: "Not tried", look: "border-2 border-dashed border-amber-500" },
  refused: { sign: LockKeyhole, says: "Refused by the issuer", look: "border border-emerald-500 bg-emerald-500/10" },
};
function Answered({ word }: { word: unknown }) {
  const key = typeof word === "string" && Object.hasOwn(SAYS, word) ? word : "not_known", { sign: Sign, says, look } = SAYS[key];
  return <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[12px] font-medium text-foreground", look)} data-testid="key-answer" data-word={key}><Sign className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{says}</span>;
}
/** What the counts say, in the backend's sentence; an older backend sends none, and that is no zero. */
export function KeysSay({ counts }: { counts: Doc | null }) {
  return counts === null ? <p className={NOTE} data-testid="keys-say">Its keys: not known. This Athena-Backend does not say what became of the keys of an incident. A newer version does.</p>
    : <p className={cn(TEXT, "font-medium")} data-testid="keys-say">{text(counts.says) ?? "What became of its keys is not known."}</p>;
}

const PART: Record<string, string> = { in_an_incident: "The incident it was in", our_side: "What our side did", issuer_answer: "What the issuer said" };
const WORD: Record<string, string> = { named: "named", done: "done", no: "nothing was done", not_known: "not known", refused: "refused", still_accepted: "still accepted", not_tried: "not tried", taken_back: "an answer was taken back" };
const wordOf = (value: unknown): string | null => (typeof value === "string" ? (Object.hasOwn(WORD, value) ? WORD[value] : value.replace(/_/g, " ")) : null);
const History = ({ of }: { of: Array<Doc | null> }) => (
  <ol className="space-y-2" data-testid="key-history">{of.map((one, i) => { const said = obj(one?.said), was = wordOf(one?.was); return (
    <li key={text(one?.digest) ?? i} className={NOTE}><span className="text-foreground">{PART[text(one?.part) ?? ""] ?? "A word"}: {wordOf(one?.says) ?? "not known"}</span>{was !== null && <>, before that: {was}</>}. By <Say value={one?.by} />, <Moment iso={text(one?.at)} />.{text(said?.came_back) !== null && <> What came back: “{text(said?.came_back)}”, tried by <Say value={said?.tried_by} />, <Moment iso={text(said?.tried_at)} />.</>}{text(said?.where) !== null && <> Where: {text(said?.where)}.</>}{text(one?.why) ? <> Why: “{text(one?.why)}”</> : null}</li>
  ); })}</ol>
);

function Key({ subject, deployment, incident, forms, admin }: { subject: Doc; deployment: string; incident: Incident | null; forms: Forms; admin: boolean }) {
  const issuer = obj(subject.issuer), ours = obj(subject.our_side), was = obj(subject.in_an_incident), open = obj(issuer?.open_since), says = text(issuer?.says), ref = text(subject.ref), url = recordsAt(deployment, "dependents"), tried = text(issuer?.tried_at) !== null;
  const form = (what: string) => ({ open: forms.open === `${ref} ${what}`, onToggle: forms.toggle(`${ref} ${what}`) });
  return (
    <li className={cn("space-y-3 rounded-lg border bg-surface-1/30 p-4", says === "still_accepted" ? "border-destructive/70" : "border-border/60")} data-testid="incident-key" data-says={says ?? "not_known"}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={subject.name} absent="A key whose name was not served" /></h3><Answered word={says} /></div>
      <p className={NOTE}>Used at <Say value={subject.used_at} absent="not known" />. Issued by <Say value={was?.issued_by} absent="not known" />. Others may have it since <Moment iso={text(was?.others_may_have_it_since)} absent="a time not known" />.{incident === null && <> It was in {counted(list(was?.incidents).length, "incident")}.</>}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <section className="space-y-1" data-testid="key-issuer">
          <h4 className={HEAD}>What the issuer said</h4>
          {says === "still_accepted" && <p className="text-[14px] font-semibold text-foreground" data-testid="key-open-since">Open since <Moment iso={text(open?.at)} absent="a time not known" /></p>}
          {says === "still_accepted" && text(open?.is) !== null && <p className={NOTE}>{sentence(text(open?.is)!)}</p>}
          {issuer?.ended === true && (text(issuer.refused_since) !== null ? <p className={TEXT}>Ended: its issuer has refused it over half an hour, since <Moment iso={text(issuer.refused_since)} />.</p>
            : <p className={TEXT}>Its issuer refused it, so it is turned off already. Whether it was refused over half an hour is not served by this Athena-Backend. Some issuers go on accepting an ended key for a while, so look once more.</p>)}
          {says === "refused" && text(issuer?.ask_again_from) !== null && <p className="text-[14px] font-semibold text-foreground" data-testid="key-ask-again">Turned off already. Ask its issuer once more from <Moment iso={text(issuer?.ask_again_from)} /> on.</p>}
          {text(issuer?.because) !== null && <p className={TEXT}>{sentence(text(issuer?.because)!)}</p>}
          {tried && <p className={NOTE}>Last tried <Moment iso={text(issuer?.tried_at)} /> by <Say value={issuer?.tried_by} />. What came back: “<Say value={issuer?.came_back} />”</p>}
          {tried && issuer?.answered_by === "something_else" && <p className={WARN}>Something other than the issuer answered.</p>}
          {issuer?.tried_after_our_side_acted === false && <p className={WARN}>That try was before our side acted. No later answer is on record.</p>}
        </section>
        <section className="space-y-1" data-testid="key-our-side">
          <h4 className={HEAD}>What our side did</h4>
          <p className={TEXT}>{ours?.reads === "done" ? <>{sentence(text(ours.is) ?? "something that was not named").slice(0, -1)}, <Say value={ours.where} absent="where is not known" />, <Moment iso={text(ours.at)} absent="when is not known" />.</> : <>{sentence(text(ours?.reads) ?? "not known")}{text(ours?.because) !== null && ` ${sentence(text(ours?.because)!)}`}</>}</p>
          <p className={NOTE}>{text(ours?.says) ?? "What our side did ends no key. Only the issuer's refusal does."}</p>
        </section>
      </div>
      <OnDemand label="the history" testId="key-versions">{() => <History of={list(subject.history).map(obj)} />}</OnDemand>
      {admin && ref !== null && <div className="flex flex-wrap gap-x-6 gap-y-2">
        <OnDemand label="the form to record an answer" testId="record-answer" {...form("answer")}>{() => <AnswerForm subject={subject} write={forms.form(`${ref} answer`, url)} />}</OnDemand>
        <OnDemand label="the form for what our side did" testId="record-our-side" {...form("ours")}>{() => <OurSideForm subject={subject} write={forms.form(`${ref} ours`, url)} />}</OnDemand>
        {incident !== null && <OnDemand label="the form to take it off this list" testId="record-out" {...form("out")}>{() => <OutOfIncidentForm subject={subject} incident={incident} write={forms.form(`${ref} out`, url)} />}</OnDemand>}
      </div>}
    </li>
  );
}

/** One of the keys on record was in this incident, or a key is put on record first. */
function AddKey({ deployment, incident, forms }: { deployment: string; incident: Incident; forms: Forms }) {
  const [offset, setOffset] = useState(0), [ref, setRef] = useState(""), url = recordsAt(deployment, "dependents");
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/dependents`, { kind: "key", offset: offset === 0 ? "" : offset }]);
  return (
    <div className="space-y-3">
      <FromBackend read={read} what="the keys on record">{(answer) => { const keys = list(answer.subjects).map(obj), chosen = keys.find((one) => one !== null && one.ref === ref) ?? null; return <>
        {keys.length === 0 ? <p className={NOTE}>No key is on record here yet.</p> : <Labelled label="The key, by its name"><select className={FIELD} value={chosen === null ? "" : ref} onChange={(e) => setRef(e.target.value)} data-testid="choose-key"><option value="">Choose</option>{keys.map((one, i) => <option key={text(one?.ref) ?? i} value={text(one?.ref) ?? ""}>{text(one?.name) ?? "a key without a name"}</option>)}</select></Labelled>}
        <Pager answer={answer} offset={offset} onOffset={(to) => { setRef(""); setOffset(to); }} />
        {chosen !== null && <InIncidentForm key={ref} subject={chosen} incident={incident} write={forms.form("add", url)} />}
      </>; }}</FromBackend>
      <p className={NOTE}>Is the key not on the list? Put it on record first, then choose it above.</p>
      <NewKeyForm write={forms.form("add", url)} />
    </div>
  );
}

export function KeysView({ answer, deployment, incident, forms, admin }: { answer: Doc; deployment: string; incident: Incident | null; forms: Forms; admin: boolean }) {
  if (!Array.isArray(answer.keys)) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so what became of the keys is not known here.</p>;
  return (
    <div className="space-y-3">
      <KeysSay counts={obj(answer.counts)} />
      <p className={NOTE}><Say value={answer.is} absent="" /> <Say value={answer.holds} absent="It is not known whether this list is whole." /></p>
      <ul className="space-y-3">{answer.keys.map(obj).map((one, i) => (one === null ? <li key={i} className={WARN}>A key that could not be read.</li> : <Key key={text(one.ref) ?? i} subject={one} deployment={deployment} incident={incident} forms={forms} admin={admin} />))}</ul>
      <p className={NOTE}><Say value={answer.what_is_kept} absent="No key is kept here." /></p>
    </div>
  );
}
const FIRST = <p className={TEXT}>Is a key in the wrong hands? End it now, where it was issued, and read this after. Nothing that turns a key off waits for this page, and this page tries no key.</p>;

const useKeyForms = (deployment: string) => useForms({
  what: "this", recorded: "Athena-Backend recorded it. The page is read again from it.", feeds: ["dependents", "incident-keys", "incident-records"].map((list) => recordsAt(deployment, list)), changed: ["supersedes_not_head", "raced"],
  refused: {
    looks_like_a_key: "Not recorded: this looks like a key. The fields were emptied. Write the name it goes by, never the key. If it was a real key, treat it as seen by others.",
    not_the_issuer: "Not recorded: only the issuer's own refusal ends a key. Something else turned it away, so record that it is not known.",
    supersedes_not_head: "Not recorded: somebody has said something new of this key. It is being read again: read it, then decide.", raced: "Not recorded: somebody else recorded something at the same moment. It is being read again: read it first.",
  },
});

/** The keys of one incident, or of every incident of the deployment where none is named. */
export function KeysOf({ deployment, incident }: { deployment: string; incident: Incident | null }) {
  const [offset, setOffset] = useState(0), admin = useAdmin(), forms = useKeyForms(deployment);
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/incident-keys`, { finding: incident?.kind === "finding" ? incident.ref : "", own_incident: incident?.kind === "own_incident" ? incident.ref : "", offset: offset === 0 ? "" : offset }]);
  return (
    <div className="space-y-3" data-testid="keys-of-incident">
      {FIRST}
      {forms.became}
      <FromBackend read={read} what="the keys of an incident">{(answer) => <>
        <KeysView answer={answer} deployment={deployment} incident={incident} forms={forms} admin={admin} />
        <Pager answer={answer} offset={offset} onOffset={setOffset} words={["Earlier ones", "Further ones"]} />
        {admin && incident !== null && <OnDemand label="the form to add a key to this incident" testId="add-key" open={forms.open === "add"} onToggle={forms.toggle("add")}>{() => <AddKey deployment={deployment} incident={incident} forms={forms} />}</OnDemand>}
      </>}</FromBackend>
      {incident === null && <p className={NOTE}>To add a key, open its incident on “Was this a break-in?” or on “Incidents in our products”.</p>}
    </div>
  );
}

export default function IncidentKeys({ deployment }: { deployment: string }) {
  return <Section title="Keys of every incident here" icon={<KeyRound className="h-4 w-4 text-primary" />} testId="incident-keys"><KeysOf deployment={deployment} incident={null} /></Section>;
}
/** The sample, drawn by the same code and with no form. */
export function IncidentKeysSample({ answer }: { answer: Doc }) {
  const forms = useKeyForms("");
  return <Section title="Keys of every incident here" icon={<KeyRound className="h-4 w-4 text-primary" />} testId="incident-keys"><SamplePanelLabel />{FIRST}<KeysView answer={answer} deployment="" incident={null} forms={forms} admin={false} /></Section>;
}
