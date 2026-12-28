/**
 * What to measure next: for each decision that is on record, which unknown would change it, how
 * often, what knowing it is worth, and how to measure it, with the page that does. Athena-Backend
 * works it out when somebody asks; nothing is recorded. What makes no difference that can be told is
 * said as that, without its numbers, and what was stated as one number is listed as not asked.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, figureWords, grouped, joined, pageFor, percent, points, type At } from "@/lib/exposure";
import { OnDemand } from "@/components/authority/history";
import { FIELD, Labelled, NOTE, WARN, counted } from "@/components/records/parts";
import { AMOUNT, Form } from "./forms";
import { Amount, Known, Modelled, Notes, PageLink, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const SMALL = "block text-[12px] font-normal text-muted-foreground";
const RESTS = { "on record": "a range on record", assumed: "assumed" } as Record<string, string>;
const GOES = { repairs: "Go to the best repairs", checks: "Go to the ledger of real losses", lines: "Go to the lines we accept", outside: "Go to the news from outside" } as Record<string, string>;

/** What a figure of worth is: a distance in chance, or money. */
const Worth = ({ value, unit }: { value: unknown; unit: string | null }) => (unit === "chance" ? <Known value={points(value)} /> : <Amount value={value} currency={unit} />);

/** How to measure one input, each way with the page of this console that does it, where there is one. */
function How({ of, at }: { of: unknown; at: At }) {
  const ways = rowsOf(of);
  if (ways.length === 0) return <>not known</>;
  return <>{ways.map((one, index) => { const page = pageFor(inside(one, "door", "address")); return <span key={index} className="block"><Known value={text(one.by)} />{page !== null && <span className="block"><PageLink view={page} at={at}>{GOES[page]}</PageLink></span>}</span>; })}</>;
}

interface Names { option: (key: unknown) => string; scenario: (uuid: unknown) => string | null; years: number | null }
function Decision({ decision, at, index, names }: { decision: Doc; at: At; index: number; names: Names }) {
  const unit = text(decision.unit_of_worth), line = unit === "chance", code = text(decision.currency), first = obj(decision.measure_first), inputs = rowsOf(decision.inputs);
  const tells = inputs.filter((one) => one.makes_a_difference === true), silent = inputs.filter((one) => one.makes_a_difference !== true), most = tells.find((one) => one.name === first?.name && one.option === first?.option && one.scenario === first?.scenario);
  const several = new Set(inputs.map((one) => one.scenario)).size > 1, nameOf = names.option;
  const named = (one: Doc | null) => { const scenario = several ? names.scenario(one?.scenario) : null; return <>{figureWords(one?.name)}{text(one?.option) !== null && <>, for “{nameOf(one?.option)}”</>}{scenario !== null && <>, in “{scenario}”</>}</>; };
  const today = Array.isArray(decision.today) ? joined(list(decision.today).map(nameOf)) || "none of them" : text(decision.today);
  return (
    <Panel title={line ? "Are we over the line we accepted?" : "Which repairs should we buy?"} id={`decision-${index}`}
      says={line ? <>Accepted: a chance of {percent(decision.accepted_chance) ?? "not known"} that a year costs more than <Amount value={decision.amount} currency={code} />, {text(decision.measure) ?? "not said before or after insurance"}.</>
        : <>For <Amount value={decision.budget} currency={code} /> over {typeof decision.for_years === "number" ? counted(decision.for_years, "year") : "an unknown number of years"}, {text(decision.measure) ?? "not said before or after insurance"}.</>}>
      <p className="max-w-3xl text-lg font-semibold leading-relaxed text-foreground" data-testid="measure-first">{first === null ? <Known value={text(decision.says)} absent="Which to measure first is not known." /> : <>Measure this first: {named(first)}.</>}</p>
      {most !== undefined && <div className="space-y-1"><p className={TEXT} data-testid="why-first">In {percent(most.chance_it_changes_the_decision) ?? "an unknown share"} of {names.years === null ? "the" : grouped(String(names.years))} simulated years its value would change the answer{text(most.turns_to) !== null && <>, mostly to: {line ? text(most.turns_to) : nameOf(most.turns_to)}</>}. {line ? <>The chance then lies <Worth value={most.when_it_does_today_costs} unit={unit} /> on the other side of the line, on average.</> : <>Today&apos;s choice then costs <Worth value={most.when_it_does_today_costs} unit={unit} /> more than the better one, on average.</>}</p><p className={TEXT}>Knowing it exactly is worth <strong><Worth value={most.worth_on_average} unit={unit} /></strong> on average{line ? "" : " for this decision. A measurement that costs more than that does not pay for this decision alone"}.</p></div>}
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground" data-testid="today"><span>Today&apos;s answer: <strong>{today ?? "there is none"}</strong>.{line && <> Found: {percent(decision.chance_found) ?? "not known"}{typeof decision.years_above === "number" && typeof decision.years === "number" && <>, {grouped(String(decision.years_above))} of {grouped(String(decision.years))} simulated years</>}.</>}</span><Modelled /></p>
      {text(decision.careful) !== null && <p className={WARN}>Read it with care: {text(decision.careful)}</p>}
      {tells.length > 0 && (
        <Table testId="inputs-table" caption={`What would change this answer, the first of them first. Each is asked by itself.`} columns={["If we knew this", "It would change the answer in", "Today's answer is then off by, on average", "Knowing it is worth", "How to measure it"]}
          rows={tells.map((one, turn) => ({ key: String(turn), mark: one === most, cells: [
            <>{named(one)}<span className={SMALL}>today: {RESTS[text(one.standing) ?? ""] ?? "not known on what it rests"}</span></>,
            <>{percent(one.chance_it_changes_the_decision) ?? "not known"} of the years{text(one.turns_to) !== null && <span className={SMALL}>mostly to: {line ? text(one.turns_to) : nameOf(one.turns_to)}</span>}</>,
            <Worth key="t" value={one.when_it_does_today_costs} unit={unit} />, <><Worth value={one.worth_on_average} unit={unit} /><span className={SMALL}>give or take <Worth value={one.error} unit={unit} /></span></>, <How key="h" of={one.how_to_measure} at={at} />,
          ] }))} />
      )}
      {silent.length > 0 && <div className="space-y-1" data-testid="silent"><h3 className="text-[13px] font-semibold text-foreground">Makes no difference that can be told</h3><ul className="list-disc pl-5 text-[13px] text-foreground">{silent.map((one, turn) => <li key={turn}>{named(one)}</li>)}</ul></div>}
      {typeof decision.inputs_not_worked_out === "number" && decision.inputs_not_worked_out > 0 && <p className={NOTE}>{counted(decision.inputs_not_worked_out, "input was", "inputs were")} not worked out.</p>}
    </Panel>
  );
}

function Answer({ doc, at, names: known }: { doc: Doc; at: At; names: Names }) {
  const decisions = rowsOf(doc.decisions), moves = rowsOf(doc.moves_the_figure_most), unread = [...rowsOf(doc.lines_not_read), ...rowsOf(doc.scenarios_not_read)];
  const single = [...rowsOf(inside(doc, "cannot_be_asked", "stated_as_one_number")), ...decisions.flatMap((one) => rowsOf(one.stated_as_one_number))], each = rowsOf(inside(doc, "cannot_be_asked", "another_value_each_time"));
  const names = (of: Doc[]) => Array.from(new Set(of.map((one) => `${figureWords(one.name)}${text(one.option) === null ? "" : `, for “${known.option(one.option)}”`}`)));
  return (
    <>
      {decisions.map((one, index) => <Decision key={index} decision={one} index={index} at={at} names={known} />)}
      {decisions.length === 0 && (
        <Panel title="There is no decision to inform yet" id="no-decision">
          <p className={TEXT}><Known value={text(doc.says)} /></p>
          {moves.map((one, index) => <Table key={index} caption={`What moves the figure of “${text(one.title) ?? "a scenario without a title"}” most, ${text(one.says) ?? ""}`} columns={["Input", "Share", "As it rises, the loss"]} rows={rowsOf(one.inputs).map((held, turn) => ({ key: String(turn), cells: [figureWords(held.name), percent(held.importance) ?? "not known", text(held.direction) ?? "not known"] }))} />)}
          <p className="flex flex-wrap gap-4"><PageLink view="lines" at={at}>Set a line we accept</PageLink><PageLink view="repairs" at={at}>Enter the repairs you could buy</PageLink></p>
        </Panel>
      )}
      <Panel title="What could not be asked" id="not-asked">
        {unread.map((one, index) => <p key={index} className={WARN}>Not read: {text(one.title) ?? text(one.line) ?? "one without a name"}, {text(one.why) ?? "why is not known"}</p>)}
        {single.length + each.length === 0 ? <p className={TEXT}>Every uncertain figure was asked.</p> : <><p className={TEXT}><Known value={text(inside(doc, "cannot_be_asked", "says"))} /></p><OnDemand label={`the ${counted(names(single).length + names(each).length, "figure")} that could not be asked`} testId="one-number">{() => <Notes of={[...names(single).map((one) => `${one}: stated as one number`), ...names(each).map((one) => `${one}: another value each time`)]} />}</OnDemand></>}
        <OnDemand label="how it was worked out" testId="how">{() => <Notes of={[...list(doc.limitations), inside(doc, "method", "name"), inside(doc, "method", "noise"), inside(doc, "method", "reference")].map(text)} />}</OnDemand>
      </Panel>
    </>
  );
}

export default function Measure({ at }: { at: At }) {
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/repairs`], "the lists of repairs");
  const titles = useRead(["/api/economics/scenarios", { deployment: at.deployment }], "the scenarios of this deployment", { enabled: read.over });
  const [picked, pick] = useState<string | null>(null), [amount, setAmount] = useState(""), [years, setYears] = useState("1"), [problem, setProblem] = useState<string | null>(null);
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/measure-next`;
  const ask = useMutation({ mutationFn: async (body: object) => obj(await (await apiRequest("POST", url, body)).json()) });
  const lists = rowsOf(read.doc?.lists).filter((one) => text(one.list) !== null && one.verified === true), now = picked === "none" ? undefined : lists.find((one) => one.list === picked) ?? lists[0], options = rowsOf(obj(now?.said)?.options), code = text(obj(now?.said)?.currency);
  const changed = () => { ask.reset(); setProblem(null); };
  const send = () => {
    const sum = amount.trim();
    if (now !== undefined && sum !== "" && (!AMOUNT.test(sum) || /^[0.]+$/.test(sum))) return setProblem("Say the sum in digits alone, as 70000, or leave it empty.");
    ask.mutate({ seed: 7, policy: "quick_10k", ...(now === undefined || sum === "" ? {} : { repairs: { list: text(now.list), budget: { amount: sum, currency: code }, years: Number(years) } }) });
  };
  const nameOf = (option: unknown) => text(obj(options.find((one) => one.key === option)?.option)?.title) ?? (text(option) ?? "an option without a name").split("+").map((key) => text(obj(options.find((one) => one.key === key)?.option)?.title) ?? key).join(" and ");
  const scenarioOf = (uuid: unknown) => text(rowsOf(titles.doc?.scenarios).find((one) => one.uuid === uuid)?.title);
  const answer = ask.data ?? null, ours = answer !== null && answer.deployment === at.deployment;
  return (
    <>
      <Panel title="What should we measure next?" id="measure" says="Some of what we do not know would change what we decide, and most of it would not. This finds the one that would, before anybody pays for a test.">
        {!read.over ? read.instead : (
          <Form write={{ pending: ask.isPending, busy: ask.isPending, said: null, send }} problem={problem} onSend={send} button="Find what to measure first" testId="measure-form">
            <p className={NOTE}>It always asks about the lines you accepted. Name a sum, and it asks about your repairs too.</p>
            {read.doc === null ? read.instead : lists.length === 0 ? <p className={TEXT}>No list of repairs is recorded, so only the lines are asked about.</p> : (
              <div className="grid gap-2 md:grid-cols-3">
                <Labelled label="Your options"><select className={FIELD} value={picked ?? text(now?.list) ?? "none"} onChange={(event) => { pick(event.target.value); changed(); }} data-testid="field-list">{lists.map((one) => <option key={text(one.list)!} value={text(one.list)!}>{counted(rowsOf(obj(one.said)?.options).length, "option")}, by {text(one.by) ?? "a person not known"}, {dayInWords(one.recorded_at) ?? "day not known"}</option>)}<option value="none">leave the repairs out</option></select></Labelled>
                <Labelled label={`The sum, in ${code ?? "its currency"}`}><input className={FIELD} inputMode="decimal" value={amount} maxLength={24} autoComplete="off" disabled={now === undefined} onChange={(event) => { setAmount(event.target.value); changed(); }} data-testid="field-sum" /></Labelled>
                <Labelled label="To spend over"><select className={FIELD} value={years} disabled={now === undefined} onChange={(event) => { setYears(event.target.value); changed(); }} data-testid="field-years">{[1, 2, 3, 4, 5].map((one) => <option key={one} value={one}>{counted(one, "year")}</option>)}</select></Labelled>
              </div>
            )}
            {ask.isPending && <p role="status" className={NOTE}>Athena-Backend is drawing the years and asking about each unknown. This can take up to two minutes. Nothing is recorded by asking.</p>}
            {ask.isError && <p role="alert" className={WARN} data-testid="ask-failed">Not known: there is no answer. {ask.error instanceof Error ? ask.error.message : "No reason came back"}.</p>}
            {ask.isSuccess && !ours && <p role="alert" className={WARN}>Not known: the answer was not about this system, so it is not shown.</p>}
          </Form>
        )}
      </Panel>
      {ours && <Answer key={text(answer.digest) ?? ""} doc={answer} at={at} names={{ option: nameOf, scenario: scenarioOf, years: typeof inside(answer, "question", "simulated_years") === "number" ? (inside(answer, "question", "simulated_years") as number) : null }} />}
    </>
  );
}
