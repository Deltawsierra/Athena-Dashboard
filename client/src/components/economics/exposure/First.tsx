/**
 * A first answer without an expert (athena-backend assurance/economics/first_answer_api.py): a ready
 * scenario is chosen, a few short questions are asked one at a time, the draft is read with the
 * source of every answer and confirmed, one run is made, and the first range is shown with its grade.
 *
 * NO FIGURE BEFORE ENOUGH WAS ANSWERED: until the service gives a draft, the page shows what is
 * still missing and no amount. An open answer is never a nought: the cost it leaves out is named,
 * and the range reads "at least". The address names the round, so a round that was left goes on.
 */
import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import type { PublicUser } from "@shared/schema";
import { list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, viewHref, type At } from "@/lib/exposure";
import { COUNTS_AS, byField, firstHref, keepTyped, rangeWords } from "@/lib/firstAnswer";
import { useRecordWrite, WhatBecame } from "@/components/authority/recordWrite";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, FIELD, Labelled, NOTE, WARN, counted } from "@/components/records/parts";
import { cn } from "@/lib/utils";
import FirstRange from "./FirstRange";
import Question from "./Question";
import { Form, UUID, useFields } from "./forms";
import { Known, Notes, PageLink, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const LINK = "font-medium text-foreground underline decoration-primary underline-offset-4";
const SOMETHING_ELSE = "Nothing was recorded: the draft is another by now. It is being read again: read it, then confirm it.";
const REFUSED: Record<string, string> = {
  guided_confirmed_already: "Nothing was recorded: this round is confirmed already. A change is a new round.",
  guided_range_too_narrow: "Nothing was recorded: the range is too narrow by your own word. Make the low end lower or the high end higher.",
  guided_never_happens: "Nothing was recorded: how often is above nought. Once in twenty years is 0.05.",
  guided_share_above_hundred: "Nothing was recorded: a share is so many of a hundred, from 0 to 100.",
  guided_read_differs: SOMETHING_ELSE, guided_not_enough: "Nothing was recorded: answers are still missing. The questions are being read again.",
  place_not_taken: "Nothing was recorded: a round begins from a place that somebody took. Take the place first.",
};

/** The signed-in person's own id, for what they typed and did not send; `over`: it is known whether there is one. */
function usePerson(): { id: string | null; over: boolean } {
  const { data, isSuccess, isError } = useQuery<{ user: PublicUser | null }>({ queryKey: ["/api/auth/check"] });
  return { id: data?.user?.id ?? null, over: isSuccess || isError };
}

function Begin({ at, url, scenarios, asked }: { at: At; url: string; scenarios: Doc[]; asked: URLSearchParams }) {
  const [, setLocation] = useLocation(), place = asked.get("place"), named = `${asked.get("pack") ?? ""} ${asked.get("template") ?? ""}`;
  const keyOf = (one: Doc) => `${text(one.pack)} ${text(one.template)}`;
  const [key, choose] = useState(scenarios.some((one) => keyOf(one) === named) ? named : ""), { form, problem, setProblem, input } = useFields({ title: "", currency: "" }, false);
  const write = useRecordWrite<Record<string, unknown>>({
    what: "these questions", recorded: "The questions are ready. They stand in the list below.", feeds: url, refused: REFUSED, send: (body) => [url, body],
    onRecorded: (number) => { if (number !== null) setLocation(firstHref(at, { round: number })); },
  });
  const chosen = scenarios.find((one) => keyOf(one) === key), currency = form.currency.trim().toUpperCase();
  const send = () => {
    if (chosen === undefined) return setProblem("Choose what could go wrong.");
    if (form.title.trim() === "") return setProblem("Give it a name that you will know again.");
    if (!/^[A-Z]{3}$/.test(currency)) return setProblem("Say the currency by its three letters, as USD.");
    write.send({ pack: text(chosen.pack), template: text(chosen.template), currency, title: form.title.trim(), ...(place !== null && keyOf(chosen) === named ? { place } : {}) });
  };
  return (
    <Form write={write} problem={problem} onSend={send} button="Begin the questions" testId="begin-form">
      <Labelled label="What could go wrong">
        <select className={cn(FIELD, "py-2 text-[13px]")} value={key} disabled={write.pending} onChange={(event) => { choose(event.target.value); setProblem(null); }} data-testid="field-scenario">
          <option value="">Choose one</option>
          {byField(scenarios).map(([field, ones]) => <optgroup key={field} label={field}>{ones.map((one) => <option key={keyOf(one)} value={keyOf(one)}>{text(one.name) ?? "a scenario without a name"} ({typeof one.questions === "number" ? counted(one.questions, "question") : "how many questions is not known"})</option>)}</optgroup>)}
        </select>
      </Labelled>
      {place !== null && chosen !== undefined && <p className={NOTE}>{keyOf(chosen) === named ? "It begins from the place you took, and keeps the way back to it." : "You chose another one than the place asked for, so the round is not tied to that place."}</p>}
      <div className="grid gap-2 md:grid-cols-2">{input("title", "A name for it, such as: The writer's bill runs away", { most: 200 })}{input("currency", "Currency, by its three letters", { most: 3 })}</div>
    </Form>
  );
}

function Start({ at, asked }: { at: At; asked: URLSearchParams }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/guided`;
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/guided`], "the questions of a first answer"), rounds = rowsOf(read.doc?.rounds), all = read.doc?.rounds_in_all;
  return (
    <>
      <Panel title="A few short questions" id="first" says="They lead to a first range of what a loss could cost. You need no expert. “I do not know” is a good answer, and it is never counted as nought.">
        {read.doc === null ? read.instead : <Begin at={at} url={url} scenarios={rowsOf(read.doc.scenarios)} asked={asked} />}
        <p className="flex flex-wrap gap-4"><PageLink view="places" at={at}>First see where money moves</PageLink><PageLink view="practice" at={at}>Practise ranges first, with ten questions</PageLink></p>
      </Panel>
      {read.doc !== null && (
        <Panel title="Rounds that were begun" id="rounds">
          {rounds.length === 0 ? <p className={TEXT}>{all === 0 ? "None yet." : "None of them could be read."}</p> : (
            <ul className="space-y-2">{rounds.map((one) => (
              <li key={text(one.round) ?? ""} className={TEXT} data-testid="round">
                <Link href={firstHref(at, { round: text(one.round) ?? "" })} className={LINK}><Known value={text(one.title)} absent="a round without a name" /></Link>
                <span className="text-muted-foreground">, begun by {text(one.by) ?? "somebody not named"} on {dayInWords(one.recorded_at) ?? "a day not known"}</span>
              </li>
            ))}</ul>
          )}
          {typeof all === "number" && all > rounds.length && rounds.length > 0 && <p className={NOTE}>These are {rounds.length} of {all}.</p>}
        </Panel>
      )}
    </>
  );
}

/** What each question was answered with, what it counts as, and where that comes from. */
function Answers({ questions, answers, change, caption }: { questions: Doc[]; answers: Doc[]; change: ((question: string) => void) | null; caption: string }) {
  return (
    <Table testId="answers" caption={caption} columns={["Question", "Answer", "Counts as", "Where it comes from"]}
      rows={questions.flatMap((one) => {
        const answer = answers.find((held) => held.question === one.question), name = text(one.question);
        if (answer === undefined || name === null) return [];
        const how = text(answer.how) ?? "", rests = text(answer.stands_in) ?? text(answer.rests_on);
        return [{ key: name, cells: [
          <span key="q"><Known value={text(one.asks)} />{change !== null && <button type="button" className={cn(BUTTON, "mt-1 block")} onClick={() => change(name)} aria-label={`Change the answer to: ${text(one.asks) ?? name}`} data-testid="button-change">Change</button>}</span>, how === "open" ? "not known" : <span key="a" className="tabular-nums">{rangeWords(answer) ?? "not known"} <span className="text-muted-foreground">{text(one.unit)}</span></span>,
          <span key="c" data-counts-as={how}>{Object.hasOwn(COUNTS_AS, how) ? COUNTS_AS[how] : "not known"}</span>,
          <span key="s">{rests !== null ? <Known value={rests} /> : how === "open" ? "nobody knows it yet" : "what this person knows"}<span className="block text-[12px] text-muted-foreground">{text(answer.by) ?? "somebody not named"}, {dayInWords(answer.recorded_at) ?? "day not known"}</span></span>,
        ] }];
      })} />
  );
}

/** What there is no figure for yet, and who could help. Questions nobody answered yet are counted; any other gap is said in full. */
function Missing({ missing, questions }: { missing: Doc[]; questions: Doc[] }) {
  const waits = missing.filter((one) => one.why === "not answered yet").length, others = missing.filter((one) => one.why !== "not answered yet");
  return (
    <div className="space-y-2" data-testid="missing">
      <p className={TEXT}><strong>There is no figure yet.</strong> {waits > 0 ? `${counted(waits, "question has", "questions have")} no answer yet. “I do not know” is an answer too.` : "This is still missing:"}</p>
      <Notes of={others.map((one) => { const asks = text(questions.find((held) => held.question === one.question)?.asks), why = text(one.why) ?? "why was not said"; return asks === null ? why : `${asks} ${why}`; })} testId="missing-why" />
    </div>
  );
}

function Confirm({ doc, url }: { doc: Doc; url: string }) {
  const choose = obj(doc.choose), draft = obj(doc.draft), parts = rowsOf(choose?.parts), findings = rowsOf(choose?.findings), { form, problem, setProblem, select } = useFields({ part: "", finding: "" }, false);
  const write = useRecordWrite<Record<string, unknown>>({ what: "this confirmation", recorded: "Confirmed. The scenario is built, and nothing was run yet.", feeds: [url, "/api/economics/scenarios"], refused: REFUSED, changed: ["guided_read_differs", "guided_not_enough", "guided_confirmed_already"], onRecorded: () => undefined, send: (body) => [`${url}/confirm`, body] });
  const names = (of: Doc[], name: string) => ({ "": "Choose one", ...Object.fromEntries(of.flatMap((one) => (text(one.uuid) === null ? [] : [[text(one.uuid)!, text(one[name]) ?? "one without a name"]]))) });
  const more = [[choose?.more_parts, "part"], [choose?.more_findings, "finding"]].flatMap(([left, what]) => (typeof left === "number" && left > 0 ? [`${counted(left, `more ${what} is`, `more ${what}s are`)} recorded and not listed here.`] : []));
  const send = () => (form.part === "" || form.finding === "" ? setProblem("Name the part of the system, and the finding that makes it possible.") : write.send({ digest: text(draft?.digest), part: form.part, finding: form.finding }));
  if (parts.length === 0 || findings.length === 0) return <p className={WARN} data-testid="nothing-to-name">It cannot be confirmed yet: a scenario names a part of the system and a finding that makes the loss possible, and {parts.length === 0 ? "no part" : "no finding"} is recorded for this system.</p>;
  return (
    <Form write={write} problem={problem} onSend={send} button="I have read it: confirm this draft" testId="confirm-draft">
      <p className={NOTE}>Confirming builds a scenario from exactly this draft. It runs nothing, and the answers cannot be changed after it: a change is a new round.</p>
      <div className="grid gap-2 md:grid-cols-2">{select("part", "The part of the system where it happens", names(parts, "name"))}{select("finding", "The finding that makes it possible", names(findings, "title"))}</div>
      <Notes of={more} />
    </Form>
  );
}

function Round({ at, id }: { at: At; id: string }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/guided/${encodeURIComponent(id)}`, person = usePerson();
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/guided/${encodeURIComponent(id)}`], "this round of questions"), doc = read.doc;
  const [changing, change] = useState<string | null>(null), [kept, keep] = useState<string | null>(null);
  const questions = rowsOf(doc?.questions), answers = rowsOf(doc?.answers), waiting = text(obj(doc?.next)?.question), now = changing ?? waiting, question = questions.find((one) => one.question === now), confirmed = obj(doc?.confirmed);
  const write = useRecordWrite<Record<string, unknown>>({
    what: "this answer", recorded: "Your answer is kept.", feeds: url, refused: REFUSED, changed: ["guided_confirmed_already"], send: (body) => [`${url}/answers`, body],
    onRecorded: () => { keepTyped(person.id, null); keep(now); change(null); },
  });
  if (doc === null || !person.over) return <Panel title="A few short questions" id="first">{read.instead ?? <p className={NOTE}>Reading who you are…</p>}</Panel>;
  const of = questions.length, done = answers.length, draft = obj(doc.draft), missing = rowsOf(doc.missing), left = list(obj(doc.left_out)?.costs).map(text).filter((one): one is string => one !== null);
  const steps = Object.fromEntries(rowsOf(doc.range_steps).flatMap((one) => (text(one.step) === null || text(one.says) === null ? [] : [[text(one.step)!, text(one.says)!]])));
  const turning = changing === null && kept !== null && kept === waiting, open = [left.length > 0 ? `Left out, for a figure in it is open: ${left.join(", ")}.` : null, text(obj(doc.left_out)?.says), text(doc.without_frequency)];
  return (
    <>
      <Panel title={confirmed !== null ? "Confirmed" : question === undefined && !turning ? "Every question has an answer" : "A few short questions"} id="first" says={<>“<Known value={text(doc.title)} absent="a round without a name" />”: <Known value={text(doc.name)} />.</>}>
        <div className="space-y-1">
          <p className="text-[12px] text-muted-foreground" data-testid="how-far">{done} of {of} questions answered</p>
          <span className="flex max-w-md gap-1" aria-hidden="true">{questions.map((one, index) => <span key={index} className={cn("h-1.5 flex-1 rounded-full", answers.some((held) => held.question === one.question) ? "bg-primary" : "bg-muted-foreground/25")} />)}</span>
        </div>
        <WhatBecame said={write.said?.tone === "recorded" || changing !== null || question === undefined ? write.said : null} testId="answer-said" />
        {turning ? <p role="status" className={TEXT} data-testid="turning">Reading the next question…</p>
          : confirmed === null && question !== undefined && (
            <Question key={now} question={question} steps={steps} earlier={answers.find((one) => one.question === now) ?? null} round={id} person={person.id} number={questions.indexOf(question) + 1} of={of} moved={kept !== null || changing !== null} write={write} />
          )}
        {changing !== null && <button type="button" className={BUTTON} onClick={() => change(null)} data-testid="button-leave">Leave this answer as it was</button>}
        {confirmed !== null && <p className={TEXT} data-testid="confirmed">{text(confirmed.by) ?? "Somebody not named"} read the draft and confirmed it on {dayInWords(confirmed.recorded_at) ?? "a day not known"}. A change is a new round.</p>}
        {draft === null && <Missing missing={missing} questions={questions} />}
      </Panel>
      {draft === null ? done > 0 && (
        <Panel title="Your answers so far" id="so-far"><Answers questions={questions} answers={answers} change={change} caption="What was answered, and what each answer counts as." /></Panel>
      ) : (
        <Panel title={confirmed === null ? "Read the draft" : "What was confirmed"} id="draft" says="Every figure with where it comes from. A person's estimate and an assumption are never shown as a record.">
          <Answers questions={questions} answers={answers} change={confirmed === null ? change : null} caption={confirmed === null ? "The draft: what a run would draw from." : "What the run draws from."} />
          <Notes of={open} testId="left-open" />
          <OnDemand label="what this cannot say" testId="limits">{() => <Notes of={list(doc.limits).map(text)} />}</OnDemand>
          {confirmed === null && <Confirm doc={doc} url={url} />}
        </Panel>
      )}
      {confirmed !== null && <FirstRange at={at} url={url} confirmed={confirmed} questions={questions} left={left} />}
      <p className="flex flex-wrap gap-4 text-[13px]"><Link href={viewHref("first", { ...at, scenario: null, simulation: null })} className={LINK}>All rounds, and a new one</Link>{text(doc.place) !== null && <PageLink view="places" at={at}>The place it began from</PageLink>}</p>
    </>
  );
}

export default function First({ at }: { at: At }) {
  const asked = new URLSearchParams(useSearch()), round = asked.get("round");
  if (round !== null && !UUID.test(round)) return <Panel title="A few short questions" id="first"><p className={WARN}>The address names no round of questions.</p><PageLink view="first" at={at}>All rounds</PageLink></Panel>;
  return round === null ? <Start key={asked.get("template") ?? ""} at={at} asked={asked} /> : <Round key={round} at={at} id={round} />;
}
