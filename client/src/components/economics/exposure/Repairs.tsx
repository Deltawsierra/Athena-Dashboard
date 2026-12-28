/**
 * Which repairs to buy with a sum: a recorded list of options, the sum, and the answer first in one
 * sentence with its two figures, before and after insurance; then the options, how sure it is, and
 * where more money no longer helps. Athena-Backend looks at the sets together and draws what each
 * leaves; nothing here adds one effect to another or picks a set. What was asked is recorded nowhere.
 *
 * What it answered stays on the page until something else is asked, and is shown with the question
 * it answers. A figure after insurance always stands beside the one before it. No Stop waits for it.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, grouped, percent, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { FIELD, Labelled, NOTE, WARN, counted, useForms } from "@/components/records/parts";
import { AMOUNT, Form } from "./forms";
import MoneyCurve from "./MoneyCurve";
import RepairForm from "./RepairForm";
import { Amount, Known, Modelled, Notes, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const WAYS = {
  "expected_loss before_insurance": "an average year, before insurance", "bad_year before_insurance": "a bad year, before insurance",
  "expected_loss after_insurance": "an average year, after insurance", "bad_year after_insurance": "a bad year, after insurance",
} as const;
type Way = keyof typeof WAYS;
const SMALL = "block text-[12px] font-normal text-muted-foreground";

/** "1 year", "3 years"; the number is the question's own. */
const yearsOf = (answer: Doc) => { const said = inside(answer, "question", "years"); return typeof said === "number" ? counted(said, "year") : "an unknown number of years"; };
/** "A, B and C" */
const joined = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/** The options of an answer by their titles; a set's name is its keys, joined by "+". */
function namesOf(answer: Doc) {
  const titles = new Map(rowsOf(answer.options).map((one) => [text(one.key), text(one.title)]));
  const title = (key: unknown) => titles.get(text(key)) ?? text(key) ?? "an option without a name";
  return { title, set: (name: unknown) => (name === "nothing" ? "no repair" : joined((text(name) ?? "a set that was not named").split("+").map(title))) };
}

function Options({ answer, bought }: { answer: Doc; bought: string[] }) {
  const code = text(inside(answer, "question", "currency")), must = new Set((text(inside(answer, "required", "least_set")) ?? "").split("+")), years = yearsOf(answer), { title } = namesOf(answer);
  return (
    <Table testId="options-table" caption={`The options, each by itself, over ${years}. These figures cannot be added up: what one option stops, the next cannot stop again, and insurance pays on what is left.`}
      columns={["Option", `Cost over ${years}`, "Works", "Alone, lowers the loss before insurance by", "and after insurance by", "Its effect"]}
      rows={rowsOf(answer.options).map((one, index) => {
        const key = text(one.key) ?? String(index), cost = obj(one.cost_over_the_years);
        return { key, mark: bought.includes(key), cells: [
          <><Known value={text(one.title)} />
            <span className="mt-1 flex flex-wrap gap-1 font-normal">{must.has(key) && <Chip tone="critical">must be done</Chip>}{bought.includes(key) && <Chip tone="positive">in the answer</Chip>}{one.never_proposed === true && <Chip tone="neutral">never proposed</Chip>}</span>
            {text(one.set_aside) !== null && <span className={SMALL}>{text(one.set_aside)}</span>}
            {list(one.needs).length > 0 && <span className={SMALL}>needs {joined(list(one.needs).map(title))}</span>}{list(one.excludes).length > 0 && <span className={SMALL}>not together with {joined(list(one.excludes).map(title))}</span>}</>,
          <><Amount value={cost?.base} currency={code} />{cost !== null && cost.low !== cost.high && <span className={SMALL}><Amount value={cost.low} currency={code} /> to <Amount value={cost.high} currency={code} /></span>}</>,
          typeof one.works_from_day === "number" ? <span className="whitespace-nowrap">from day {one.works_from_day}</span> : "not known",
          <Amount key="b" value={inside(one, "alone_lowers_the_expected_loss_by", "before_insurance")} currency={code} />, <Amount key="a" value={inside(one, "alone_lowers_the_expected_loss_by", "after_insurance")} currency={code} />,
          <>{text(one.effect) ?? "not known"}<span className={SMALL}>{text(one.why)}</span></>,
        ] };
      })} />
  );
}

function HowSure({ answer, found, set }: { answer: Doc; found: Doc; set: Doc }) {
  const code = text(inside(answer, "question", "currency")), sure = obj(found.how_sure), near = list(found.cannot_be_told_apart), measured = obj(found.with_measured_effects_only), { title, set: named } = namesOf(answer), strongest = obj(set.if_only_the_strongest_counts);
  // A cost held at its most likely figure was not drawn: a chance of nought would then only say that nobody looked ("access-fix: once").
  const held = new Set(list(answer.costs_held_at_their_base).map((one) => String(one).split(":")[0])), undrawn = list(set.options).filter((one) => held.has(String(one)));
  const lines = rowsOf(set.accepted_lines), assumed = list(set.assumed_effects), drawn = typeof sure?.worked_out === "number" && sure.worked_out > 1;
  return (
    <div className="space-y-3" data-testid="how-sure">
      <p className={TEXT}>{drawn ? <><strong>In {percent(sure.this_set_is_the_best) ?? "an unknown share"} of {String(sure.worked_out)} draws of what is uncertain, this set was the best.</strong></> : <><strong>How sure this is, is not known:</strong> {text(sure?.basis) ?? "nothing was said of it"}.</>}</p>
      <p className={TEXT} data-testid="over-the-sum">{undrawn.length > 0 ? <>How likely it is to cost more than the sum is not known: how the cost of {joined(undrawn.map(title))} is spread was not stated, so it was held at its most likely figure. At the most, the set costs <Amount value={inside(set, "cost", "high")} currency={code} />.</> : <>The chance that it costs more than the sum: {percent(set.chance_it_costs_more_than_the_budget) ?? "not known"}.</>}</p>
      {near.length > 0 && <p className={TEXT} data-testid="near">Cannot be told apart from it: {near.map((one, index) => <span key={index}>{index > 0 && "; "}{named(one)}, for <Amount value={inside(answer, "sets", String(one), "cost", "base")} currency={code} /></span>)}.</p>}
      <p className={TEXT}>{assumed.length === 0 ? "Every effect in this set was measured." : `Nobody measured the effect of ${joined(assumed.map(title))}: ${assumed.length === 1 ? "it is" : "they are"} assumed.`} With measured effects alone, the answer would be {named(measured?.set)}.</p>
      {strongest !== null && <p className={TEXT}>If the repairs stop the same losses and only the strongest counts, an average year still costs <Amount value={inside(strongest, "expected_loss_a_year", "before_insurance")} currency={code} /> before insurance and <Amount value={inside(strongest, "expected_loss_a_year", "after_insurance")} currency={code} /> after it.</p>}
      {lines.length === 0 ? <p className={TEXT}>No accepted line is in force for this, so whether it is enough for you is not known.</p>
        : <Notes of={lines.map((one) => `The accepted line, a chance of ${percent(one.accepted_chance ?? one.chance) ?? "not known"} of more than ${text(one.currency) ?? ""} ${grouped(text(one.amount) ?? "not known")}, reads ${text(one.verdict) ?? "not known"} with these repairs. Found: ${percent(one.chance_found) ?? "not known"}.`)} />}
      <p className={NOTE}>How it was looked for: {text(inside(found, "how_good", "says")) ?? "not known"}.</p>
    </div>
  );
}

export function Answer({ answer }: { answer: Doc }) {
  const [way, setWay] = useState<Way>("expected_loss before_insurance");
  const answers = rowsOf(answer.answers), wayOf = (one: Doc) => `${text(one.aim)} ${text(one.line)}`, found = answers.find((one) => wayOf(one) === way), set = obj(inside(answer, "sets", text(found?.set) ?? ""));
  const question = obj(answer.question), code = text(question?.currency), required = obj(answer.required), { set: named } = namesOf(answer), bought = (list(set?.options)).map(String), years = yearsOf(answer), simulated = question?.simulated_years;
  const others = answers.filter((one) => found !== undefined && one.set !== found.set), amount = (...path: string[]) => <Amount value={inside(set, ...path)} currency={code} />;
  return (
    <>
      <Panel title="The answer" id="answer" says={<>For <Amount value={question?.budget} currency={code} /> over {years}, from {typeof simulated === "number" ? grouped(String(simulated)) : "an unknown number of"} simulated years. Nothing was recorded by asking.</>}>
        {found === undefined || set === null ? <p className={TEXT} data-testid="no-answer"><strong>No set is proposed for this sum.</strong> {text(required?.says) !== null && required?.state !== "budget_does_not_reach" ? `${text(required?.says)}.` : ""}</p> : (
          <>
            <p className="max-w-3xl text-lg font-semibold leading-relaxed text-foreground" data-testid="answer-sentence">
              {bought.length === 0 ? "Buy none of them: " : <>{named(found.set)}, for {amount("cost", "base")}: </>}
              an average year then costs {amount("expected_loss_a_year", "with_the_set", "before_insurance")} and a bad year {amount("bad_year", "with_the_set", "before_insurance")} before insurance; after insurance, {amount("expected_loss_a_year", "with_the_set", "after_insurance")} and {amount("bad_year", "with_the_set", "after_insurance")} stay with you.
            </p>
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><Modelled />Every figure here is modelled: neither a forecast nor a promise.</p>
            <Table testId="answer-table" caption="A year now, and once these repairs work. A bad year is one that one simulated year in twenty is worse than." columns={["", "Before insurance, now", "Before insurance, then", "After insurance, now", "After insurance, then"]}
              rows={([["expected_loss_a_year", "An average year"], ["bad_year", "A bad year"]] as const).map(([key, label]) => ({ key, cells: [label, ...(["before_insurance", "after_insurance"] as const).flatMap((line) => [<Amount key={`${line} now`} value={inside(set, key, "now", line)} currency={code} />, <strong key={line}><Amount value={inside(set, key, "with_the_set", line)} currency={code} /></strong>])] }))} />
            <p className={TEXT}>Over {years} it lowers the loss by {amount("saves_over_the_years", "before_insurance")} before insurance and by {amount("saves_over_the_years", "after_insurance")} after it. The single effects added up would say {amount("if_the_single_effects_were_added", "before_insurance")} and {amount("if_the_single_effects_were_added", "after_insurance")}, and that is not what the set does.</p>
          </>
        )}
        {required?.state !== "nothing_required" && (
          <div className="space-y-1 rounded-lg border border-border/60 p-3" data-testid="must">
            <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground"><Chip tone="critical">must be done</Chip>{list(required?.open_hard_findings).length === 0 ? "What must be done is not known" : named(required?.least_set)}</p>
            <p className={TEXT}>{required?.state === "budget_does_not_reach" ? <>{text(required.says)}.</> : <>It repairs an open hard finding, whatever it returns. Its <Amount value={required?.cost} currency={code} /> came off the sum first, and <Amount value={required?.left_of_the_budget} currency={code} /> were left to choose with.</>}</p>
            {rowsOf(required?.open_hard_findings).some((one) => list(one.repaired_by).length === 0) && <p className={WARN}>An open hard finding has no repair on this list, and no set here settles it.</p>}
          </div>
        )}
        {answers.length > 0 && (
          <div className="max-w-md space-y-1">
            <Labelled label="What the choice is made by"><select className={FIELD} value={way} onChange={(event) => setWay(event.target.value as Way)} data-testid="way">{Object.entries(WAYS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
            <p className={NOTE} data-testid="other-ways">{others.length === 0 ? `All ${answers.length} ways to choose give this set.` : `Another set is the best for ${joined(others.map((one) => WAYS[wayOf(one) as Way] ?? "a way that was not named"))}.`}</p>
          </div>
        )}
        <Options answer={answer} bought={bought} />
      </Panel>
      {found !== undefined && set !== null && <Panel title="How sure is this?" id="sure"><HowSure answer={answer} found={found} set={set} /></Panel>}
      <Panel title="Where does more money no longer help?" id="more-money" says="Each point is the best set at its cost, past your sum too. Where a step costs more than it lowers, more money no longer helps.">
        <MoneyCurve answer={answer} aim={way.startsWith("bad") ? "bad_year" : "expected_loss"} named={named} />
        <OnDemand label="what these figures leave out" testId="limitations">{() => <Notes of={list(answer.limitations).map(text)} />}</OnDemand>
      </Panel>
    </>
  );
}

export default function Repairs({ at }: { at: At }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/repairs`;
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/repairs`], "the lists of repairs");
  const forms = useForms({ what: "this list", recorded: "Athena-Backend recorded the list. It is the newest one below.", feeds: url, refused: {} });
  const [picked, pick] = useState<string | null>(null), [amount, setAmount] = useState(""), [years, setYears] = useState("3"), [problem, setProblem] = useState<string | null>(null);
  const ask = useMutation({ mutationFn: async ({ of, body }: { of: string; body: object }) => obj(await (await apiRequest("POST", `${url}/${encodeURIComponent(of)}/best`, body)).json()) });
  const lists = rowsOf(read.doc?.lists).filter((one) => text(one.list) !== null), usable = lists.filter((one) => one.verified === true), now = usable.find((one) => one.list === picked) ?? usable[0], said = obj(now?.said), code = text(said?.currency), options = rowsOf(said?.options);
  const changed = () => { ask.reset(); setProblem(null); };
  const send = () => {
    const sum = amount.trim();
    if (!AMOUNT.test(sum) || /^[0.]+$/.test(sum)) return setProblem("Say the sum in digits alone, as 150000.");
    ask.mutate({ of: String(now!.list), body: { budget: { amount: sum, currency: code }, years: Number(years), seed: 7 } });
  };
  const answer = ask.data ?? null, ours = answer !== null && answer.deployment === at.deployment && obj(answer.list)?.uuid === now?.list;
  return (
    <>
      <Panel title="Which repairs are worth buying?" id="repairs" says="You have a sum to spend. This says which of your options lower the loss the most together, and when more money no longer helps.">
        {read.doc === null ? read.instead : (
          <>
            {forms.became}
            {now === undefined ? <p className={TEXT} data-testid="no-list">No list of repairs is recorded for this deployment yet. Enter the options you could buy, and then the sum.</p> : (
              <Form write={{ pending: ask.isPending, busy: ask.isPending, said: null, send }} problem={problem} onSend={send} button="Find the best repairs" testId="sum-form">
                <div className="grid gap-2 md:grid-cols-3">
                  <Labelled label="Your options"><select className={FIELD} value={text(now.list)!} onChange={(event) => { pick(event.target.value); changed(); }} data-testid="field-list">{usable.map((one) => <option key={text(one.list)!} value={text(one.list)!}>{counted(rowsOf(obj(one.said)?.options).length, "option")}, by {text(one.by) ?? "a person not known"}, {dayInWords(one.recorded_at) ?? "day not known"}</option>)}</select></Labelled>
                  <Labelled label={`The sum, in ${code ?? "a currency that is not known"}`}><input className={FIELD} inputMode="decimal" value={amount} maxLength={24} autoComplete="off" onChange={(event) => { setAmount(event.target.value); changed(); }} data-testid="field-sum" /></Labelled>
                  <Labelled label="To spend over"><select className={FIELD} value={years} onChange={(event) => { setYears(event.target.value); changed(); }} data-testid="field-years">{[1, 2, 3, 4, 5].map((one) => <option key={one} value={one}>{counted(one, "year")}</option>)}</select></Labelled>
                </div>
                {ask.isPending && <p role="status" className={NOTE}>Athena-Backend is drawing the years and comparing the sets. This can take up to two minutes.</p>}
                {ask.isError && <p role="alert" className={WARN} data-testid="ask-failed">Not known: there is no answer. {ask.error instanceof Error ? ask.error.message : "No reason came back"}.</p>}
                {ask.isSuccess && !ours && <p role="alert" className={WARN}>Not known: the answer was not about this list, so it is not shown.</p>}
              </Form>
            )}
            {usable.length < lists.length && <p className={WARN}>{counted(lists.length - usable.length, "list no longer matches its own digest and is", "lists no longer match their own digests and are")} not offered.</p>}
            {now !== undefined && !ours && (
              <Table testId="listed-options" caption="The options of this list, as they were entered" columns={["Option", "Cost once", "Cost each year", "Works"]}
                rows={options.map((one, index) => { const option = obj(one.option), once = obj(option?.implementation_cost), yearly = obj(option?.recurring_cost); return { key: text(one.key) ?? String(index), cells: [
                  <Known key="t" value={text(option?.title)} />, <Amount key="o" value={once?.base} currency={text(once?.currency)} />, <Amount key="y" value={yearly?.base} currency={text(yearly?.currency)} />, typeof option?.time_to_implement_days === "number" ? `after ${counted(option.time_to_implement_days, "day")}` : "not known",
                ] }; })} />
            )}
            <OnDemand label="the form for a new list of options" testId="new-list" open={forms.open === "new"} onToggle={forms.toggle("new")}>{() => <RepairForm deployment={at.deployment} write={forms.form("new", url)} />}</OnDemand>
          </>
        )}
      </Panel>
      {ours && <Answer key={text(answer.digest) ?? ""} answer={answer} />}
    </>
  );
}
