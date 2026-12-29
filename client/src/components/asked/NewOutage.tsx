/**
 * The form an administrator states a new outage with (server/own-orders.ts), so that orders can be handed in for it.
 * Athena-Backend judges it and says in its own words what it refuses. A time is given as the clocks of a chosen zone
 * showed it and sent with its offset (lib/momentIn.ts). No Stop is on it or waits for it.
 */
import { useState, type FormEvent } from "react";
import { BUTTON, FIELD, Labelled, NOTE, WARN, useAdmin } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import { momentIn } from "@/lib/momentIn";
import type { Fresh } from "./OwnOrders";

const METHODS: Array<[string, string]> = [["paper", "On paper"], ["by_hand", "By hand"], ["another_route", "Another way"], ["usual", "As usual (an ordinary day)"]];
const BASES: Array<[string, string]> = [["observed", "Counted as it happened"], ["reported", "Somebody said so"], ["inferred", "Worked out from other records"], ["simulated", "From a simulated run"]];
const EMPTY = { system: "", began: "", ended: "", goingOn: false, source: "" };
const COUNT = { process: "", unit: "", method: "by_hand", done: "", from: "", to: "", basis: "observed" };

function Form({ deployment, onRecorded }: { deployment: string; onRecorded: (fresh: Fresh) => void }) {
  const [form, setForm] = useState(EMPTY), [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [counts, setCounts] = useState<Array<typeof COUNT>>([]), [problem, setProblem] = useState<string | null>(null);
  const write = useRecordWrite<Record<string, unknown>>({
    what: "this outage", recorded: "Recorded. Its orders can be handed in below.", refused: {},
    feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/outages`,
    onRecorded: (number) => { setForm(EMPTY); setCounts([]); if (number !== null) onRecorded({ outage: number, zone }); },
    send: (body) => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/outages`, body],
  });
  const put = (field: keyof typeof form) => (event: { target: { value: string } }) => { setForm({ ...form, [field]: event.target.value }); setProblem(null); };
  const count = (at: number, field: keyof typeof COUNT) => (event: { target: { value: string } }) => { setCounts(counts.map((one, i) => (i === at ? { ...one, [field]: event.target.value } : one))); setProblem(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong: string[] = [];
    const moment = (local: string, what: string) => {
      const read = momentIn(local, zone.trim());
      if ("at" in read) return read.at;
      wrong.push(`${what}: ${read.problem}`);
      return "";
    };
    if (form.system.trim() === "") wrong.push("Say which system it was.");
    const began = moment(form.began, "When it began"), ended = form.goingOn ? null : moment(form.ended, "When it ended");
    const made = counts.map((one, i) => {
      if (one.process.trim() === "" || one.unit.trim() === "" || !/^\d{1,8}$/.test(one.done.trim())) wrong.push(`Count ${i + 1}: say the work, the unit and a whole number done.`);
      return { id: `count-${i + 1}`, process: one.process.trim(), unit: one.unit.trim(), method: one.method, done: Number(one.done), from: moment(one.from, `Count ${i + 1}, from`), to: moment(one.to, `Count ${i + 1}, to`), basis: one.basis };
    });
    if (form.source.trim() === "") wrong.push("Say what the times rest on.");
    setProblem(wrong[0] ?? null);
    if (wrong.length === 0) write.send({ document: { system: form.system.trim(), began_at: began, ended_at: ended, source: form.source.trim(), counts: made } });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="new-outage">
      <div className="grid gap-2 sm:grid-cols-2">
        <Labelled label="Which system was away"><input className={FIELD} maxLength={200} value={form.system} onChange={put("system")} data-testid="outage-system" /></Labelled>
        <Labelled label="Time zone of the times below"><input className={FIELD} list="outage-zones" value={zone} onChange={(event) => { setZone(event.target.value); setProblem(null); }} data-testid="outage-zone" /></Labelled>
        <Labelled label="When it began"><input type="datetime-local" className={FIELD} value={form.began} onChange={put("began")} data-testid="outage-began" /></Labelled>
        <Labelled label="When it ended"><input type="datetime-local" className={FIELD} value={form.ended} disabled={form.goingOn} onChange={put("ended")} data-testid="outage-ended" /></Labelled>
      </div>
      <datalist id="outage-zones">{["UTC", ...((Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [])].map((one) => <option key={one} value={one} />)}</datalist>
      <label className="flex min-h-9 items-center gap-2 text-[12px] text-foreground"><input type="checkbox" checked={form.goingOn} onChange={(event) => { setForm({ ...form, goingOn: event.target.checked }); setProblem(null); }} data-testid="outage-going-on" />Still going on: no end is stated</label>
      <Labelled label="What the times rest on"><input className={FIELD} maxLength={300} value={form.source} onChange={put("source")} data-testid="outage-source" /></Labelled>
      {counts.map((one, i) => (
        <fieldset key={i} className="grid gap-2 rounded-lg border border-border/60 p-2 sm:grid-cols-2">
          <legend className="px-1 text-[12px] font-medium text-foreground">Count {i + 1}: work done meanwhile</legend>
          <Labelled label="Which work, such as orders"><input className={FIELD} maxLength={200} value={one.process} onChange={count(i, "process")} /></Labelled>
          <Labelled label="One piece of it, such as order"><input className={FIELD} maxLength={200} value={one.unit} onChange={count(i, "unit")} /></Labelled>
          <Labelled label="How it was done"><select className={FIELD} value={one.method} onChange={count(i, "method")}>{METHODS.map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
          <Labelled label="How many were done"><input className={FIELD} inputMode="numeric" value={one.done} onChange={count(i, "done")} /></Labelled>
          <Labelled label="From"><input type="datetime-local" className={FIELD} value={one.from} onChange={count(i, "from")} /></Labelled>
          <Labelled label="To"><input type="datetime-local" className={FIELD} value={one.to} onChange={count(i, "to")} /></Labelled>
          <Labelled label="What the count rests on"><select className={FIELD} value={one.basis} onChange={count(i, "basis")}>{BASES.map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
          <button type="button" className={`${BUTTON} self-end justify-self-start`} onClick={() => setCounts(counts.filter((_, at) => at !== i))}>Remove this count</button>
        </fieldset>
      ))}
      <p className={NOTE}>Counts of work done by hand may be left out.</p>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={() => setCounts([...counts, COUNT])}>Add a count</button>
        <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Record the outage"}</button>
      </div>
      <WhatBecame said={write.said} testId="outage-became" />
    </form>
  );
}

export default function NewOutage({ deployment, onRecorded }: { deployment: string; onRecorded: (fresh: Fresh) => void }) {
  return useAdmin() ? <OnDemand label="the form to state a new outage" testId="new-outage-open">{() => <Form deployment={deployment} onRecorded={onRecorded} />}</OnDemand> : null;
}
