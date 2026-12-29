/**
 * "What stops working if I turn this key off?": what is on record of each key and DNS name of a deployment, what
 * still uses it, and whether somebody saw it refused since (athena-backend assurance/records/dependents.py).
 *
 * NO KEY IS TURNED OFF HERE, and nothing that turns one off may wait for this page: where a key is in the wrong
 * hands it goes off first, and the page says so. "Revoked" is said only where the backend reads it so, from a try
 * that was refused. A list of uses that nobody called whole is said to be not whole.
 */
import { useState } from "react";
import { KeyRound, Printer } from "lucide-react";
import { OnDemand } from "@/components/authority/history";
import { Fact, Moment, Section, type Tone } from "@/components/authority/parts";
import { NOTE, Say, WARN, recordsAt, useAdmin, useForms, type Forms } from "@/components/records/parts";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { FromBackend, Pager, WordBox, useStored } from "./FromTheBackend";
import { Card, Looked, Steps, Verdict, type Step } from "./Question";

const MOVED: Record<string, string> = { moved: "moved to the new one", not_moved: "still uses it", not_known: "whether it has moved is not known" };
const RECOVERY: Record<string, string> = { yes: "yes", no: "no", not_known: "not known" };
const STATE: Record<string, Tone> = { yes: "positive", "as meant": "positive", no: "warning", "not as meant": "critical" };
const DOCUMENTS: Record<string, { says: string; label: string; start: object }> = {
  uses: { says: "not_whole", label: "What uses it", start: { uses: [{ what: "the night report", since: null, last_seen: null, how_known: "where this is written", moved: "not_known", recovery_needs_it: "not_known" }] } },
  old_one_refused: { says: "yes", label: "Somebody tried it, and it was refused", start: { turned_off_at: null, tried_at: null, tried_from: "", answer: "refused" } },
};

export function Subject({ subject, deployment, forms, admin }: { subject: Doc; deployment: string; forms: Forms; admin: boolean }) {
  const uses = obj(subject.uses), rows = list(uses?.uses).map(obj), still = rows.filter((row) => row?.moved !== "moved"), revoked = text(obj(subject.revoked)?.reads), isKey = subject.kind === "key", ref = text(subject.ref);
  /** Each part by the backend's own words for it. */
  const unknown = new Map([...list(subject.states), ...list(subject.layers)].map(obj).map((state) => [text(state?.part), text(state?.is)]));
  unknown.set("uses", "What uses it");
  const recorded = uses !== null && uses.word !== null && uses.word !== undefined, count = whole(uses?.still_use_it), name = text(subject.name) ?? "This key", complete = uses?.whole === "yes";
  const verdict = isKey && revoked === "yes" ? `${name} is off already: somebody tried it and it was refused.`
    : !recorded || count === null ? `Not known: nobody has written down what uses ${name}.`
      : count === 0 ? `Nothing on record still uses ${name}${complete ? "." : ", and the list is not said to be whole."}` : `${count} on record still ${count === 1 ? "uses" : "use"} ${name}${complete ? "." : ", and there may be more: the list is not said to be whole."}`;
  const steps: Step[] = [
    ...still.map((row) => ({ what: <>Move {text(row?.what) ?? "a use without a name"} to the new one.</>, because: row?.recovery_needs_it === "yes" ? "recovery needs it, so move it first" : null, first: row?.recovery_needs_it === "yes" })).sort((a, b) => Number(b.first) - Number(a.first)),
    ...(complete ? [] : [{ what: "Look for uses that are on no list: the supplier's page of last uses, schedules, and backups."}]),
    ...(isKey && revoked !== "yes" ? [{ what: "Turn it off where it was made, then try it and write down that it is refused."}] : []),
  ];
  return (
    <li className="space-y-3 rounded-lg border border-border/60 bg-surface-1/30 p-4" data-testid="key-subject">
      <h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]">{name} <span className={NOTE}>{text(subject.is) ?? ""}, used at <Say value={subject.used_at} /></span></h3>
      <Verdict tone={isKey && revoked === "yes" ? "neutral" : "warning"}>{verdict}</Verdict>
      <Looked at={rows.map((row) => `${text(row?.what) ?? "a use"}, by ${text(row?.how_known) ?? "a record that is not named"}`)} not={[...list(subject.not_known).map((one) => `${unknown.get(text(one)) ?? (text(one) ?? "a part that could not be read").replace(/_/g, " ")}: not known`), ...(text(uses?.says) === null ? [] : [text(uses?.says)!])]} />
      <Steps steps={steps} none="Nothing is left to do by this record." />
      {rows.length > 0 && <ul className="grid gap-2 md:grid-cols-2">{rows.map((row, i) => (
        <Card key={i} title={text(row?.what) ?? "a use without a name"} chip={MOVED[text(row?.moved) ?? "not_known"] ?? "not known"} tone={row?.moved === "moved" ? "positive" : "warning"} testId="key-use">
          <Fact label="Last seen"><Moment iso={text(row?.last_seen)} absent="not known" /></Fact>
          <Fact label="Recovery needs it">{RECOVERY[text(row?.recovery_needs_it) ?? "not_known"] ?? "not known"}</Fact>
        </Card>
      ))}</ul>}
      <ul className="space-y-1" data-testid="key-states">{list(isKey ? subject.states : subject.layers).map(obj).map((state, i) => (
        <li key={i} className={NOTE}><span className="text-foreground">{text(state?.is) ?? text(state?.part) ?? "a part"}:</span> <span className={STATE[text(state?.reads) ?? ""] === "critical" ? "text-destructive" : "text-foreground"}>{text(state?.reads) ?? "not known"}</span>{text(state?.because) === null ? "" : `. ${sentence(text(state?.because)!)}`}</li>
      ))}</ul>
      {text(obj(subject.made_from_it)?.says) !== null && <p className={WARN}>{text(obj(subject.made_from_it)?.says)}</p>}
      {ref !== null && <a href={recordsAt(deployment, `dependents/${encodeURIComponent(ref)}/text`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline"><Printer className="h-3.5 w-3.5" aria-hidden="true" /> Open this as a page to print</a>}
      {admin && ref !== null && (isKey ? ["uses", "old_one_refused"] : ["uses"]).map((part) => {
        const key = `${ref} ${part}`, one = DOCUMENTS[part], word = part === "uses" ? obj(uses?.word) : obj(list(subject.states).map(obj).find((state) => state?.part === part)?.word), held = part === "uses" && rows.length > 0 ? { uses: rows } : one.start;
        return <OnDemand key={part} label={`the box for: ${one.label.toLowerCase()}`} testId={`key-${part}`} open={forms.open === key} onToggle={forms.toggle(key)}>{() => (
          <WordBox label={`${one.label}. Times need their zone.`} start={held} again={word !== null} testId={`key-word-${part}`} write={forms.form(key, recordsAt(deployment, "dependents"))}
            body={(document, why) => ({ subject: ref, part, says: one.says, document, ...(word === null ? {} : { supersedes: text(word.digest), why }) })} />
        )}</OnDemand>;
      })}
    </li>
  );
}

export function Subjects({ answer, deployment, forms, admin }: { answer: Doc; deployment: string; forms: Forms; admin: boolean }) {
  if (!Array.isArray(answer.subjects)) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so what hangs on a key is not known here.</p>;
  const total = whole(answer.total);
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="keys-count">{total === null ? "How many keys are on record is not known." : total === 0 ? "No key or DNS name of this deployment is on record, so what would stop working is not known." : `${total} ${total === 1 ? "key or DNS name" : "keys and DNS names"} on record.`}</p>
      <ul className="space-y-3">{list(answer.subjects).map(obj).map((one, i) => (one === null ? <li key={i} className={WARN}>One that could not be read.</li> : <Subject key={text(one.ref) ?? i} subject={one} deployment={deployment} forms={forms} admin={admin} />))}</ul>
    </div>
  );
}

export default function BeforeAKeyIsOff({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0), [kind, setKind] = useState(""), admin = useAdmin();
  const forms = useForms({
    what: "this", recorded: "Athena-Backend recorded it. The page is read again from it.", feeds: [recordsAt(deployment, "dependents")],
    refused: { looks_like_a_key: "Not recorded: this looks like a key itself. The box was emptied. Write its name, never the key.", supersedes_not_head: "Not recorded: somebody has said something new of this. It is being read again: read it, then decide." }, changed: ["supersedes_not_head"],
  });
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/dependents`, { kind, offset: offset === 0 ? "" : offset }]);
  return (
    <Section title="What hangs on each key" icon={<KeyRound className="h-4 w-4 text-primary" />} testId="before-a-key-is-off">
      <p className="text-[13px] text-foreground">Is the key in the wrong hands? Turn it off now, where it was made, and read this after. Nothing that turns a key off waits for this page.</p>
      <p className={NOTE}>What is kept: names, places and times, in Athena-Backend. Never a key: one that is typed in is refused.</p>
      {forms.became}
      <label className="block max-w-xs space-y-1 text-[12px] text-muted-foreground"><span>Show</span><select className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-[12px] text-foreground" value={kind} onChange={(event) => { setKind(event.target.value); setOffset(0); }}><option value="">Keys and DNS names</option><option value="key">Keys</option><option value="dns_name">DNS names</option></select></label>
      <FromBackend read={read} what="what hangs on each key">{(answer) => (
        <><Subjects answer={answer} deployment={deployment} forms={forms} admin={admin} /><Pager answer={answer} offset={offset} onOffset={setOffset} /></>
      )}</FromBackend>
      {admin && <OnDemand label="the box to put a key on record" testId="open-key" open={forms.open === "open"} onToggle={forms.toggle("open")}>{() => (
        <WordBox label="The key by its name, and where it is used. kind is key or dns_name." start={{ kind: "key", name: "", used_at: "", made_at: null, made_from: null }} again={false} testId="key-open" write={forms.form("open", recordsAt(deployment, "dependents"))}
          body={(document) => ({ part: "what_it_is", says: "opened", document })} />
      )}</OnDemand>}
    </Section>
  );
}
