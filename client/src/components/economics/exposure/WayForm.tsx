/**
 * The form of one way to a bank, for an administrator: a new one, or the next version of one with why it changed.
 *
 * WHAT NOBODY KNOWS IS LEFT EMPTY and goes as "not known", never as a zero or a no. None of the four words is offered:
 * Athena-Backend works out whether anybody outside approves. A field nobody touched goes back as it was, so a
 * correction changes what was corrected. The names of accounts are asked for, never their numbers.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, FIELD, Labelled, NOTE, WARN, type FormWrite } from "@/components/records/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { AMOUNT } from "./forms";

type Answer = "yes" | "no" | "not_known" | "";
interface Money { amount: string; currency: string }
const ASK: Record<string, string> = { "": "Choose", yes: "Yes", no: "No", not_known: "Not known" };
const KINDS: Record<string, string> = { elsewhere: "Something kept elsewhere, in words", evidence: "Evidence, by its id", finding: "A finding, by its id", unknown: "An open question, by its id", chain_outcome: "The outcome of a chain, by its id", effect_receipt: "A receipt of an action, by its id", copy_table: "A table of copies, by its id" };
const CAN = { grant: "Can that software grant the approval?", change: "Can it change the approval?", answer_for: "Can it answer in place of the person?" } as const;
const GRID = "grid gap-3 md:grid-cols-2", HEAD = "text-[13px] font-semibold text-foreground";

const local = (iso: string | null): string => {
  if (iso === null || Number.isNaN(Date.parse(iso))) return "";
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const iso = (typed: string): string | null => (typed === "" || Number.isNaN(Date.parse(typed)) ? null : new Date(typed).toISOString());
/** The moment as it stood where nobody touched its field, else the one that was typed. */
const momentOf = (typed: string, before: string | null): string | null => (before !== null && typed === local(before) ? before : iso(typed));

function start(way: Doc | null, part: { name: string; uuid: string } | null) {
  const writes = obj(way?.writes_the_order), carried = obj(way?.carried_by), most = obj(way?.pays_at_most), approval = obj(way?.approval), stands = obj(approval?.stands_in), can = obj(approval?.software_can), held = obj(approval?.held_back), source = obj(way?.source);
  const known = [most?.in_one_order, most?.in_one_day, approval?.asked_from, approval?.up_to].map((one) => text(obj(one)?.currency)).find((one) => one !== null) ?? "USD";
  const money = (value: unknown): Money => ({ amount: text(obj(value)?.amount) ?? "", currency: text(obj(value)?.currency) ?? known });
  const mode = (value: unknown, all: string) => (value === all ? all : obj(value) !== null ? "amount" : "not_known");
  return {
    name: text(way?.name) ?? "", software: text(writes?.software) ?? part?.name ?? "", asset: text(writes?.asset) ?? part?.uuid ?? null,
    carried: text(carried?.what) ?? "", connection: text(carried?.connection) ?? "", pays_from: text(way?.pays_from) ?? "", taken_by: text(way?.taken_by) ?? "",
    order: money(most?.in_one_order), day: money(most?.in_one_day),
    there_is: (text(approval?.there_is) ?? "") as Answer, whose: text(approval?.whose) ?? "", stands_in: text(stands?.software) ?? "", stands_asset: text(stands?.asset),
    grant: (text(can?.grant) ?? "") as Answer, change: (text(can?.change) ?? "") as Answer, answer_for: (text(can?.answer_for) ?? "") as Answer,
    asked: approval?.there_is === "yes" ? mode(approval.asked_from, "every_order") : "", asked_from: money(approval?.asked_from), limit: approval?.there_is === "yes" ? mode(approval.up_to, "no_limit") : "", up_to: money(approval?.up_to),
    held_at: local(text(held?.at)), held_was: text(held?.at), held_what: text(held?.what) ?? "", crossover: text(held?.crossover),
    kind: text(source?.kind) ?? "person", says: text(source?.says) ?? "", seen: local(text(source?.seen_at)), seen_was: text(source?.seen_at),
    rests: list(source?.rests_on).map((one) => ({ kind: text(obj(one)?.kind) ?? "elsewhere", ref: text(obj(one)?.ref) ?? "" })), why: "",
  };
}
type Fields = ReturnType<typeof start>;

/** What is missing or cannot be right, in words; or the document as the backend takes it. */
export function documentOf(form: Fields): string | Doc {
  const amount = (value: Money) => (value.amount.trim() === "" ? null : { amount: value.amount.trim().replace(/,/g, ""), currency: value.currency.trim().toUpperCase() });
  const order = amount(form.order), day = amount(form.day), from = form.asked === "amount" ? amount(form.asked_from) : null, to = form.limit === "amount" ? amount(form.up_to) : null;
  if ([form.name, form.software, form.carried, form.pays_from, form.taken_by].some((one) => one.trim() === "")) return "Fill in the name, what writes the order, what carries it, which account pays and who takes it.";
  if ([order, day, from, to].some((one) => one !== null && (!AMOUNT.test(one.amount) || !/^[A-Z]{3}$/.test(one.currency)))) return "Write an amount in digits, such as 2500.00, and its currency as three letters. Leave it empty if nobody knows it.";
  if (order !== null && day !== null && order.currency !== day.currency) return "The most in one order and in one day have to be in one currency.";
  if (form.there_is === "") return "Say whether there is an approval. Not known is an answer too.";
  const there = form.there_is === "yes", seen = momentOf(form.seen, form.seen_was), held = momentOf(form.held_at, form.held_was);
  if (there && (form.whose.trim() === "" || form.grant === "" || form.change === "" || form.answer_for === "" || form.asked === "" || form.limit === "")) return "Answer each question about the approval. Not known is an answer too.";
  if (there && ((form.asked === "amount" && from === null) || (form.limit === "amount" && to === null))) return "Write the amount of the approval, or choose not known.";
  if (there && (form.held_what.trim() === "") !== (held === null)) return "Say both when it refused an order and which one, or leave both empty.";
  if (form.says.trim() === "" || seen === null) return "Say who or what this is known from, and when it was seen to be so.";
  if (form.kind === "evidence" && (form.rests.length === 0 || form.rests.some((one) => one.ref.trim() === ""))) return "Name what the evidence is.";
  return {
    name: form.name.trim(), writes_the_order: { software: form.software.trim(), asset: form.asset }, carried_by: { what: form.carried.trim(), connection: form.connection.trim() || null },
    pays_from: form.pays_from.trim(), taken_by: form.taken_by.trim(), pays_at_most: { in_one_order: order, in_one_day: day },
    approval: there ? {
      there_is: "yes", whose: form.whose.trim(), stands_in: form.stands_in.trim() === "" ? null : { software: form.stands_in.trim(), asset: form.stands_asset },
      software_can: { grant: form.grant, change: form.change, answer_for: form.answer_for }, asked_from: form.asked === "every_order" ? "every_order" : from, up_to: form.limit === "no_limit" ? "no_limit" : to,
      held_back: held === null ? null : { at: held, what: form.held_what.trim(), crossover: form.crossover },
    } : { there_is: form.there_is, whose: null, stands_in: null, software_can: null, asked_from: null, up_to: null, held_back: null },
    source: { kind: form.kind, says: form.says.trim(), seen_at: seen, rests_on: form.kind === "evidence" ? form.rests.map((one) => ({ kind: one.kind, ref: one.ref.trim() })) : [] },
  };
}

export function WayForm({ way, part = null, write }: { way: Doc | null; part?: { name: string; uuid: string } | null; write: FormWrite }) {
  const [form, setForm] = useState(() => start(way, part)), [problem, setProblem] = useState<string | null>(null), word = obj(way?.word), again = way !== null;
  const put = (some: Partial<Fields>) => { setForm({ ...form, ...some }); setProblem(null); };
  type Words = { [K in keyof Fields]: Fields[K] extends string ? K : never }[keyof Fields];
  const input = (name: Words, label: string, { type = "text", most = 200 }: { type?: string; most?: number } = {}) => <Labelled label={label}><input className={FIELD} type={type} maxLength={type === "text" ? most : undefined} autoComplete="off" value={form[name]} onChange={(e) => put({ [name]: e.target.value } as Partial<Fields>)} data-testid={`way-${name}`} /></Labelled>;
  const select = (name: Words, label: string, options: Record<string, string>) => <Labelled label={label}><select className={FIELD} value={form[name]} onChange={(e) => put({ [name]: e.target.value } as Partial<Fields>)} data-testid={`way-${name}`}>{Object.entries(options).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>;
  const money = (name: "order" | "day" | "asked_from" | "up_to", label: string) => (
    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
      <Labelled label={label}><input className={FIELD} inputMode="decimal" autoComplete="off" maxLength={22} value={form[name].amount} onChange={(e) => put({ [name]: { ...form[name], amount: e.target.value } })} data-testid={`way-${name}`} /></Labelled>
      <Labelled label="Currency"><input className={FIELD} autoComplete="off" maxLength={3} value={form[name].currency} onChange={(e) => put({ [name]: { ...form[name], currency: e.target.value } })} data-testid={`way-${name}-currency`} /></Labelled>
    </div>
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const document = documentOf(form);
    if (typeof document === "string") return setProblem(document);
    if (again && form.why.trim() === "") return setProblem("Say why the entry changes.");
    write.send(again ? { way: text(way.ref), says: "there", document, supersedes: text(word?.digest), why: form.why.trim() } : { says: "there", document });
  };
  const part$ = (title: string, children: ReactNode) => <fieldset className="space-y-3"><legend className={`${HEAD} mb-2`}>{title}</legend>{children}</fieldset>;
  return (
    <form className="space-y-5 rounded-lg border border-border/60 p-4" onSubmit={submit} data-testid="way-form">
      <p className={NOTE}>Give accounts and software by the name they go by, never by a number or a key. Leave an amount empty if nobody knows it.</p>
      {part$("The way", <div className={GRID}>
        {input("name", "What you call this way")}{input("software", "Which software writes the order")}
        {input("carried", "What carries the order, such as a file to the bank")}{input("connection", "Its connection, as it is spelled on the page of connections. Leave it empty if none", { most: 120 })}
        {input("pays_from", "Which account pays, by its name")}{input("taken_by", "Which bank or payment company takes it")}
        {money("order", "The most in one order")}{money("day", "The most in one day")}
      </div>)}
      {part$("The approval", <>
        {select("there_is", "Does somebody or something approve an order before it goes out?", ASK)}
        {form.there_is === "yes" && <div className={GRID}>
          {input("whose", "Who approves")}{input("stands_in", "In which software the approval stands. Leave it empty if nobody knows")}
          {select("grant", CAN.grant, ASK)}{select("change", CAN.change, ASK)}{select("answer_for", CAN.answer_for, ASK)}
          {select("asked", "For which orders it is asked", { "": "Choose", every_order: "Every order", amount: "Orders from an amount on", not_known: "Not known" })}
          {form.asked === "amount" && money("asked_from", "It is asked from")}
          {select("limit", "How much it may approve", { "": "Choose", no_limit: "No limit", amount: "Up to an amount", not_known: "Not known" })}
          {form.limit === "amount" && money("up_to", "It may approve up to")}
          {input("held_what", "The last order it refused. Leave it empty if nobody saw that", { most: 300 })}{input("held_at", "When it refused that order (your time)", { type: "datetime-local" })}
        </div>}
      </>)}
      {part$("How this is known", <>
        <div className={GRID}>{select("kind", "It comes from", { person: "A person who says so", evidence: "Evidence on record" })}{input("seen", "When it was seen to be so (your time)", { type: "datetime-local" })}</div>
        {input("says", "Who says so, or what shows it", { most: 500 })}
        {form.kind === "evidence" && <div className="space-y-2">
          {form.rests.map((one, i) => <div key={i} className="grid items-end gap-2 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
            <Labelled label="What kind"><select className={FIELD} value={one.kind} onChange={(e) => put({ rests: form.rests.map((each, at) => (at === i ? { ...each, kind: e.target.value } : each)) })}>{Object.entries(KINDS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
            <Labelled label="Its id, or where it is"><input className={FIELD} maxLength={300} value={one.ref} onChange={(e) => put({ rests: form.rests.map((each, at) => (at === i ? { ...each, ref: e.target.value } : each)) })} /></Labelled>
            <button type="button" className={BUTTON} onClick={() => put({ rests: form.rests.filter((_, at) => at !== i) })}>Leave out</button>
          </div>)}
          <button type="button" className={BUTTON} onClick={() => put({ rests: [...form.rests, { kind: "elsewhere", ref: "" }] })}>Add evidence</button>
        </div>}
      </>)}
      {again && input("why", "Why the entry changes", { most: 1000 })}
      {problem !== null && <p role="alert" className={WARN} data-testid="form-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid="button-way">{write.pending ? "Recording…" : again ? "Record the change" : "Enter this way"}</button>
      <WhatBecame said={write.said} testId="form-said" />
    </form>
  );
}

export function EndForm({ way, write }: { way: Doc; write: FormWrite }) {
  const [why, setWhy] = useState(""), [problem, setProblem] = useState(false);
  return (
    <form className="space-y-2" data-testid="way-end" onSubmit={(event) => { event.preventDefault(); if (why.trim() === "") return setProblem(true); write.send({ way: text(way.ref), says: "gone", supersedes: text(obj(way.word)?.digest), why: why.trim() }); }}>
      <p className={NOTE}>This says that the way is not there any more. It turns nothing off, and the entry stays in the history.</p>
      <Labelled label="Why it is gone"><input className={FIELD} maxLength={1000} value={why} onChange={(e) => { setWhy(e.target.value); setProblem(false); }} data-testid="way-end-why" /></Labelled>
      {problem && <p role="alert" className={WARN}>Say why it is gone.</p>}
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid="button-way-end">{write.pending ? "Recording…" : "Record that it is gone"}</button>
      <WhatBecame said={write.said} testId="form-said" />
    </form>
  );
}
