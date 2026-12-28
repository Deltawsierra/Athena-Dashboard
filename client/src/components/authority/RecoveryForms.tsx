/**
 * The forms of an incident's way back to service: one person's word on one part of it, the acceptance
 * of a gate that is not open, and that a step of the work was done.
 *
 * NOTHING IS FILLED IN FOR THE PERSON. A word that opens something names the word it was read against,
 * so nobody opens a gate on a page that has moved. Who may write is Athena-Backend's to decide, and so
 * is that whoever recorded a word does not accept its gate: its refusal is said in words.
 */
import { useState, type FormEvent } from "react";
import { obj, text, type Doc } from "@/lib/economics";
import { BUTTON, FIELD, Labelled, NOTE, WARN, type FormWrite } from "@/components/records/parts";
import { WhatBecame } from "./recordWrite";
import { Rows, accountOf, blank, full, trimmed, type Column, type Row } from "./RepairPlanForm";

const LONG = 1000, STEP = 200, LINE = 300;
/** The longest a gate is accepted for, in days (recoveries.py LONGEST). */
const LONGEST = 90;
const DAY = 86_400_000;

type Word = [says: string, label: string, opens: boolean];
const GATE_WORDS: Word[] = [["open", "It is open", true], ["not_open", "It is not open", false], ["not_known", "It is not known", false]];
const WORDS: Record<string, Word[]> = {
  service: [["back", "Service is back", true], ["not_back", "Service is not back", false], ["not_known", "It is not known", false]],
  remote_control: [["trusted", "It is trusted", true], ["none", "There is no remote control", true], ["not_trusted", "It is not trusted yet", false], ["not_known", "It is not known", false]],
  runbook: [["in_order", "These are the steps, in this order", true]],
};
const OWNED = ["service", "remote_control"], RESTS = ["authority", "preservation", "remote_control"];
export const GATE_NAMES = ["authority", "preservation", "scope", "explanation", "repair_plan", "validation", "execution", "restoration"];

interface Part { name: string; legend: string; one: string; columns: Column[]; least: number }
const texts = (name: string, legend: string, one: string, least: number): Part => ({ name, legend, one, least, columns: [{ name: "text", label: legend, most: LONG }] });
/** What an opening word holds, for the parts no record can judge. The others are read from the record and post nothing. */
const DOCUMENTS: Record<string, Part[]> = {
  authority: [texts("may", "What may be done", "a thing", 1), texts("may_not", "What may not be done", "a thing", 0), texts("stops_when", "What stops the work", "a thing", 1)],
  preservation: [
    { name: "kept", legend: "What was kept", one: "a thing", least: 1, columns: [{ name: "what", label: "What", most: LONG }, { name: "where", label: "Where it is", most: LONG }] },
    { name: "not_kept", legend: "What was not kept", one: "a thing", least: 0, columns: [{ name: "what", label: "What", most: LONG }, { name: "why", label: "Why not", most: LONG }] },
  ],
  explanation: [
    { name: "facts", legend: "Facts", one: "a fact", least: 1, columns: [{ name: "text", label: "The fact", most: LONG }, { name: "rests_on", label: "What shows it", most: LINE }] },
    { name: "guesses", legend: "Guesses", one: "a guess", least: 0, columns: [{ name: "text", label: "The guess", most: LONG }, { name: "would_settle", label: "What would settle it", most: LONG }] },
  ],
  runbook: [{ name: "steps", legend: "The steps, in order", one: "a step", least: 1, columns: [{ name: "what", label: "The step", most: STEP }, { name: "gate", label: "Its gate, if it belongs to one", most: 40 }] }],
};
const elsewhere = (ref: string) => [{ kind: "elsewhere", ref }];

function documentOf(part: string, rows: Record<string, Row[]>, person: string | null): Record<string, unknown> | null {
  const held = DOCUMENTS[part];
  if (held === undefined) return null;
  const each = (name: string) => trimmed(rows[name]), line = (name: string) => each(name).map((row) => row.text);
  if (part === "authority") return { in_charge: person, may: line("may"), may_not: line("may_not"), stops_when: line("stops_when") };
  if (part === "explanation") return { facts: each("facts").map((row) => ({ text: row.text, rests_on: elsewhere(row.rests_on) })), guesses: each("guesses") };
  if (part === "runbook") return { steps: each("steps").map((row) => ({ what: row.what, gate: row.gate === "" ? null : row.gate })) };
  return { kept: each("kept"), not_kept: each("not_kept") };
}

/** One person's word on `part`. `word`: the word on record now, which this one replaces, or null. */
export function WordForm({ write, finding, part, word, owned }: { write: FormWrite; finding: string; part: string; word: Doc | null; owned: boolean }) {
  const { said, pending, busy, send } = write, offered = WORDS[part] ?? GATE_WORDS, parts = DOCUMENTS[part] ?? [];
  const [says, setSays] = useState(offered.length === 1 ? offered[0][0] : "");
  const [form, setForm] = useState({ why: "", person: "", rests: "" });
  const [rows, setRows] = useState<Record<string, Row[]>>(() => Object.fromEntries(parts.map((one) => [one.name, one.least > 0 ? [blank(one.columns)] : []])));
  const [problem, setProblem] = useState<string | null>(null);
  const opens = offered.find(([one]) => one === says)?.[2] === true;
  const put = (some: Partial<typeof form>) => { setForm({ ...form, ...some }); setProblem(null); };
  const rests = opens && RESTS.includes(part), person = OWNED.includes(part) || (opens && part === "authority"), needsPerson = part === "authority" || !owned;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const account = form.person.trim() === "" ? null : accountOf(form.person);
    const short = opens ? parts.find((one) => trimmed(rows[one.name]).length < one.least) : undefined;
    const half = opens && parts.some((one) => part !== "runbook" && !trimmed(rows[one.name]).every(full));
    const steps = opens && part === "runbook" ? trimmed(rows.steps) : [];
    const missing = says === "" ? "Choose what you say of it."
      : form.why.trim() === "" && (!opens || word !== null) ? (opens ? "Say why this replaces the word on record." : "Say why, or what is known.")
        : person && ((account === null && form.person.trim() !== "") || (account === null && needsPerson)) ? "Name the person by their account's number on Athena-Backend, as user:12."
          : short !== undefined ? `${short.legend}: name at least one.`
            : half ? "Fill in both fields of each line, or leave the line out."
              : steps.some((row) => row.what === "") ? "Each step says what is done."
                : steps.some((row) => row.gate !== "" && !GATE_NAMES.includes(row.gate)) ? `A step's gate is one of ${GATE_NAMES.join(", ")}, or left empty.`
                  : new Set(steps.map((row) => row.what)).size !== steps.length ? "Name each step once."
                    : rests && form.rests.trim() === "" ? "Say what this rests on, and where that is." : null;
    if (missing !== null) return setProblem(missing);
    send({
      finding, part, says, why: form.why.trim() === "" ? null : form.why.trim(), supersedes: opens ? text(word?.digest) : null,
      document: opens ? documentOf(part, rows, account) : null, rests_on: rests ? elsewhere(form.rests.trim()) : null, owner: OWNED.includes(part) ? account : null,
    });
  };
  return (
    <form className="space-y-3" onSubmit={submit} data-testid={`word-form-${part}`}>
      {offered.length > 1 && (
        <Labelled label="What you say">
          <select className={FIELD} value={says} disabled={pending} onChange={(event) => { setSays(event.target.value); setProblem(null); }} data-testid="word-says">
            <option value="">Choose</option>
            {offered.map(([one, label]) => <option key={one} value={one}>{label}</option>)}
          </select>
        </Labelled>
      )}
      {person && (
        <Labelled label={`${part === "authority" ? "Who is in charge" : "Who answers for this"}: their account's number on Athena-Backend${needsPerson ? "" : ", if it changes"}`}>
          <input className={FIELD} value={form.person} placeholder="user:12" disabled={pending} autoComplete="off" onChange={(event) => put({ person: event.target.value })} data-testid="word-person" />
        </Labelled>
      )}
      {opens && parts.map((one) => (
        <Rows key={one.name} legend={one.legend} one={one.one} columns={one.columns} rows={rows[one.name]} disabled={pending} testId={`word-${one.name}`}
          set={(next) => { setRows({ ...rows, [one.name]: next }); setProblem(null); }} />
      ))}
      {rests && (
        <Labelled label="What this rests on, and where that is">
          <input className={FIELD} value={form.rests} maxLength={LINE} disabled={pending} autoComplete="off" onChange={(event) => put({ rests: event.target.value })} data-testid="word-rests" />
        </Labelled>
      )}
      <Labelled label={!opens ? "Why, or what is known" : word === null ? "Why, if you want to say" : "Why this replaces the word on record"}>
        <textarea className={`${FIELD} min-h-16`} value={form.why} maxLength={LONG} disabled={pending} onChange={(event) => put({ why: event.target.value })} data-testid="word-why" />
      </Labelled>
      <p className={NOTE}>It is recorded under your name and stays on record. {opens && parts.length === 0 && !rests && part !== "remote_control" ? "Athena-Backend reads from its own record whether it is so, and refuses the word where the record does not show it." : "It starts nothing and stops nothing."}</p>
      {problem !== null && <p role="alert" className={WARN} data-testid="word-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-word">{pending ? "Recording…" : "Record this"}</button>
      <WhatBecame said={said} testId="word-said" />
    </form>
  );
}

/** A second person accepts a gate that is not open: for a reason, and until the end of a day. */
export function AcceptForm({ write, gate }: { write: FormWrite; gate: Doc }) {
  const { said, pending, busy, send } = write, [why, setWhy] = useState(""), [until, setUntil] = useState(""), [problem, setProblem] = useState<string | null>(null);
  const day = (ahead: number) => new Date(Date.now() + ahead * DAY).toISOString().slice(0, 10), least = day(1), last = day(LONGEST - 1);
  const by = text(obj(gate.word)?.name);
  return (
    <form className="space-y-2" data-testid="accept-form" onSubmit={(event) => {
      event.preventDefault();
      const missing = why.trim() === "" ? "Say for what reason you accept it." : !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(until) || until < least || until > last ? "Choose the last day it is accepted for, at most 89 days away." : null;
      if (missing !== null) return setProblem(missing);
      send({ act: "accept_gate", subject: text(gate.name), why: why.trim(), until: `${until}T23:59:59Z` });
    }}>
      <p className={NOTE}>The gate stays {text(gate.reads) ?? "as it reads"}: you accept that service comes back all the same, under your own name, until the end you choose. {by === null ? "" : `It cannot be ${by}, who recorded the word on it. `}When the end passes, or somebody says something new of this gate, the acceptance falls.</p>
      <Labelled label="The reason"><textarea className={`${FIELD} min-h-16`} value={why} maxLength={LONG} disabled={pending} onChange={(event) => { setWhy(event.target.value); setProblem(null); }} data-testid="accept-why" /></Labelled>
      <Labelled label="Until the end of this day, in UTC"><input type="date" className={FIELD} value={until} min={least} max={last} disabled={pending} onChange={(event) => { setUntil(event.target.value); setProblem(null); }} data-testid="accept-until" /></Labelled>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-accept">{pending ? "Recording…" : "Accept this gate"}</button>
      <WhatBecame said={said} testId="accept-said" />
    </form>
  );
}

/** That one step was done. `waiting`: the steps before it that are not done, which the record then keeps. */
export function StepForm({ write, step, waiting }: { write: FormWrite; step: string; waiting: string[] }) {
  const { said, pending, busy, send } = write, [words, setWords] = useState("");
  return (
    <form className="space-y-2" data-testid="step-form" onSubmit={(event) => { event.preventDefault(); send({ act: "step_done", subject: step, said: words.trim() === "" ? null : words.trim() }); }}>
      {waiting.length > 0 && <p className={WARN} data-testid="step-out-of-turn">Out of turn: before it, {waiting.join("; ")} {waiting.length === 1 ? "is" : "are"} not done. If you record it now, the page shows that for good.</p>}
      <Labelled label="In your words, if you want to add any"><input className={FIELD} value={words} maxLength={LONG} disabled={pending} autoComplete="off" onChange={(event) => setWords(event.target.value)} /></Labelled>
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-step">{pending ? "Recording…" : "Record that it was done"}</button>
      <WhatBecame said={said} testId="step-said" />
    </form>
  );
}
