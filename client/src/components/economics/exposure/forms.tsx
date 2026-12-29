/**
 * The short forms: a line, an entry of the ledger, a second person's confirmation, a forecast
 * fixed, a period stated complete. Each is offered to everybody who is signed in, and
 * Athena-Backend decides who may write and what it takes; its refusal is shown in its own words.
 * An amount is sent as the text that was typed. Nothing is filled in for somebody: a field that
 * matters begins empty, and "not known" has to be chosen.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { text, type Doc } from "@/lib/economics";
import { WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, FIELD, Labelled, NOTE, WARN, type FormWrite } from "@/components/records/parts";

export const AMOUNT = /^[0-9]{1,18}(\.[0-9]{1,4})?$/;
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const recordedAs = (number: string | null) => `Athena-Backend recorded it${number === null ? "" : ` under the number ${number}`}. What is stated counts only once a second person confirmed it${number === null ? "" : ": give them this number, and show them what it says"}.`;

type Fields = Record<string, string>;
/** One form: its fields, what is missing, the button, and what became of what it sent. */
export function useFields<T extends Fields>(first: T, pending: boolean) {
  const [form, setForm] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const put = (part: Partial<T>) => { setForm({ ...form, ...part }); setProblem(null); };
  const input = (name: keyof T & string, label: string, { type = "text", most = 2000 }: { type?: string; most?: number } = {}) => (
    <Labelled label={label}><input className={FIELD} type={type} value={form[name]} maxLength={type === "text" ? most : undefined} disabled={pending} autoComplete="off" onChange={(event) => put({ [name]: event.target.value } as Partial<T>)} data-testid={`field-${name}`} /></Labelled>
  );
  const select = (name: keyof T & string, label: string, options: Record<string, string>) => (
    <Labelled label={label}>
      <select className={FIELD} value={form[name]} disabled={pending} onChange={(event) => put({ [name]: event.target.value } as Partial<T>)} data-testid={`field-${name}`}>
        {Object.entries(options).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
      </select>
    </Labelled>
  );
  return { form, problem, setProblem, input, select };
}
export function Form({ write, problem, onSend, button, children, testId }: { write: FormWrite; problem: string | null; onSend: () => void; button: string; children: ReactNode; testId: string }) {
  return (
    <form className="space-y-3 rounded-lg border border-border/60 p-3" onSubmit={(event: FormEvent) => { event.preventDefault(); onSend(); }} data-testid={testId}>
      {children}
      {problem !== null && <p role="alert" className={WARN} data-testid="form-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid={`button-${testId}`}>{write.pending ? "Sending…" : button}</button>
      <WhatBecame said={write.said} testId="form-said" />
    </form>
  );
}
const GRID = "grid gap-2 md:grid-cols-2";

/** "5" percent as the decimal the backend takes, "0.05": the point is moved in the text. Null: not a chance between 0 and 100. */
export function chanceFrom(percent: string): string | null {
  if (!/^[0-9]{1,2}(\.[0-9]{1,8})?$/.test(percent) || /^[0.]+$/.test(percent)) return null;
  const [whole, part = ""] = percent.split(".");
  return `0.${whole.padStart(2, "0")}${part}`.replace(/0+$/, "");
}

export function LineForm({ scenario, inForce, write }: { scenario: string | null; inForce: Doc[]; write: FormWrite }) {
  const { form, problem, setProblem, input, select } = useFields({ percent: "", amount: "", currency: "", measure: "before_insurance", for: scenario === null ? "system" : "scenario", why: "", from: "", replaces: "" }, write.pending);
  const send = () => {
    const chance = chanceFrom(form.percent.trim()), amount = form.amount.trim(), currency = form.currency.trim().toUpperCase();
    if (chance === null) return setProblem("Say the chance in percent, above 0 and below 100, as 5 or 0.5.");
    if (!AMOUNT.test(amount)) return setProblem("Say the amount in digits alone, as 1500000 or 1500000.50.");
    if (!/^[A-Z]{3}$/.test(currency)) return setProblem("Say the currency by its three letters, as USD.");
    if (form.from === "" || form.why.trim() === "") return setProblem("Say from which day it holds, and why this is the line.");
    write.send({ chance, amount, currency, measure: form.measure, why: form.why.trim(), from: form.from, ...(form.for === "scenario" && scenario !== null ? { scenario } : {}), ...(form.replaces === "" ? {} : { replaces: form.replaces }) });
  };
  return (
    <Form write={write} problem={problem} onSend={send} button="Record this line" testId="line-form">
      <p className={NOTE}>We accept a chance of … percent that a year costs more than … It is in force once a second person confirmed it.</p>
      <div className={GRID}>
        {input("percent", "The chance you accept, in percent", { most: 12 })}{input("amount", "That a year costs more than", { most: 24 })}{input("currency", "Currency, by its three letters", { most: 3 })}
        {select("measure", "Counted", { before_insurance: "before insurance", after_insurance: "after insurance" })}
        {select("for", "It is for", { ...(scenario === null ? {} : { scenario: "the scenario shown here" }), system: "the whole system" })}{input("from", "In force from", { type: "date" })}
        {input("why", "Why this is the line, and who decided it")}
        {inForce.length > 0 && select("replaces", "It takes the place of", { "": "no other line", ...Object.fromEntries(inForce.flatMap((one) => { const uuid = text(one.uuid); return uuid === null ? [] : [[uuid, `${text(one.currency)} ${text(one.amount)}, set by ${text(one.set_by)}`]]; })) })}
      </div>
    </Form>
  );
}

const KINDS = { "": "Choose one", direct_financial: "Direct financial loss", business_interruption: "Business interruption", incident_response: "Incident response", recovery: "Recovery", legal: "Legal", regulatory_compliance: "Regulatory and compliance", notification: "Notification", customer_restitution: "Customer restitution", contractual: "Contractual", data_and_ip: "Data and intellectual property", customer_loss: "Loss of customers", third_party_downstream: "Third parties", physical_operational: "Physical and operational" };
const SOURCES = { "": "Choose one", invoice: "an invoice", accounts: "the accounts", bank_statement: "a bank statement", settlement: "a settlement", decision_of_an_authority: "a decision of an authority", estimate: "an estimate (state a range)", other: "something else" };

export function LossForm({ scenario, entries, write }: { scenario: string | null; entries: Doc[]; write: FormWrite }) {
  const { form, problem, setProblem, input, select } = useFields({ kind: "", what: "", happened_on: "", state: "open", cost: "", for: "", currency: "", exact: "", low: "", high: "", source: "", said: "", back: "", payer: "insurer", back_amount: "", back_source: "", back_said: "", planned: "", planned_for: "", planned_source: "", planned_said: "", planned_exact: "", planned_low: "", planned_high: "", scenario: "", corrects: "" }, write.pending);
  const amounts = form.cost === "amount", back = form.back === "amount", estimate = form.source === "estimate", near = form.cost === "near_miss", planned = !near && form.planned === "amount", guess = form.planned_source === "estimate";
  const send = () => {
    const currency = form.currency.trim().toUpperCase();
    if (form.kind === "" || form.what.trim() === "" || form.happened_on === "") return setProblem("Say what kind of loss it is, what happened, and on which day.");
    if (form.cost === "") return setProblem("Say what it cost: an amount, not known yet, or a near miss that cost nothing.");
    if (!near && form.back === "") return setProblem("Say what came back: an amount, nothing, or not known.");
    if ((amounts || planned || (back && !near)) && !/^[A-Z]{3}$/.test(currency)) return setProblem("Say the currency by its three letters, as USD.");
    if (amounts && (form.for.trim() === "" || form.source === "" || form.said.trim() === "")) return setProblem("Say what the amount was paid for, what shows it, and which paper that is.");
    if (amounts && (estimate ? !(AMOUNT.test(form.low.trim()) && AMOUNT.test(form.high.trim())) : !AMOUNT.test(form.exact.trim()))) return setProblem(estimate ? "An estimate is a range: say the least and the most, in digits alone." : "Say the amount in digits alone, as 41200 or 41200.50.");
    if (back && !near && (!AMOUNT.test(form.back_amount.trim()) || form.back_source === "" || form.back_said.trim() === "")) return setProblem("Say what came back in digits alone, what shows it, and which paper that is.");
    if (planned && (form.planned_for.trim() === "" || form.planned_source === "" || form.planned_said.trim() === "")) return setProblem("Say what is planned to be paid for, what shows it, and which paper that is.");
    if (planned && (guess ? !(AMOUNT.test(form.planned_low.trim()) && AMOUNT.test(form.planned_high.trim())) : !AMOUNT.test(form.planned_exact.trim()))) return setProblem(guess ? "An estimate of what is planned is a range: say the least and the most, in digits alone." : "Say the planned amount in digits alone, as 41200 or 41200.50.");
    const said = { kind: form.kind, what: form.what.trim(), happened_on: form.happened_on, state: form.state, ...(form.scenario === "yes" && scenario !== null ? { scenario } : {}), ...(form.corrects === "" ? {} : { corrects: form.corrects }) };
    if (near) return write.send({ ...said, near_miss: true });
    write.send({
      ...said,
      costs: amounts ? [{ for: form.for.trim(), currency, source: { kind: form.source, said: form.said.trim() }, ...(estimate ? { low: form.low.trim(), high: form.high.trim() } : { exact: form.exact.trim() }) }] : "unknown",
      ...(planned ? { planned: [{ for: form.planned_for.trim(), currency, source: { kind: form.planned_source, said: form.planned_said.trim() }, ...(guess ? { low: form.planned_low.trim(), high: form.planned_high.trim() } : { exact: form.planned_exact.trim() }) }] } : {}),
      recovered: back ? [{ from: form.payer, currency, source: { kind: form.back_source, said: form.back_said.trim() }, exact: form.back_amount.trim() }] : form.back,
    });
  };
  return (
    <Form write={write} problem={problem} onSend={send} button="Record this entry" testId="loss-form">
      <p className={NOTE}>One amount of cost and one that came back. An entry with several amounts is recorded on Athena-Backend. Leave out names and addresses of people.</p>
      <div className={GRID}>
        {select("kind", "Kind of loss", KINDS)}{input("happened_on", "The day it happened", { type: "date" })}{input("what", "What happened, in a few words")}
        {select("state", "How it stands", { open: "still open: more may come", final: "final" })}
        {select("cost", "What it cost", { "": "Choose one", amount: "an amount", unknown: "not known yet", near_miss: "nothing: a near miss" })}
        {!near && select("back", "What came back", { "": "Choose one", none: "nothing", unknown: "not known", amount: "an amount" })}
        {!near && select("planned", "What is planned to be spent", { "": "nothing to enter", amount: "an amount" })}
        {(amounts || planned || (back && !near)) && input("currency", "Currency, by its three letters", { most: 3 })}
        {amounts && <>{input("for", "Paid for")}{select("source", "What shows the cost", SOURCES)}{input("said", "Which paper: its number or its day")}{estimate ? <>{input("low", "At the least", { most: 24 })}{input("high", "At the most", { most: 24 })}</> : input("exact", "Amount", { most: 24 })}</>}
        {planned && <>{input("planned_for", "Planned for")}{select("planned_source", "What shows the plan", { "": "Choose one", budget: "a budget", offer: "an offer", order: "an order", estimate: "an estimate (state a range)", other: "something else" })}{input("planned_said", "Which paper shows the plan")}{guess ? <>{input("planned_low", "Planned at the least", { most: 24 })}{input("planned_high", "Planned at the most", { most: 24 })}</> : input("planned_exact", "Planned amount", { most: 24 })}</>}
        {back && !near && <>{select("payer", "Came back from", { insurer: "the insurer", supplier: "a supplier", tax: "tax", other: "somebody else" })}{input("back_amount", "Amount that came back", { most: 24 })}{select("back_source", "What shows what came back", Object.fromEntries(Object.entries(SOURCES).filter(([key]) => key !== "estimate")))}{input("back_said", "Which paper shows it")}</>}
        {scenario !== null && select("scenario", "Belongs to the scenario shown here", { "": "no, or not known", yes: "yes" })}
        {entries.length > 0 && select("corrects", "It corrects an earlier entry", { "": "no", ...Object.fromEntries(entries.flatMap((one) => { const uuid = text(one.uuid); return uuid === null || text(one.corrected_by) !== null ? [] : [[uuid, `${text(one.happened_on) ?? "day not known"}: ${text(one.what) ?? "not shown"}`.slice(0, 90)]]; })) })}
      </div>
    </Form>
  );
}

/** The second person. `byNumber`: what is confirmed is named by the number its author was given. */
export function ConfirmForm({ write, check, agree, byNumber = false }: { check: string; agree: string } & ({ byNumber: true; write: (number: string) => FormWrite } | { byNumber?: false; write: FormWrite })) {
  const [agreed, setAgreed] = useState(false), [number, setNumber] = useState(""), [problem, setProblem] = useState<string | null>(null);
  const named = number.trim().toLowerCase(), one = byNumber ? (write as (number: string) => FormWrite)(UUID.test(named) ? named : "0") : (write as FormWrite);
  const send = () => (byNumber && !UUID.test(named) ? setProblem("Give the number of the statement, whole.") : !agreed ? setProblem("Tick the box first: a confirmation says that you know what you confirm.") : one.send({}));
  return (
    <Form write={one} problem={problem} onSend={send} button="Confirm as the second person" testId="confirm-form">
      <p className={NOTE}>{check} You cannot confirm what you entered yourself.</p>
      {byNumber && <Labelled label="Number of the statement"><input className={FIELD} value={number} maxLength={40} autoComplete="off" onChange={(event) => { setNumber(event.target.value); setProblem(null); }} data-testid="field-number" /></Labelled>}
      <label className="flex items-start gap-2 text-[13px] text-foreground"><input type="checkbox" className="mt-1" checked={agreed} onChange={(event) => { setAgreed(event.target.checked); setProblem(null); }} data-testid="field-agreed" />{agree}</label>
    </Form>
  );
}

export function ForecastForm({ scenario, write }: { scenario: string | null; write: FormWrite }) {
  const { form, problem, setProblem, input, select } = useFields({ from: "", length: "year", origin: "real" }, write.pending);
  const send = () => (scenario === null ? setProblem("Choose a scenario first: a forecast is of one scenario.") : !/-01$/.test(form.from) ? setProblem("A period begins on the first day of a month.")
    : write.send({ scenario, period: { from: form.from, length: form.length }, ...(form.origin === "made_up" ? { origin: "made_up" } : {}) }));
  return (
    <Form write={write} problem={problem} onSend={send} button="Fix this forecast" testId="forecast-form">
      <p className={NOTE}>It keeps the result now in force for the scenario shown here as the forecast of a period that has not begun. Once fixed, it cannot be changed or taken back.</p>
      <div className={GRID}>{input("from", "First day of the period", { type: "date" })}{select("length", "Length", { year: "a year", quarter: "a quarter" })}{select("origin", "It is for", { real: "a real period to come", made_up: "a made-up period, to try the arithmetic" })}</div>
    </Form>
  );
}

export function CompleteForm({ madeUp, write }: { madeUp: boolean; write: FormWrite }) {
  const { form, problem, setProblem, input } = useFields({ why: "", events: "", cost: "" }, write.pending);
  const send = () => {
    if (form.why.trim() === "") return setProblem("Say what this rests on.");
    if (!madeUp) return write.send({ why: form.why.trim() });
    if (!/^[0-9]{1,4}$/.test(form.events)) return setProblem("Say how many made-up events the period had.");
    const events = Number(form.events);
    if (events > 0 && !AMOUNT.test(form.cost.trim())) return setProblem("Say what they cost together, in digits alone.");
    write.send({ why: form.why.trim(), events, ...(events > 0 ? { cost: { exact: form.cost.trim() } } : {}) });
  };
  return (
    <Form write={write} problem={problem} onSend={send} button={madeUp ? "State what is made up" : "State that this period is complete"} testId="complete-form">
      <p className={NOTE}>{madeUp ? "A made-up period has no ledger, so say here what is made up of it." : "This says that every loss of the period is in the ledger. A second person has to confirm it."}</p>
      <div className={GRID}>{input("why", madeUp ? "Why it is made up" : "What shows that nothing is missing")}{madeUp && input("events", "How many events", { most: 4 })}{madeUp && input("cost", "What they cost together", { most: 24 })}</div>
    </Form>
  );
}
