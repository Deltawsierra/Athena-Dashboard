/**
 * The forms about a key of an incident, for an administrator: what its issuer answered, what our side did, in which
 * incident it was, and a key put on record (athena-backend assurance/records/issuer_answers.py, dependents.py).
 *
 * A KEY IS NEVER SENT. Each text is looked at before it leaves this browser (lib/keyShape.ts): one that looks like a
 * key is not sent and its field is emptied, and where Athena-Backend finds one that this page missed, every text of
 * the form is emptied. No button here tries a key or turns one off.
 */
import { useState, type FormEvent } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { looksLikeAKey } from "@/lib/keyShape";
import { BUTTON, FIELD, Labelled, NOTE, WARN, type FormWrite } from "@/components/records/parts";
import { WhatBecame } from "@/components/authority/recordWrite";

const NEVER = "This looks like a key. It was not sent, and the field was emptied. Write the name it goes by, or what came back in words. If it was a real key, treat it as seen by others.";
const GRID = "grid gap-3 md:grid-cols-2";
const iso = (typed: string): string | null => (typed === "" || Number.isNaN(Date.parse(typed)) ? null : new Date(typed).toISOString());

interface Field { label: string; most?: number; type?: "text" | "datetime-local"; options?: Record<string, string> }
/** One form about a key: its fields, the look for a key before it is sent, and what became of it. */
function KeyForm<T extends Record<string, string>>({ first, fields, body, button, write, testId, intro }: {
  first: T; fields: (form: T) => Partial<Record<keyof T & string, Field>>; body: (form: T) => string | Record<string, unknown>; button: string; write: FormWrite; testId: string; intro?: string;
}) {
  const [form, setForm] = useState(first), [problem, setProblem] = useState<string | null>(null), [emptied, setEmptied] = useState(false);
  const shown = fields(form), texts = (Object.keys(shown) as Array<keyof T & string>).filter((name) => shown[name]?.options === undefined && shown[name]?.type === undefined);
  const without = (names: string[]) => ({ ...form, ...Object.fromEntries(names.map((name) => [name, ""])) });
  if (write.said?.code === "looks_like_a_key" && !emptied) { setEmptied(true); setForm(without(texts)); }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const keys = texts.filter((name) => looksLikeAKey(form[name]));
    if (keys.length > 0) { setForm(without(keys)); return setProblem(NEVER); }
    const made = body(form);
    if (typeof made === "string") return setProblem(made);
    setProblem(null); setEmptied(false);
    write.send(made);
  };
  const put = (name: string, value: string) => { setForm({ ...form, [name]: value }); setProblem(null); };
  return (
    <form className="space-y-3 rounded-lg border border-border/60 p-3" onSubmit={submit} data-testid={testId}>
      {intro !== undefined && <p className={NOTE}>{intro}</p>}
      <p className={WARN}>Never paste a key here, or part of one. Write names and what came back in words.</p>
      <div className={GRID}>{(Object.keys(shown) as Array<keyof T & string>).map((name) => { const { label, most = 300, type = "text", options } = shown[name]!; return (
        <Labelled key={name} label={label}>{options !== undefined
          ? <select className={FIELD} value={form[name]} onChange={(e) => put(name, e.target.value)} data-testid={`key-${name}`}><option value="">Choose</option>{Object.entries(options).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select>
          : <input className={FIELD} type={type} maxLength={type === "text" ? most : undefined} autoComplete="off" spellCheck={false} value={form[name]} onChange={(e) => put(name, e.target.value)} data-testid={`key-${name}`} />}</Labelled>
      ); })}</div>
      {problem !== null && <p role="alert" className={WARN} data-testid="key-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid={`button-${testId}`}>{write.pending ? "Recording…" : button}</button>
      <WhatBecame said={write.said} testId={`${testId}-became`} />
    </form>
  );
}
const WHY = (again: boolean): Field => ({ label: again ? "Why this replaces the word on record" : "Why, or what is known", most: 1000 });
/** Which word a next one stands in place of, and why. */
const after = (word: Doc | null, why: string) => (word === null ? (why.trim() === "" ? {} : { why: why.trim() }) : { supersedes: text(word.digest), why: why.trim() });

export function AnswerForm({ subject, write }: { subject: Doc; write: FormWrite }) {
  const issuer = obj(subject.issuer), word = obj(issuer?.word), standing = text(issuer?.answer);
  const tried = (says: string) => says === "refused" || says === "still_accepted";
  return <KeyForm first={{ says: "", tried_by: "", tried_at: "", answered_by: "", came_back: "", why: "" }} write={write} testId="answer-form" button="Record the answer"
    intro="A person or a tool of yours tried the key at its issuer. Nothing on this page tries one."
    fields={({ says }) => ({
      says: { label: "What the issuer said", options: { refused: "It refused the key", still_accepted: "It still accepted the key", not_tried: "Nobody has tried it", not_known: "It is not known", ...(standing === null ? {} : { taken_back: "The last answer on record was a mistake" }) } },
      ...(tried(says) ? { tried_by: { label: "Who tried it, or which tool" }, tried_at: { label: "When it was tried (your time)", type: "datetime-local" as const }, answered_by: { label: "Who answered", options: { issuer: "The issuer itself", something_else: "Something else, such as a gateway" } }, came_back: { label: "What came back, such as “401, key revoked”" } } : {}),
      ...(says !== "" && (!tried(says) || word !== null) ? { why: WHY(word !== null) } : {}),
    })}
    body={({ says, tried_by, tried_at, answered_by, came_back, why }) => {
      const at = iso(tried_at);
      if (says === "") return "Choose what the issuer said.";
      if (tried(says) && (tried_by.trim() === "" || at === null || answered_by === "" || came_back.trim() === "")) return "Say who tried it, when, who answered, and what came back.";
      if (says === "refused" && answered_by !== "issuer") return "Only the issuer's own refusal ends a key. Something else turned it away, so choose “It is not known” and say what happened.";
      if ((!tried(says) || word !== null) && why.trim() === "") return "Say why.";
      const document = tried(says) ? { document: { tried_at: at, tried_by: tried_by.trim(), answered_by, came_back: came_back.trim() } } : says === "taken_back" ? { document: { answer: standing } } : {};
      return { subject: text(subject.ref), part: "issuer_answer", says, ...document, ...after(word, why) };
    }} />;
}

export const DID: Record<string, string> = { deleted_in_a_list: "Deleted it in a list of our own", asked_the_issuer: "Asked the issuer to end it", ended_at_the_issuer: "Ended it on the issuer's own page", replaced: "Replaced it with a new one where it was used" };
export function OurSideForm({ subject, write }: { subject: Doc; write: FormWrite }) {
  const word = obj(obj(subject.our_side)?.word);
  return <KeyForm first={{ says: "", where: "", at: "", why: "" }} write={write} testId="our-side-form" button="Record what our side did" intro="It ends no key. Only the issuer's refusal does."
    fields={({ says }) => ({
      says: { label: "What our side did", options: { ...DID, no: "Nothing was done", not_known: "It is not known" } },
      ...(Object.hasOwn(DID, says) ? { where: { label: "Where" }, at: { label: "When (your time). Leave it empty if nobody knows", type: "datetime-local" as const } } : {}),
      ...(says !== "" && (!Object.hasOwn(DID, says) || word !== null) ? { why: WHY(word !== null) } : {}),
    })}
    body={({ says, where, at, why }) => {
      const done = Object.hasOwn(DID, says);
      if (says === "") return "Choose what our side did.";
      if (done && where.trim() === "") return "Say where.";
      if ((!done || word !== null) && why.trim() === "") return "Say why.";
      return { subject: text(subject.ref), part: "our_side", says: done ? "done" : says, ...(done ? { document: { did: says, where: where.trim(), at: iso(at) } } : {}), ...after(word, why) };
    }} />;
}

export interface Incident { kind: "finding" | "own_incident"; ref: string }
/** One of the keys on record was in `incident`; the other incidents it was in stay. */
export function InIncidentForm({ subject, incident, write }: { subject: Doc; incident: Incident; write: FormWrite }) {
  const now = obj(subject.in_an_incident), word = obj(now?.word), since = text(now?.others_may_have_it_since), before = list(now?.incidents).map(obj).filter((one) => one !== null && one.ref !== incident.ref), there = list(now?.incidents).some((one) => obj(one)?.ref === incident.ref);
  if (there && word !== null) return <p className={NOTE}>This key is already on the list of this incident.</p>;
  return <KeyForm first={{ issued_by: text(now?.issued_by) ?? "", since: "", why: "" }} write={write} testId="in-incident-form" button="This key was in the incident"
    fields={() => ({ issued_by: { label: "Who issued the key", most: 200 }, since: { label: since === null ? "Since when others may have it (your time). Leave it empty if nobody knows" : "Since when others may have it (your time). Leave it empty to keep what is on record", type: "datetime-local" }, ...(word === null ? {} : { why: WHY(true) }) })}
    body={(form) => (form.issued_by.trim() === "" ? "Say who issued the key." : word !== null && form.why.trim() === "" ? "Say why."
      : { subject: text(subject.ref), part: "in_an_incident", says: "named", document: { issued_by: form.issued_by.trim(), incidents: [...before, { kind: incident.kind, ref: incident.ref }], others_may_have_it_since: iso(form.since) ?? since }, ...after(word, form.why) })} />;
}
/** Take a key out of `incident`, where it was listed by mistake. */
export function OutOfIncidentForm({ subject, incident, write }: { subject: Doc; incident: Incident; write: FormWrite }) {
  const now = obj(subject.in_an_incident), word = obj(now?.word), left = list(now?.incidents).map(obj).filter((one) => one !== null && one.ref !== incident.ref);
  return <KeyForm first={{ why: "" }} write={write} testId="out-of-incident-form" button="Take it off this list" intro="Only where it was listed by mistake. It says nothing of whether the key is ended."
    fields={() => ({ why: { label: "Why it was not in this incident", most: 1000 } })}
    body={({ why }) => (why.trim() === "" ? "Say why." : { subject: text(subject.ref), part: "in_an_incident", says: "named", document: { issued_by: text(now?.issued_by), incidents: left, others_may_have_it_since: text(now?.others_may_have_it_since) }, ...after(word, why) })} />;
}

export const NewKeyForm = ({ write }: { write: FormWrite }) => (
  <KeyForm first={{ name: "", used_at: "" }} write={write} testId="new-key-form" button="Put it on record" fields={() => ({ name: { label: "The name the key goes by", most: 200 }, used_at: { label: "Where it is used" } })}
    body={({ name, used_at }) => (name.trim() === "" || used_at.trim() === "" ? "Give the key's name, and where it is used." : { part: "what_it_is", says: "opened", document: { kind: "key", name: name.trim(), used_at: used_at.trim(), made_at: null, made_from: null } })} />
);
