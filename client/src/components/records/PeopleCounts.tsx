/**
 * How many people an incident affects (athena-backend assurance/records/people.py), each
 * counted once: the fewest and the most, the sources read and missing, and for each later count
 * what changed and why.
 *
 * The sentence and the numbers are the backend's. A count with a source missing says that there
 * may be more, and one that was changed after it was recorded has no number at all.
 *
 * ONE FORM: an administrator pastes what the counting tool wrote, with the reason a count
 * changed. No number is typed here and no file is taken; Athena-Backend checks that the numbers
 * come to their total.
 */
import { useState, type FormEvent } from "react";
import { Users } from "lucide-react";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { known, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Section, When, type Tone } from "@/components/authority/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, CARD, FIELD, Labelled, NOTE, NOT_KNOWN, RecordPages, SERVED, Say, WARN, lines, recordsAt, useAdmin, useForms, type FormWrite, type Forms } from "./parts";

const STATE: Record<string, { chip: string; tone: Tone }> = {
  complete: { chip: "every source was read", tone: "info" }, incomplete: { chip: "not complete", tone: "caution" }, unreadable: { chip: "cannot be read", tone: "critical" },
};
const REFUSED: Record<string, string> = {
  count_malformed: "it is not a count as the counting tool writes one, or its numbers do not come to its total",
  names_a_person: "it names an address or a long number: say it without",
  finding_required: "the incident is not named by a finding's id",
  finding_unknown: "this deployment has no finding with that id",
  supersedes_not_head: "another count of this incident was recorded before this one arrived: read it again first",
  nothing_changed: "it says what the count in force already says",
  raced: "another count of this incident was recorded at the same moment: read it again first",
};
/** The most the backend takes in one body (api.py MAX_BODY_BYTES), less what goes round the count. */
const PASTED_MOST = 60 * 1024;
const FINDING = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What was pasted, as the count it holds, or why it is none. */
export function countOf(pasted: string): { count: Doc } | { problem: string } {
  if (new TextEncoder().encode(pasted).length > PASTED_MOST) return { problem: "This is longer than Athena-Backend takes: 60 KB." };
  try {
    const count = obj(JSON.parse(pasted));
    if (count !== null && count.schema === "mythos.people-count/1") return { count };
  } catch { /* said below */ }
  return { problem: "This is not what the counting tool writes: paste the whole of its answer, from the first brace to the last." };
}

function CountForm({ write, follows }: { write: FormWrite; follows: { finding: string; digest: string } | null }) {
  const [finding, setFinding] = useState(follows?.finding ?? ""), [pasted, setPasted] = useState(""), [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { said, pending, busy, send } = write;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!FINDING.test(finding.trim())) return setProblem("Name the incident by its finding's id.");
    const read = countOf(pasted);
    if ("problem" in read) return setProblem(read.problem);
    if (follows !== null && reason.trim() === "") return setProblem("Say why the count changed.");
    setProblem(null);
    send({ finding: finding.trim(), count: read.count, supersedes: follows?.digest ?? null, reason: reason.trim() === "" ? null : reason.trim() });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="count-form">
      {follows === null && (
        <Labelled label="The incident: its finding's id">
          <input className={FIELD} value={finding} disabled={pending} autoComplete="off" onChange={(event) => { setFinding(event.target.value); setProblem(null); }} data-testid="count-finding" />
        </Labelled>
      )}
      <Labelled label="What the counting tool wrote, pasted whole">
        <textarea className={`${FIELD} min-h-28 font-mono`} value={pasted} disabled={pending} spellCheck={false} onChange={(event) => { setPasted(event.target.value); setProblem(null); }} data-testid="count-pasted" />
      </Labelled>
      {follows !== null && (
        <Labelled label="Why the count changed">
          <input className={FIELD} value={reason} maxLength={500} disabled={pending} autoComplete="off" onChange={(event) => { setReason(event.target.value); setProblem(null); }} data-testid="count-reason" />
        </Labelled>
      )}
      <p className={NOTE}>The tool counts on your own machine and writes numbers alone. Paste no list of people. A count is never edited: this one stands beside those before it.</p>
      {problem !== null && <p role="alert" className={WARN} data-testid="count-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-count">{pending ? "Recording…" : "Record this count"}</button>
      <WhatBecame said={said} testId="count-said" />
    </form>
  );
}

const signed = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? (value > 0 ? `+${value}` : String(value)) : NOT_KNOWN);

function Change({ row }: { row: Doc }) {
  const changed = obj(row.changed);
  if (whole(row.version) === 1) return null;
  if (changed === null) return <p className={WARN} data-testid="count-changed">What changed since the count before it is not known. The reason given: <Say value={row.reason} absent="none was served" />.</p>;
  const names = (value: unknown, words: string) => (lines(value).length === 0 ? null : <li>{words}: <span className="text-foreground">{lines(value).join(", ")}</span></li>);
  return (
    <div className="space-y-0.5 text-[12px] text-muted-foreground" data-testid="count-changed">
      <p>Changed because: <Say value={row.reason} absent="no reason was served" /></p>
      <ul className="pl-3">
        <li>the fewest {signed(changed.at_least)}, the most {signed(changed.at_most)}</li>
        {names(changed.sources_added, "sources added")}{names(changed.sources_gone, "sources no longer read")}{names(changed.sources_read_again, "sources read again")}
      </ul>
    </div>
  );
}

function Count({ deployment, row, admin, forms }: { deployment: string; row: Doc; admin: boolean; forms: Forms }) {
  const state = text(row.state), word = known(STATE, state), document = state === "unreadable" ? null : obj(row.document), people = obj(document?.people), doubles = obj(document?.doubles);
  const uuid = text(row.count) ?? "", finding = text(row.finding), digest = text(row.content_digest), missing = list(document?.missing).map(obj);
  const facts = `facts ${uuid}`, form = `form ${uuid}`, { open, toggle } = forms;
  return (
    <li className={CARD} data-testid="people-count" data-state={state ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">Incident <Say value={finding} absent="not named" /></h3>
        <span className={NOTE}>count {whole(row.version) ?? NOT_KNOWN}</span>
        <Chip tone={word?.tone ?? "critical"}>{word?.chip ?? `not recognised here: ${state ?? "nothing served"}`}</Chip>
        {row.in_force !== true && <Chip tone="neutral">a later count replaces it</Chip>}
      </div>
      <p className="text-[14px] text-foreground" data-testid="count-says"><Say value={row.says} absent="what it says was not served, so how many are affected is not known" /></p>
      {document !== null && (
        <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
          <Fact label="The fewest"><span className="text-foreground">{whole(people?.at_least) ?? NOT_KNOWN}</span></Fact>
          <Fact label="The most"><span className="text-foreground">{whole(people?.at_most) ?? NOT_KNOWN}</span></Fact>
          <Fact label="Counted"><When iso={text(document.counted_at)} /></Fact>
          <Fact label="Recorded"><When iso={text(row.recorded_at)} /> by <Say value={row.recorded_by_ref} /></Fact>
        </div>
      )}
      {missing.length > 0 && <ul data-testid="count-missing">{missing.map((one, index) => <li key={index} className={WARN}>Missing: {text(one?.name) ?? "a source with no name"}, because {text(one?.why) ?? "no reason was served"}.</li>)}</ul>}
      <Change row={row} />
      {document !== null && (
        <OnDemand label="the sources it was counted from" testId="count-sources" open={open === facts} onToggle={toggle(facts)}>
          {() => (
            <>
              <ul className="space-y-1 text-[12px] text-muted-foreground">
                {list(document.sources).map(obj).map((one, index) => (
                  <li key={index}><Say value={one?.name} absent="a source that could not be read" />: {whole(one?.people) ?? NOT_KNOWN} people in {whole(one?.rows) ?? NOT_KNOWN} rows, told apart by {lines(one?.told_apart_by).join(", ") || NOT_KNOWN}; {whole(one?.rows_that_name_nobody) ?? NOT_KNOWN} rows name nobody</li>
                ))}
              </ul>
              <p className={NOTE}>Taken out so that each person counts once: {whole(doubles?.within_a_source) ?? NOT_KNOWN} rows within a source, and {whole(doubles?.between_sources) ?? NOT_KNOWN} people in more than one.</p>
            </>
          )}
        </OnDemand>
      )}
      {admin && row.in_force === true && finding !== null && digest !== null && RECORD_DIGEST.test(digest) && (
        <OnDemand label="the form for a new count" testId="count-next" open={open === form} onToggle={toggle(form)}>
          {() => <CountForm write={forms.form(form, recordsAt(deployment, SERVED.people.path))} follows={{ finding, digest }} />}
        </OnDemand>
      )}
    </li>
  );
}

export default function PeopleCounts({ deployment }: { deployment: string }) {
  const admin = useAdmin();
  const forms = useForms({
    what: "this count", recorded: "Athena-Backend recorded the count. The counts are read again from it.",
    feeds: recordsAt(deployment, SERVED.people.path), refused: REFUSED,
  });
  return (
    <Section title="People affected" icon={<Users className="h-4 w-4 text-primary" />} testId="people-section">
      <p className={NOTE}>How many people each incident affects, each counted once, with the fewest and the most there can be. Every count is kept, the newest first. No name of a person is recorded.</p>
      {admin && (
        <OnDemand label="the form for an incident's first count" testId="count-first" open={forms.open === "first"} onToggle={forms.toggle("first")}>
          {() => <CountForm write={forms.form("first", recordsAt(deployment, SERVED.people.path))} follows={null} />}
        </OnDemand>
      )}
      {forms.became}
      <RecordPages deployment={deployment} named={SERVED.people} none="No count is recorded for an incident of this deployment, so how many people are affected is not known here.">
        {(page) => <ul className="space-y-3">{page.rows.map((row, index) => <Count key={text(row.count) ?? index} deployment={deployment} row={row} admin={admin} forms={forms} />)}</ul>}
      </RecordPages>
    </Section>
  );
}
