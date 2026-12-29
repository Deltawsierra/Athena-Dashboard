/**
 * The laws and rules a deployment is bound by (athena-backend assurance/legal_api.py), each with its versions; and why
 * one was replaced: the reason, and the words of whoever replaced it.
 *
 * REPLACING ONE asks for a reason and for why, and is an administrator's. A version is never changed: the next one is
 * recorded beside it, and the claims that rest on it go to a person for review. One that was replaced before a reason
 * was asked for says so in the backend's words. A first obligation is recorded on Athena-Backend. No Stop is on this
 * page or waits for it.
 */
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { known } from "@/lib/assuranceRecords";
import { notKeptYet } from "@/lib/exposure";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, CARD, FIELD, NOTE, WARN, useAdmin, useForms, type Forms, type FormWrite } from "@/components/records/parts";
import { FromBackend, useStored } from "@/components/asked/FromTheBackend";
import { SamplePanelLabel } from "@/sample";
import { OnDemand } from "./history";
import { WhatBecame } from "./recordWrite";
import { Chip, Fact, Moment, NotInHand, Section, dayWords, served } from "./parts";

const KINDS: Record<string, string> = { statute: "a law", regulation: "a regulation", binding_guidance: "binding guidance", case_law: "case law", advisory: "advice, not binding" };
const REASONS = { "": "Choose one", newer_version: "There is a newer version of it", rule_changed: "The rule itself changed", corrected: "The entry was wrong and is corrected", expired: "It has expired", subject_changed: "What it is about changed", other: "Another reason" };

const onDay = (day: unknown): string => (text(day) === null ? "a day that is not known" : dayWords(text(day)!));

/** Why it was replaced, as it is kept; nothing where nothing replaced it. */
export function ReplacedBecause({ of }: { of: Doc | null }) {
  if (of === null || !Object.hasOwn(of, "replaced_because")) return of !== null && text(of.superseded_by) !== null ? <p className={NOTE} data-testid="replaced-because">Replaced. Why is not known: this Athena-Backend does not say it yet.</p> : null;
  const said = obj(of.replaced_because);
  if (said === null) return null;
  return <p className="text-[13px] text-foreground [overflow-wrap:anywhere]" data-testid="replaced-because">Replaced: {text(said.reason_words) ?? "no reason was served"}{text(said.why) !== null && <>. Why: {text(said.why)}</>}</p>;
}

function NextVersion({ write, now }: { write: FormWrite; now: string }) {
  const [form, setForm] = useState({ source_version: "", operative_date: "", reason: "", why: "" }), [problem, setProblem] = useState<string | null>(null);
  const put = (field: keyof typeof form) => (event: { target: { value: string } }) => { setForm({ ...form, [field]: event.target.value }); setProblem(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (form.source_version.trim() === "" || form.operative_date === "") return setProblem("Say which version it is, and from which day it applies.");
    if (form.reason === "" || form.why.trim() === "") return setProblem("Say the reason, and why in your own words. Both are kept with the old version.");
    write.send({ source_version: form.source_version.trim(), operative_date: form.operative_date, reason: form.reason, why: form.why.trim() });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="replace-form">
      <p className={NOTE}>The next version takes the place of {now}. What you do not say here stays as it was. Every claim that rests on it goes to a person for review.</p>
      <div className="grid gap-2 sm:grid-cols-2 [&_label]:block [&_label]:space-y-1 [&_label]:text-[12px] [&_label]:text-muted-foreground">
        <label><span>The new version</span><input className={FIELD} maxLength={64} value={form.source_version} onChange={put("source_version")} /></label>
        <label><span>Applies from</span><input className={FIELD} type="date" value={form.operative_date} onChange={put("operative_date")} /></label>
        <label><span>Reason</span><select className={FIELD} value={form.reason} onChange={put("reason")} data-testid="replace-reason">{Object.entries(REASONS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></label>
        <label><span>Why, in your own words</span><input className={FIELD} maxLength={2000} value={form.why} onChange={put("why")} data-testid="replace-why" /></label>
      </div>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Record the next version"}</button>
      <WhatBecame said={write.said} testId="replace-became" />
    </form>
  );
}

function Versions({ deployment, uuid }: { deployment: string; uuid: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/legal-obligations/${encodeURIComponent(uuid)}`]);
  return <FromBackend read={read} what="the versions of this obligation">{(answer) => <VersionsView history={obj(answer.history)} />}</FromBackend>;
}
export function VersionsView({ history }: { history: Doc | null }) {
  const versions = list(history?.versions).map(obj);
  if (!Array.isArray(history?.versions)) return <p className={WARN}>Its versions could not be read.</p>;
  return (
    <ol className="space-y-2 border-l border-border/60 pl-3" data-testid="versions">{versions.map((one, i) => (
      <li key={i}><p className="text-[13px] font-medium text-foreground">Version {text(one?.source_version) ?? "not known"}, applies from {onDay(one?.operative_date)}</p>
        <p className={NOTE}>Recorded by {text(one?.recorded_by) ?? "nobody on record"} on <Moment iso={text(one?.recorded_at)} /></p>
        <ReplacedBecause of={one} /></li>
    ))}{history?.truncated === true && <li className={WARN}>There are more versions than are listed.</li>}</ol>
  );
}

export function ObligationsView({ answer, deployment, forms, url }: { answer: Doc; deployment?: string; forms?: Forms; url?: string }) {
  if (!Array.isArray(answer.obligations)) return <p className={WARN}>The obligations could not be read, so what this deployment is bound by is not known here.</p>;
  const all = list(answer.obligations).map(obj), now = all.filter((one) => one?.current === true).length, before = all.filter((one) => one?.current === false).length, unsaid = all.length - now - before;
  return (
    <div className="space-y-3">
      <p className="text-[16px] font-semibold leading-snug text-foreground">{all.length === 0 ? "No law or rule is on record for this deployment. That does not say that none applies." : `${now} in force on record, ${before} replaced${unsaid > 0 ? `, ${unsaid} of which that is not known` : ""}.`}</p>
      <ul className="space-y-3">{all.map((one, i) => {
        const uuid = text(one?.uuid), key = `replace ${uuid}`, version = text(one?.source_version) ?? "a version that is not known";
        return (
          <li key={uuid ?? i} className={CARD} data-testid="obligation">
            <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]"><span>{text(one?.source) ?? "One that was not named"}</span><Chip tone={one?.current === true ? "info" : "neutral"}>{one?.current === true ? "in force" : one?.current === false ? "replaced" : "not known"}</Chip></p>
            <div className="grid gap-1 sm:grid-cols-2"><Fact label="Where">{text(one?.jurisdiction) ?? "not known"}, {known(KINDS, text(one?.authority_tier)) ?? "of a kind that is not known"}</Fact><Fact label="Version">{version}, applies from {onDay(one?.operative_date)}</Fact></div>
            <ReplacedBecause of={one} />
            {deployment !== undefined && uuid !== null && <OnDemand label="every version, and why each was replaced" testId="obligation-versions">{() => <Versions deployment={deployment} uuid={uuid} />}</OnDemand>}
            {forms !== undefined && url !== undefined && uuid !== null && one?.current === true && <OnDemand label="the form for its next version" testId="obligation-replace" open={forms.open === key} onToggle={forms.toggle(key)}>{() => <NextVersion now={version} write={forms.form(key, `${url}/${encodeURIComponent(uuid)}/supersede`)} />}</OnDemand>}
          </li>
        );
      })}</ul>
      {answer.truncated === true && <p className={WARN}>There are more than are listed here.</p>}
      <p className={NOTE}>A first entry is recorded on Athena-Backend.{forms === undefined && deployment !== undefined ? " An administrator records a next version here." : ""}</p>
    </div>
  );
}

const TITLE = "The laws and rules it is bound by", icon = <Scale className="h-4 w-4 text-primary" />;
export const ObligationsSample = ({ answer }: { answer: { list: unknown; history: unknown } }) => <Section title={TITLE} icon={icon} testId="obligations-section"><SamplePanelLabel /><ObligationsView answer={obj(answer.list) ?? {}} /><VersionsView history={obj(answer.history)} /></Section>;

export default function ObligationsScreen({ deployment }: { deployment: string }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(deployment)}/legal-obligations`, admin = useAdmin();
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/legal-obligations`] });
  const forms = useForms({ what: "the next version", recorded: "Recorded. The old version stays, with why it was replaced.", feeds: url, refused: {} });
  const source = served(query), answer = source.state === "ready" ? obj(source.data) : null;
  return (
    <Section title={TITLE} icon={icon} testId="obligations-section">
      {forms.became}
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend keeps no laws and rules yet. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="the laws and rules it is bound by" />
          : answer === null ? <p className={WARN}>The answer could not be read, so what this deployment is bound by is not known here.</p>
            : <ObligationsView answer={answer} deployment={deployment} url={url} forms={admin ? forms : undefined} />}
    </Section>
  );
}
