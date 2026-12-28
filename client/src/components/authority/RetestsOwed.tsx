/**
 * The retests that are owed (athena-backend assurance/records/result_parts.py): a result rests on
 * parts, such as the model route or the program that reads the reports, and is old when one of them
 * changed. Each line says which part changed, who does the test again, and by which day. Drawn under
 * the plans of repairs and under the ways back to service.
 *
 * It runs no test. A result nobody recorded the parts of is not here, and the page says so. A retest
 * nobody was named for is said to be that. No Stop is on it or waits for it, and it polls nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, recordsAt, useForms, type FormWrite } from "@/components/records/parts";
import { answeredFor, OnDemand } from "./history";
import { NotInHand, Section, dayWords, served } from "./parts";
import { WhatBecame } from "./recordWrite";
import { accountOf } from "./RepairPlanForm";

const REFUSED: Record<string, string> = {
  nothing_owed: "Not recorded: this retest is not owed any more. The list is being read again.",
  raced: "Not recorded: somebody else was named for this retest at the same moment. The list is being read again: read it first.",
  day_malformed: "Not recorded: choose today or a later day.",
  owner_not_active: "Not recorded: the account named is not an active one on Athena-Backend.",
};

function OwnerForm({ write, owed }: { write: FormWrite; owed: Doc }) {
  const { said, pending, busy, send } = write, again = obj(owed.owner) !== null, today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ owner: "", due: "", why: "" }), [problem, setProblem] = useState<string | null>(null);
  const put = (some: Partial<typeof form>) => { setForm({ ...form, ...some }); setProblem(null); };
  return (
    <form className="space-y-2" data-testid="owner-form" onSubmit={(event) => {
      event.preventDefault();
      const owner = accountOf(form.owner);
      const missing = owner === null ? "Name the person by their account's number on Athena-Backend, as user:12."
        : !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(form.due) || form.due < today ? "Choose today or a later day." : again && form.why.trim() === "" ? "Say why this changes." : null;
      if (missing !== null) return setProblem(missing);
      send({ owed: text(owed.owed), ref: text(owed.ref), owner, due_on: form.due, why: form.why.trim() === "" ? null : form.why.trim() });
    }}>
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="Who does it: their account's number on Athena-Backend"><input className={FIELD} value={form.owner} placeholder="user:12" disabled={pending} autoComplete="off" onChange={(event) => put({ owner: event.target.value })} data-testid="owner-person" /></Labelled>
        <Labelled label="By which day"><input type="date" className={FIELD} value={form.due} min={today} disabled={pending} onChange={(event) => put({ due: event.target.value })} data-testid="owner-due" /></Labelled>
      </div>
      <Labelled label={again ? "Why this changes" : "Why, if you want to say"}><input className={FIELD} value={form.why} maxLength={1000} disabled={pending} autoComplete="off" onChange={(event) => put({ why: event.target.value })} data-testid="owner-why" /></Labelled>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-owner">{pending ? "Recording…" : "Record who does it"}</button>
      <WhatBecame said={said} testId="owner-said" />
    </form>
  );
}

export default function RetestsOwed({ deployment }: { deployment: string }) {
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/result-parts`] });
  const forms = useForms({ what: "who does the retest", recorded: "Athena-Backend recorded who does it.", feeds: recordsAt(deployment, "result-parts"), refused: REFUSED, changed: ["nothing_owed", "raced"] });
  const source = served(query), read = source.state === "ready" ? obj(source.data) : null, owed = list(read?.retests_owed).map(obj);
  const body = () => {
    if (notKeptYet(query.error)) return <p className={NOTE} data-testid="owed-not-kept">Not known: this Athena-Backend does not keep which parts a result rests on yet. A newer version does.</p>;
    if (source.state !== "ready") return <NotInHand source={source} what="the retests that are owed" />;
    if (read === null || !Array.isArray(read.retests_owed) || !answeredFor(text(read.deployment), deployment)) return <p className={WARN} data-testid="owed-unreadable">The answer could not be read, so whether a retest is owed is not known here.</p>;
    const alone = owed.filter((one) => one?.owner === null).length, late = owed.filter((one) => one?.late === true).length, unknown = whole(read.not_known_count);
    return (
      <>
        <p className="text-[14px] font-semibold text-foreground" data-testid="owed-count">
          {owed.length === 0 ? "No retest is owed for a result whose parts are on record." : `${owed.length} ${owed.length === 1 ? "retest is" : "retests are"} owed: ${alone} of ${owed.length} with nobody named, ${late} of ${owed.length} late.`}
        </p>
        {unknown !== null && unknown > 0 && <p className={WARN}>Of {whole(read.result_count) ?? "a number not said of"} results, {unknown} cannot be judged: nobody said which version of a part is in use.</p>}
        {read.truncated === true && <p className={WARN} data-testid="owed-cut">Only the newest results were compared here, so more may be owed.</p>}
        <ul className="space-y-3">
          {owed.map((one, i) => {
            const key = `owner ${text(one?.ref) ?? i}`, owner = obj(one?.owner);
            if (one === null) return <li key={i} className={WARN}>A retest that could not be read.</li>;
            return (
              <li key={key} className={CARD} data-testid="owed" data-late={String(one.late === true)}>
                <h3 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={one.what} absent="A test that was not named" /></h3>
                <p className="text-[13px] text-foreground [overflow-wrap:anywhere]" data-testid="owed-because">What changed: {list(one.because).map((each) => text(each) ?? "something that could not be read").join("; ") || "not said"}.</p>
                <p className={owner === null || one.late === true ? "text-[13px] font-medium text-amber-400" : "text-[13px] text-foreground"} data-testid="owed-who">
                  {owner === null ? (one.owner === null ? "Nobody is named to do it." : "Who does it could not be read.") : <>{text(owner.name) ?? "Somebody whose name was not served"} does it by {text(one.due_on) === null ? "a day that was not said" : dayWords(text(one.due_on)!)}{one.late === true && ", and that day is over"}.</>}
                </p>
                {text(one.ref) !== null && <OnDemand label={owner === null ? "the form to name who does it" : "the form to change who does it"} testId="owner" open={forms.open === key} onToggle={forms.toggle(key)}>{() => <OwnerForm write={forms.form(key, recordsAt(deployment, "result-parts/owners"))} owed={one} />}</OnDemand>}
              </li>
            );
          })}
        </ul>
        {list(read.limits).map((one, i) => <p key={i} className={NOTE}>{sentence(text(one) ?? "a limit that could not be read")}</p>)}
      </>
    );
  };
  return (
    <Section title="Retests that are owed" icon={<RotateCcw className="h-4 w-4 text-primary" />} testId="owed-section">
      <p className={NOTE}>A result rests on parts, such as the program that reads the reports. When a part changes, the result is old and its test is owed again.</p>
      {forms.became}
      {body()}
    </Section>
  );
}
