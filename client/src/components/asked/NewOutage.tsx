/**
 * The form an administrator states a new outage with (server/own-orders.ts), so that orders can be handed in for it,
 * and writes its next version with: an end said later, or times corrected. What stood before stays at the backend.
 * Athena-Backend judges it and says in its own words what it refuses. A time is given as the clocks of a chosen zone
 * showed it and sent with its offset (lib/momentIn.ts). No Stop is on it or waits for it.
 */
import { useState, type FormEvent } from "react";
import { BUTTON, FIELD, Labelled, NOTE, WARN, useAdmin } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import { momentIn, wallIn } from "@/lib/momentIn";
import { whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import type { Fresh } from "./OwnOrders";

const METHODS: Array<[string, string]> = [["paper", "On paper"], ["by_hand", "By hand"], ["another_route", "Another way"], ["usual", "As usual (an ordinary day)"]];
const BASES: Array<[string, string]> = [["observed", "Counted as it happened"], ["reported", "Somebody said so"], ["inferred", "Worked out from other records"], ["simulated", "From a simulated run"]];
/** One count as the form holds it: its times as recorded (`fromAt`, `toAt`) stand until somebody types another. */
interface Count { id: string; process: string; unit: string; method: string; done: string; from: string | null; to: string | null; basis: string; fromAt: string | null; toAt: string | null }
interface Words { system: string | null; began: string | null; ended: string | null; goingOn: boolean | null; source: string | null; why: string }
const UNTOUCHED: Words = { system: null, began: null, ended: null, goingOn: null, source: null, why: "" };

const countsOf = (document: Doc | null): Count[] => list(document?.counts).map(obj).map((one) => ({
  id: text(one?.id) ?? "", process: text(one?.process) ?? "", unit: text(one?.unit) ?? "", method: text(one?.method) ?? "", done: String(whole(one?.done) ?? ""),
  from: null, to: null, basis: text(one?.basis) ?? "", fromAt: text(one?.from), toAt: text(one?.to),
}));

/** What stands on record, for a form that writes its next version. */
interface Standing { outage: string; digest: string; document: Doc; zone: string | null }

function Form({ deployment, standing = null, onRecorded }: { deployment: string; standing?: Standing | null; onRecorded?: (fresh: Fresh) => void }) {
  // Only what was typed is held: the rest is read from what stands now, so another person's change is shown and not written over.
  const [typed, setTyped] = useState<Words>(UNTOUCHED), [zone, setZone] = useState(() => standing?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [edited, setCounts] = useState<Count[] | null>(null), [problem, setProblem] = useState<string | null>(null);
  const was = standing?.document ?? null, began = text(was?.began_at), ended = text(was?.ended_at);
  const form = {
    system: typed.system ?? text(was?.system) ?? "", began: typed.began ?? wallIn(began, zone.trim()), ended: typed.ended ?? wallIn(ended, zone.trim()),
    goingOn: typed.goingOn ?? false, source: typed.source ?? text(was?.source) ?? "", why: typed.why,
  };
  const counts = edited ?? countsOf(was);
  const write = useRecordWrite<Record<string, unknown>>({
    what: "this outage", recorded: standing === null ? "Recorded. Its orders can be handed in below." : "Recorded. What stood before stays on the record.",
    refused: { supersedes_not_head: "Somebody changed this outage in between, so nothing was recorded. It is being read again: look at what stands now, then send it again." },
    changed: ["supersedes_not_head"], feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/outages`,
    onRecorded: (number) => { setTyped(UNTOUCHED); setCounts(null); if (number !== null) onRecorded?.({ outage: number, zone }); },
    send: (body) => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/outages`, body],
  });
  const put = (field: "system" | "began" | "ended" | "source" | "why") => (event: { target: { value: string } }) => { setTyped({ ...typed, [field]: event.target.value }); setProblem(null); };
  const count = (at: number, field: keyof Count) => (event: { target: { value: string } }) => { setCounts(counts.map((one, i) => (i === at ? { ...one, [field]: event.target.value } : one))); setProblem(null); };
  const add = () => {
    let next = 1;
    while (counts.some((one) => one.id === `count-${next}`)) next += 1;
    setCounts([...counts, { id: `count-${next}`, process: "", unit: "", method: "by_hand", done: "", from: null, to: null, basis: "observed", fromAt: null, toAt: null }]);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong: string[] = [];
    // A time nobody typed goes back as it was recorded, to the second.
    const moment = (local: string | null, recorded: string | null, what: string) => {
      if (local === null && recorded !== null) return recorded;
      const read = momentIn(local ?? "", zone.trim());
      if ("at" in read) return read.at;
      wrong.push(`${what}: ${read.problem}`);
      return "";
    };
    if (form.system.trim() === "") wrong.push("Say which system it was.");
    const from = moment(typed.began, began, "When it began"), to = form.goingOn ? null : moment(typed.ended, ended, "When it ended");
    const made = counts.map((one, i) => {
      if (one.process.trim() === "" || one.unit.trim() === "" || !/^\d{1,8}$/.test(one.done.trim())) wrong.push(`Count ${i + 1}: say the work, the unit and a whole number done.`);
      return { id: one.id, process: one.process.trim(), unit: one.unit.trim(), method: one.method, done: Number(one.done), from: moment(one.from, one.fromAt, `Count ${i + 1}, from`), to: moment(one.to, one.toAt, `Count ${i + 1}, to`), basis: one.basis };
    });
    if (form.source.trim() === "") wrong.push("Say what the times rest on.");
    if (standing !== null && form.why.trim() === "") wrong.push("Say why this replaces what stands.");
    setProblem(wrong[0] ?? null);
    if (wrong.length === 0) write.send({
      document: { system: form.system.trim(), began_at: from, ended_at: to, source: form.source.trim(), counts: made },
      ...(standing === null ? {} : { outage: standing.outage, supersedes: standing.digest, why: form.why.trim() }),
    });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid={standing === null ? "new-outage" : "correct-outage"}>
      <div className="grid gap-2 sm:grid-cols-2">
        <Labelled label="Which system was away"><input className={FIELD} maxLength={200} value={form.system} onChange={put("system")} data-testid="outage-system" /></Labelled>
        <Labelled label="Time zone of the times below"><input className={FIELD} list="outage-zones" value={zone} onChange={(event) => { setZone(event.target.value); setProblem(null); }} data-testid="outage-zone" /></Labelled>
        <Labelled label="When it began"><input type="datetime-local" className={FIELD} value={form.began} onChange={put("began")} data-testid="outage-began" /></Labelled>
        <Labelled label="When it ended"><input type="datetime-local" className={FIELD} value={form.ended} disabled={form.goingOn} onChange={put("ended")} data-testid="outage-ended" /></Labelled>
      </div>
      <datalist id="outage-zones">{["UTC", ...((Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [])].map((one) => <option key={one} value={one} />)}</datalist>
      <label className="flex min-h-9 items-center gap-2 text-[12px] text-foreground"><input type="checkbox" checked={form.goingOn} onChange={(event) => { setTyped({ ...typed, goingOn: event.target.checked }); setProblem(null); }} data-testid="outage-going-on" />Still going on: no end is stated</label>
      <Labelled label="What the times rest on"><input className={FIELD} maxLength={300} value={form.source} onChange={put("source")} data-testid="outage-source" /></Labelled>
      {standing !== null && <Labelled label="Why this replaces what stands"><input className={FIELD} maxLength={1000} value={form.why} onChange={put("why")} data-testid="outage-why" /></Labelled>}
      {counts.map((one, i) => (
        <fieldset key={one.id} className="grid gap-2 rounded-lg border border-border/60 p-2 sm:grid-cols-2">
          <legend className="px-1 text-[12px] font-medium text-foreground">Count {i + 1}: work done meanwhile</legend>
          <Labelled label="Which work, such as orders"><input className={FIELD} maxLength={200} value={one.process} onChange={count(i, "process")} /></Labelled>
          <Labelled label="One piece of it, such as order"><input className={FIELD} maxLength={200} value={one.unit} onChange={count(i, "unit")} /></Labelled>
          <Labelled label="How it was done"><select className={FIELD} value={one.method} onChange={count(i, "method")}>{METHODS.map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
          <Labelled label="How many were done"><input className={FIELD} inputMode="numeric" value={one.done} onChange={count(i, "done")} /></Labelled>
          <Labelled label="From"><input type="datetime-local" className={FIELD} value={one.from ?? wallIn(one.fromAt, zone.trim())} onChange={count(i, "from")} /></Labelled>
          <Labelled label="To"><input type="datetime-local" className={FIELD} value={one.to ?? wallIn(one.toAt, zone.trim())} onChange={count(i, "to")} /></Labelled>
          <Labelled label="What the count rests on"><select className={FIELD} value={one.basis} onChange={count(i, "basis")}>{BASES.map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
          <button type="button" className={`${BUTTON} self-end justify-self-start`} onClick={() => setCounts(counts.filter((_, at) => at !== i))}>Remove this count</button>
        </fieldset>
      ))}
      <p className={NOTE}>Counts of work done by hand may be left out.</p>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={add}>Add a count</button>
        <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : standing === null ? "Record the outage" : "Record the change"}</button>
      </div>
      <WhatBecame said={write.said} testId="outage-became" />
    </form>
  );
}

export default function NewOutage({ deployment, onRecorded }: { deployment: string; onRecorded: (fresh: Fresh) => void }) {
  return useAdmin() ? <OnDemand label="the form to state a new outage" testId="new-outage-open">{() => <Form deployment={deployment} onRecorded={onRecorded} />}</OnDemand> : null;
}

/** At one outage: say when it ended, or correct what stands. Nothing for a person who may not, or a row that cannot be read. */
export function CorrectOutage({ deployment, outage }: { deployment: string; outage: Doc }) {
  const admin = useAdmin(), [open, setOpen] = useState(false);
  const ref = text(outage.outage), digest = text(obj(outage.word)?.digest), document = obj(outage.document);
  if (!admin || ref === null || digest === null || document === null) return null;
  return (
    <div className="space-y-2">
      <button type="button" className="min-h-9 text-left text-[12px] font-medium text-primary hover:underline" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="correct-outage-open">
        {document.ended_at === null ? "Still going on. Say when it ended" : "Correct the times"}
      </button>
      {open && <Form deployment={deployment} standing={{ outage: ref, digest, document, zone: text(obj(outage.from_orders)?.time_zone) }} />}
    </div>
  );
}
