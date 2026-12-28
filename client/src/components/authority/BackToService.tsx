/**
 * An incident's way back to service (athena-backend assurance/records/recovery_reads.py): eight gates,
 * each open, not open or not known, with who said so and what it rests on; whether service is back;
 * whether remote control can be trusted, which is another question with another owner; and the steps of
 * the work. One incident is a page of its own (?finding=); without one, the page lists each.
 *
 * AT THE TOP, ONE SENTENCE: may service be called back, and if not, what is missing (lib/recovery.ts
 * `wayOf`), from the backend's own reading. An answer that does not hold together reads not known. A
 * gate somebody accepted is shown as accepted beside its reading and never in the color of an open one.
 * A step done out of turn stays shown as that.
 *
 * IT BRINGS NOTHING BACK and stops nothing: a record on it is what a person said, with their name. No
 * Stop is on it or waits for it: it polls nothing, and one form is open at a time.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { DoorOpen, Printer } from "lucide-react";
import { known, recordPage, sentence, whole, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { NO_LONGER, NOT_KNOWN, NOT_OPEN, OPEN, WAY_SAYS, backHref, headlineOf, wayOf, type Way } from "@/lib/recovery";
import { cn } from "@/lib/utils";
import { CARD, NOTE, Say, WARN, counted, recordsAt, useForms, type Forms } from "@/components/records/parts";
import { Chip, Moment, Section, served, unreadableIn, type Tone } from "./parts";
import { HistoryPageFrame, HistoryPages, OnDemand, type PageSlot } from "./history";
import { AcceptForm, StepForm, WordForm } from "./RecoveryForms";
import RetestsOwed from "./RetestsOwed";

const LIST = "recoveries", TEXT = "text-[13px] text-foreground [overflow-wrap:anywhere]", HEAD = "text-[13px] font-semibold text-foreground";

const REFUSED: Record<string, string> = {
  gates_not_open: "Not recorded: service is called back only when each gate is open or accepted. What is missing stands at the top.",
  record_does_not_show_it: "Not recorded: the record does not show that this gate is open. Its line says what is missing.",
  supersedes_not_head: "Not recorded: somebody has said something new of this. It is being read again: read it, then decide.",
  raced: "Not recorded: another word was recorded at the same moment. It is being read again: read it first.",
  agreed_by_the_writer: "Not recorded: whoever recorded the word on this gate does not accept it. Ask somebody else who may.",
  nothing_to_accept: "This gate is open now, so there is nothing to accept. It is being read again.",
  already_recorded: "This is on record already. It is being read again.",
  owner_not_active: "Not recorded: the account named is not an active one on Athena-Backend.",
};
const CHANGED = ["supersedes_not_head", "raced", "nothing_to_accept", "already_recorded", "gates_not_open", "record_does_not_show_it"];

const EDGE: Record<Way["is"], string> = { back: "border-emerald-500/50", may: "border-emerald-500/50", not_yet: "border-amber-500/50", fallen: "border-sev-high/50", not_known: "border-sev-high/50" };
const TONE: Record<string, Tone> = {
  [OPEN]: "positive", back: "positive", trusted: "positive", "there is none": "neutral", closed: "positive",
  [NOT_OPEN]: "critical", "not back": "caution", "not trusted yet": "caution", "not closed": "neutral", "open again": "caution", [NOT_KNOWN]: "caution", [NO_LONGER]: "critical",
};

/** A reading in the backend's own word. One this console does not know is said to be that. */
function Reads({ value, testId }: { value: unknown; testId?: string }) {
  const word = text(value), tone = known(TONE, word);
  return <Chip tone={tone ?? "caution"} testId={testId}>{word === null ? NOT_KNOWN : tone === null ? `not recognized here: ${word}` : word}</Chip>;
}

/** The sentence at the top, what is missing, and the backend's own headline. */
export function WayBlock({ incident, small = false }: { incident: Doc; small?: boolean }) {
  const way = wayOf(incident), headline = headlineOf(incident);
  return (
    <div className={cn("space-y-2 rounded-lg border-l-4 bg-surface-1/40 px-4 py-3", EDGE[way.is])} data-testid="way" data-way={way.is}>
      <p className={cn("font-semibold text-foreground", small ? "text-[14px]" : "text-lg leading-snug")} data-testid="way-says">{WAY_SAYS[way.is]}</p>
      {way.is === "not_known" && <p className={WARN}>Athena-Backend&apos;s answer does not say it in full, or does not agree with itself, so nothing is concluded from it here.</p>}
      {way.is === "may" && <p className={TEXT}>{way.accepted === 0 ? `All ${way.total} gates are open.` : `${way.open} of ${way.total} gates are open and ${way.accepted} ${way.accepted === 1 ? "is" : "are"} accepted but not open.`} Nobody has called it back.</p>}
      {way.missing.length > 0 && (
        <div data-testid="way-missing">
          <p className="text-[12px] font-medium text-foreground">What is missing</p>
          <ul className="list-disc space-y-1 pl-5">{way.missing.map((one, i) => <li key={i} className={TEXT}>{sentence(one)}</li>)}</ul>
        </div>
      )}
      <p className={NOTE} data-testid="headline">{headline ?? "Athena-Backend's own sentence on it could not be read."}</p>
    </div>
  );
}

/** What a word rests on: each record by its kind and number, or in words what is held elsewhere. */
function RestsOn({ value }: { value: unknown }) {
  const all = list(value).map(obj);
  if (all.length === 0) return null;
  return <p className={NOTE} data-testid="rests-on">Rests on: <span className="text-foreground [overflow-wrap:anywhere]">{all.map((one) => (one?.kind === "elsewhere" ? text(one.ref) ?? "a thing not named" : `${text(one?.kind)?.replace(/_/g, " ") ?? "a record"} ${text(one?.ref) ?? "without a number"}`)).join("; ")}</span></p>;
}

function Lines({ label, value }: { label: string; value: unknown }) {
  const all = list(value);
  if (all.length === 0) return null;
  const say = (one: unknown): string => {
    const doc = obj(one);
    if (doc === null) return text(one) ?? "one that could not be read";
    const first = text(doc.what) ?? text(doc.text) ?? "one that was not named", more = text(doc.where) ?? text(doc.why) ?? text(doc.would_settle);
    const rests = list(doc.rests_on).map((each) => text(obj(each)?.ref)).filter((each): each is string => each !== null).join("; ");
    return `${first}${more !== null ? ` (${text(doc.would_settle) !== null ? "would be settled by: " : ""}${more})` : rests !== "" ? ` (shown by: ${rests})` : ""}`;
  };
  return <div className="text-[12px]"><span className="text-muted-foreground">{label}</span><ul className="list-disc pl-5">{all.map((one, i) => <li key={i} className="text-foreground [overflow-wrap:anywhere]">{say(one)}</li>)}</ul></div>;
}

/** Who said it, when, on what, and the words themselves. */
function Said({ word }: { word: unknown }) {
  const one = obj(word), held = obj(one?.document);
  if (one === null) return <p className={NOTE} data-testid="said" data-said="false">{word === null ? "Nobody has said anything of it." : "The word on record could not be read."}</p>;
  if (one.readable !== true) return <p className={WARN}>The word on record cannot be read: it is not as it was recorded.</p>;
  return (
    <div className="space-y-1" data-testid="said" data-said="true">
      <p className={NOTE}>Said by <Say value={one.name} absent="somebody whose name was not served" />, <Moment iso={text(one.at)} />{whole(one.version) !== null && whole(one.version)! > 1 && `, version ${whole(one.version)} of it`}</p>
      {obj(held?.in_charge) !== null && <p className="text-[12px] text-foreground">In charge: <Say value={obj(held?.in_charge)?.name} /></p>}
      <Lines label="May be done" value={held?.may} /><Lines label="May not be done" value={held?.may_not} /><Lines label="The work stops when" value={held?.stops_when} />
      <Lines label="Kept" value={held?.kept} /><Lines label="Not kept" value={held?.not_kept} /><Lines label="Facts" value={held?.facts} /><Lines label="Guesses" value={held?.guesses} />
      <RestsOn value={one.rests_on} />
    </div>
  );
}

/** Null where nothing is written. */
interface Doing { deployment: string; forms: Forms }
type Form = (key: string, label: string, body: (write: ReturnType<Forms["form"]>) => ReactNode, acts?: boolean) => ReactNode;

function Gate({ gate, finding, form }: { gate: Doc; finding: string; form: Form }) {
  const name = text(gate.name) ?? "", accepted = obj(gate.accepted), word = obj(gate.word);
  return (
    <li className={CARD} data-testid="gate" data-gate={name} data-reads={text(gate.reads) ?? ""} data-accepted={String(accepted !== null)}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="min-w-0 text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{whole(gate.gate) ?? ""}. {sentence(text(gate.condition) ?? "a gate that was not named").replace(/\.$/, "")}</h4>
        <Reads value={gate.reads} testId="gate-reads" />
        {accepted !== null && <Chip tone="info" testId="gate-accepted">accepted, not open</Chip>}
      </div>
      <p className={TEXT}>{sentence(text(gate.because) ?? "why was not said")}</p>
      {accepted !== null && (
        <p className={TEXT} data-testid="accepted-by">
          Accepted by <Say value={accepted.name} absent="somebody whose name was not served" /> until <Moment iso={text(accepted.until)} absent="an end that was not said" />: “<Say value={accepted.why} absent="no reason was served" />”
        </p>
      )}
      <Said word={gate.word} />
      {name !== "" && form(`word ${name}`, "the form to say something of this gate", (write) => <WordForm write={write} finding={finding} part={name} word={word} owned />)}
      {name !== "" && gate.reads !== OPEN && accepted === null && form(`accept ${name}`, "the form to accept it as it is", (write) => <AcceptForm write={write} gate={gate} />, true)}
    </li>
  );
}

/** One of the two questions, with its owner. */
function Question({ title, note, part, read, finding, form }: { title: string; note: string; part: "service" | "remote_control"; read: Doc | null; finding: string; form: Form }) {
  const owner = obj(read?.owner), word = obj(read?.word);
  return (
    <div className={CARD} data-testid={`question-${part}`} data-reads={text(read?.reads) ?? ""}>
      <h4 className="text-[12px] font-medium text-muted-foreground">{title}</h4>
      <Reads value={read?.reads} />
      <p className={TEXT}>{sentence(text(read?.because) ?? "why was not said")}</p>
      <p className="text-[12px] text-foreground">Who answers for it: {owner === null ? <span className="text-amber-400">nobody is named</span> : <Say value={owner.name} />}</p>
      <p className={NOTE}>{note}</p>
      {form(`word ${part}`, "the form to say something of it", (write) => <WordForm write={write} finding={finding} part={part} word={word} owned={owner !== null} />)}
    </div>
  );
}

function Steps({ runbook, finding, form }: { runbook: unknown; finding: string; form: Form }) {
  const read = obj(runbook), steps = list(read?.steps).map(obj), gone = list(read?.done_and_no_longer_named).map(obj);
  const done = (one: Doc | null) => {
    const act = obj(one?.done) ?? (one?.done === undefined ? one : null), before = list(act?.before_it).map((each) => text(each) ?? "a step that could not be read");
    return act === null ? <p className="text-[12px] text-amber-400">{one?.done === null ? "Not done." : "Whether it was done could not be read."}</p> : (
      <>
        <p className={NOTE}>Done, says <Say value={act.name} />, <Moment iso={text(act.at)} />{text(act.said) !== null && <>: “<Say value={act.said} />”</>}</p>
        {act.out_of_turn === true && <p className="text-[12px] font-medium text-amber-400" data-testid="out-of-turn">Out of turn: before it, {before.length === 0 ? "a step that was not named" : before.join("; ")} {before.length > 1 ? "were" : "was"} not done yet.</p>}
      </>
    );
  };
  return (
    <section className="space-y-2 border-t border-border/50 pt-3" data-testid="steps">
      <h3 className={HEAD}>The order of the work</h3>
      {read === null ? <p className={runbook === null ? NOTE : WARN}>{runbook === null ? "Nobody has recorded in which order the work is done." : "The order of the work could not be read."}</p>
        : !Array.isArray(read.steps) ? <p className={WARN}>The order on record cannot be read: it is not as it was recorded.</p> : (
          <>
            <p className={TEXT}>{whole(read.done_count) ?? "A number not said"} of {counted(steps.length, "step")} done, {whole(read.out_of_turn_count) ?? "a number not said"} out of turn.</p>
            <ol className="space-y-2">
              {steps.map((one, i) => (
                <li key={i} className="space-y-1 border-t border-border/40 pt-2 first:border-t-0" data-testid="step">
                  <p className={TEXT}>{i + 1}. {text(one?.what) ?? "a step that could not be read"} {text(one?.gate) !== null && <span className="text-muted-foreground">(gate: {text(one?.gate)!.replace(/_/g, " ")})</span>}</p>
                  {done(one)}
                  {one?.done === null && text(one.what) !== null && form(`step ${i}`, `the form to record that step ${i + 1} was done`, (write) => (
                    <StepForm write={write} step={text(one.what)!} waiting={steps.slice(0, i).filter((each) => each?.done === null).map((each) => text(each?.what) ?? "a step that could not be read")} />
                  ), true)}
                </li>
              ))}
            </ol>
            {gone.length > 0 && <div data-testid="steps-gone"><p className="text-[12px] font-medium text-foreground">Done, and no longer in the order</p>{gone.map((one, i) => <div key={i}><p className={TEXT}><Say value={one?.what} /></p>{done(one)}</div>)}</div>}
          </>
        )}
      {form("word runbook", read === null ? "the form for the order of the work" : "the form for a new order", (write) => <WordForm write={write} finding={finding} part="runbook" word={obj(read?.word)} owned />)}
    </section>
  );
}

const PARTS: Record<string, string> = { service: "service", remote_control: "remote control", runbook: "the order of the work", closure: "the closure", repair_plan: "the repair plan" };

/** One incident, whole. */
export function IncidentBack({ incident, doing }: { incident: Doc; doing: Doing | null }) {
  const finding = text(incident.finding) ?? "", closure = obj(incident.closure), history = list(incident.history).map(obj), access = list(incident.access_not_taken_back);
  const form: Form = (key, label, body, acts = false) => {
    if (doing === null || finding === "") return null;
    const { forms, deployment } = doing, url = recordsAt(deployment, acts ? `${LIST}/${encodeURIComponent(finding)}/acts` : LIST);
    return <OnDemand label={label} testId={`form-${key.replace(/ /g, "-")}`} open={forms.open === key} onToggle={forms.toggle(key)}>{() => body(forms.form(key, url))}</OnDemand>;
  };
  return (
    <div className="space-y-4" data-testid="incident-back">
      <WayBlock incident={incident} />
      <h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={incident.finding_title} absent="An incident whose title was not served" /></h3>
      <section className="space-y-2">
        <h3 className={HEAD}>Two questions, two owners</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <Question title="Is service back?" note="It is called back only while each of the eight gates is open or accepted." part="service" read={obj(incident.service)} finding={finding} form={form} />
          <Question title="Can remote control be trusted?" note="Service can be back while this is not so." part="remote_control" read={obj(incident.remote_control)} finding={finding} form={form} />
        </div>
      </section>
      <section className="space-y-2">
        <h3 className={HEAD}>The eight gates</h3>
        {!Array.isArray(incident.gates) ? <p className={WARN}>The gates could not be read, so none of them is known here.</p>
          : <ol className="space-y-3">{list(incident.gates).map((one, i) => (obj(one) === null ? <li key={i} className={WARN}>A gate that could not be read.</li> : <Gate key={i} gate={obj(one)!} finding={finding} form={form} />))}</ol>}
      </section>
      <Steps runbook={incident.runbook} finding={finding} form={form} />
      {access.length > 0 && <section className="space-y-1 border-t border-border/50 pt-3"><Lines label="Access given for the repair, and not recorded as taken back" value={access} /></section>}
      <section className="space-y-1 border-t border-border/50 pt-3" data-testid="closure">
        <h3 className={HEAD}>Closed?</h3>
        <Reads value={closure?.reads} />
        <p className={TEXT}>{sentence(text(closure?.because) ?? "why was not said")}</p>
        {list(closure?.missing).length > 0 && <ul className="list-disc pl-5">{list(closure?.missing).map((one, i) => <li key={i} className={TEXT}>{sentence(text(one) ?? "something that could not be read")}</li>)}</ul>}
      </section>
      <OnDemand label={`every word said of this incident${whole(incident.history_count) === null ? "" : ` (${whole(incident.history_count)})`}`} testId="history">
        {() => (
          <ul className="space-y-1">
            {history.map((one, i) => <li key={i} className={NOTE}><Moment iso={text(one?.at)} />: <span className="text-foreground">{known(PARTS, text(one?.part)) ?? text(one?.part) ?? "a part not named"}, {text(one?.says)?.replace(/_/g, " ") ?? "a word that could not be read"}</span>, says <Say value={one?.name} />{text(one?.why) !== null && <>: “<Say value={one?.why} />”</>}</li>)}
            {whole(incident.history_count) !== null && whole(incident.history_count)! > history.length && <li className={WARN}>The newest {history.length} of {whole(incident.history_count)} are shown.</li>}
          </ul>
        )}
      </OnDemand>
      <p className={NOTE}>As of <Moment iso={text(incident.as_of)} absent="a moment that was not said" />.</p>
      {doing !== null && finding !== "" && (
        <a href={recordsAt(doing.deployment, `${LIST}/${encodeURIComponent(finding)}/text`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline" data-testid="back-print">
          <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Open this as a page to print (a new tab)
        </a>
      )}
    </div>
  );
}

function BackPage({ deployment, finding, slot, doing }: { deployment: string; finding: string; slot: PageSlot; doing: Doing }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/recoveries`, { finding, offset: slot.offset === 0 ? "" : slot.offset }],
  });
  const source = served(query), page = source.state === "ready" ? recordPage(source.data, LIST, "recovery_count") : null;
  if (notKeptYet(query.error)) return <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep the way back to service yet. A newer version does.</p>;
  if (source.state === "ready" && page === null) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so what is recorded of the way back is not known here.</p>;
  return (
    <HistoryPageFrame<RecordPage> source={source.state === "ready" ? { state: "ready", data: page! } : source} deployment={deployment} slot={slot} what="the way back to service" list={LIST} count={(one) => one.count} rows={(one) => one.rows.length}>
      {(one) => {
        if (one.rows.length === 0) {
          if (unreadableIn(one, LIST) > 0) return null;
          return one.count !== 0 ? <p className={WARN}>Athena-Backend listed no incident here and did not say that there is none.</p>
            : <p className={TEXT} data-testid="back-none">{finding === "" ? "Nobody has recorded a word on any incident's way back to service. Open an incident under Recovery records to begin one." : "This deployment has no such incident."}</p>;
        }
        if (finding !== "") return <IncidentBack incident={one.rows[0]} doing={doing} />;
        return (
          <ul className="space-y-3">
            {one.rows.map((incident, i) => (
              <li key={text(incident.finding) ?? i} className={CARD} data-testid="back-row">
                <h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={incident.finding_title} absent="An incident whose title was not served" /></h3>
                <WayBlock incident={incident} small />
                {text(incident.finding) !== null && <Link href={backHref(deployment, text(incident.finding)!)} className="text-[12px] font-medium text-primary hover:underline" data-testid="open-back">Open its eight gates</Link>}
              </li>
            ))}
          </ul>
        );
      }}
    </HistoryPageFrame>
  );
}

export default function BackToServiceScreen({ deployment, finding = "" }: { deployment: string; finding?: string }) {
  const forms = useForms({ what: "this", recorded: "Athena-Backend recorded it. The page is read again from it.", feeds: recordsAt(deployment, LIST), refused: REFUSED, changed: CHANGED });
  return (
    <>
      <Section title={finding === "" ? "Back to service" : "The way back to service"} icon={<DoorOpen className="h-4 w-4 text-primary" />} testId="back-section">
        {forms.became}
        <HistoryPages key={`${deployment} ${finding}`} page={(slot) => <BackPage deployment={deployment} finding={finding} slot={slot} doing={{ deployment, forms }} />} />
        {finding !== "" && <p><Link href={backHref(deployment)} className="text-[12px] font-medium text-primary hover:underline">Every incident of this deployment on its way back</Link></p>}
        <p className={NOTE} data-testid="back-what-it-is">
          Three of the gates, who is in charge, what was kept, and facts apart from guesses, are the word of a named person. The other five are read from the record. This page brings no
          service back, gives and takes no access, and no Stop waits for it. Athena-Backend decides who may record a word: an administrator there.
        </p>
      </Section>
      <RetestsOwed deployment={deployment} />
    </>
  );
}
