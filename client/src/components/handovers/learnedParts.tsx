/**
 * The parts of the page "What we learned": a share drawn no nearer than it is known, one lesson, what is set aside
 * and by whom, whether it helped, a customer's yes with this system's own counts, and an order beside the shipped one.
 *
 * THE RING is one ring of her shield in five parts. Solid is what the share surely reaches, and dotted is where it may
 * end: the service tells a share to the nearest fifth, so no drawing here has one sharp end. The olive shoot stands,
 * always with its word, on a lesson that bore out in about 3 of 5 tries or more.
 */
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Moment, Section } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { Olive, arcPath } from "@/components/look/marks";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { obj, text, type Doc } from "@/lib/economics";
import { docs, type Became } from "@/lib/handovers";
import { customersWords, kindWords, lessonsOf, nameWords, namedIn, orderOf, placeWords, shareOf, triesWords, whyNone, type LearnedStep, type Lists, type Placed } from "@/lib/learned";
import { sentence } from "./parts";

/** One step at a time in the whole console. */
export interface LearnedSteps { pending: LearnedStep | null; busy: boolean; became: Became | null; take: (step: LearnedStep, body: Doc) => void }

const DEG = 72;
export function ShareRing({ fifths }: { fifths: unknown }) {
  const share = shareOf(fifths);
  return (
    <span className="inline-flex items-center gap-3" data-testid="share" data-sure={share?.sure} data-up-to={share?.upTo}>
      <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" aria-hidden="true" fill="none">
        {[0, 1, 2, 3, 4].map((n) => <path key={n} d={arcPath(32, 32, 25, n * DEG + 3, (n + 1) * DEG - 3)} stroke="hsl(var(--border))" strokeWidth="7" />)}
        {share !== null && [0, 1, 2, 3, 4].filter((n) => n < share.sure).map((n) => <path key={n} d={arcPath(32, 32, 25, n * DEG + 3, n + 1 > share.sure ? share.sure * DEG : (n + 1) * DEG - 3)} stroke="hsl(var(--trail))" strokeWidth="7" />)}
        {share !== null && <path d={arcPath(32, 32, 25, share.sure * DEG + (share.sure === 0 ? 3 : 5), share.upTo * DEG - 3)} stroke="hsl(var(--trail))" strokeWidth="3.5" strokeDasharray="0.1 5.6" strokeLinecap="round" />}
      </svg>
      <span className="text-[15px] font-semibold text-foreground">{share?.words ?? "not known"}</span>
    </span>
  );
}

/** Why, in the person's own words, and the press that sends it. Nothing is sent without a reason. */
function WithAReason({ label, doing, busy, onSend, testId }: { label: string; doing: boolean; busy: boolean; onSend: (reason: string) => void; testId: string }) {
  const [reason, setReason] = useState(""), ready = reason.trim() !== "";
  const send = (event: FormEvent) => { event.preventDefault(); if (ready && !busy) onSend(reason.trim()); };
  return (
    <form onSubmit={send} className="flex max-w-xl flex-col gap-2 sm:flex-row sm:items-end" data-testid={testId}>
      <div className="min-w-0 flex-1"><Labelled label="Why (it is kept, with your name and the time)"><input className={FIELD} value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} /></Labelled></div>
      <button type="submit" className={BUTTON} disabled={busy || !ready}>{doing ? "Sending…" : label}</button>
    </form>
  );
}

function Lesson({ one, admin, steps }: { one: Doc; admin: boolean; steps: LearnedSteps }) {
  const [open, setOpen] = useState(false), named = namedIn(one), share = shareOf(one.borne_out_of_five);
  return (
    <li className="space-y-3 rounded-lg border border-border/60 bg-surface-1/30 p-4" data-testid="lesson">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-muted-foreground">{one.what === "check" ? "A check" : one.what === "repair_class" ? "A repair" : "What it is about was not said"}</span>
        {share !== null && share.told >= 3 && <Olive>bore out</Olive>}
      </div>
      <p className="max-w-3xl text-[14px] font-semibold leading-relaxed text-foreground" data-testid="lesson-says">{sentence(text(one.says) ?? "what was learned could not be read")}</p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <ShareRing fifths={one.borne_out_of_five} />
        <span className="text-[13px] leading-relaxed text-muted-foreground" data-testid="lesson-steps">{triesWords(one.tries_at_least)}<br />{customersWords(one.customers_at_least)}</span>
      </div>
      {admin && named !== null && <OnDemand label="how to set this lesson aside" testId="aside-one" open={open} onToggle={setOpen}>{() => <WithAReason label="Set it aside" doing={steps.pending === "set-aside"} busy={steps.busy} onSend={(reason) => steps.take("set-aside", { reason, ...named })} testId="aside-one-form" />}</OnDemand>}
    </li>
  );
}

export function Lessons({ answer, admin, steps }: { answer: Doc; admin: boolean; steps: LearnedSteps }) {
  const lessons = lessonsOf(answer), again = text(answer.learned_again_from), upTo = text(answer.counted_up_to), what = text(answer.what_to_do);
  if (lessons === null) return <p className={WARN} data-testid="not-known">Not known: the lessons were not served.</p>;
  return (
    <>
      {lessons.length > 0 ? (
        <>
          <ol className="grid gap-3 lg:grid-cols-2">{lessons.map((one, i) => <Lesson key={JSON.stringify(namedIn(one) ?? i)} one={one} admin={admin} steps={steps} />)}</ol>
          <p className={NOTE} data-testid="ring-legend">The ring is five fifths. Solid: the share reaches at least that far. Dotted: it ends somewhere in there, and nobody is told where. The lesson that counts most stands first.</p>
        </>
      ) : (
        <div className="space-y-1.5" data-testid="why-none">
          <p className="max-w-3xl text-[15px] font-semibold leading-relaxed text-foreground">{sentence(whyNone(answer))}</p>
          {again !== null && <p className="text-[13px] text-foreground" data-testid="again-from">It goes on from <Moment iso={again} />.</p>}
          {what !== null && <p className="text-[13px] leading-relaxed text-foreground" data-testid="what-to-do"><span className="text-muted-foreground">What to do:</span> {sentence(what)}</p>}
        </div>
      )}
      <p className={NOTE}>{upTo !== null && <>Counted up to <Moment iso={upTo} />. </>}<span data-testid="changes">What a lesson changes: {text(answer.changes) ?? "not said."}</span></p>
    </>
  );
}

export function Held({ answer, admin, lists, steps }: { answer: Doc; admin: boolean; lists: Lists; steps: LearnedSteps }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!Array.isArray(answer.held)) return <p className={WARN}>Not known: what is set aside.</p>;
  const held = docs(answer.held), all = answer.all_held === true;
  return (
    <div className="space-y-3">
      {held.length === 0 && <p className="text-[13px] text-foreground" data-testid="none-held">{all ? "All of them are set aside. By whom was not said." : "No lesson is set aside."}</p>}
      <ul className="space-y-3">{held.map((one) => {
        const named = namedIn(one), key = JSON.stringify(named);
        return (
          <li key={key} className="space-y-2 rounded-lg border border-border/60 p-4" data-testid="held">
            <p className="text-[14px] font-semibold leading-relaxed text-foreground">{named === null ? "All lessons" : sentence(`${kindWords(lists, named.kind)}, ${placeWords(lists, named.place)}: ${nameWords(lists, named.name)}`)}</p>
            <p className="text-[13px] leading-relaxed text-foreground">Set aside by {text(one.by) ?? "a person whose name is not on record"} on <Moment iso={text(one.at)} />. <span className="[overflow-wrap:anywhere]">{sentence(text(one.reason) ?? "why was not said")}</span></p>
            {admin && <OnDemand label={named === null ? "how to let them count again" : "how to let it count again"} testId="count-again" open={open === key} onToggle={(now) => setOpen(now ? key : null)}>{() => <WithAReason label={named === null ? "Let them count again" : "Let it count again"} doing={steps.pending === "count-again"} busy={steps.busy} onSend={(reason) => steps.take("count-again", { reason, ...named })} testId="count-again-form" />}</OnDemand>}
          </li>
        );
      })}</ul>
      {admin && !all && <OnDemand label="how to set all of them aside" testId="aside-all" open={open === "all"} onToggle={(now) => setOpen(now ? "all" : null)}>{() => <WithAReason label="Set all aside" doing={steps.pending === "set-aside"} busy={steps.busy} onSend={(reason) => steps.take("set-aside", { reason })} testId="aside-all-form" />}</OnDemand>}
      <p className={NOTE}>What is set aside counts for no order, until {admin ? "you or another administrator lets" : "an administrator lets"} it count again. Nothing is taken from what is recorded.</p>
    </div>
  );
}

/** Whether it helped: two shares side by side, or "not known yet" and why. */
export function Helped({ value }: { value: unknown }) {
  const helped = obj(value), shipped = obj(helped?.first_shipped), learned = obj(helped?.first_learned), says = text(helped?.says);
  const known = helped?.known === true && shareOf(shipped?.held_of_five) !== null && shareOf(learned?.held_of_five) !== null;
  return (
    <div className="space-y-3" data-testid="helped" data-known={String(known)}>
      {known ? (
        <dl className="grid gap-3 sm:grid-cols-2">{([["The shipped order named the repair first", shipped], ["A lesson had put the repair first", learned]] as const).map(([label, of]) => (
          <div key={label} className="space-y-2 rounded-lg border border-border/60 p-4"><dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="space-y-1.5"><ShareRing fifths={of?.held_of_five} /><p className={NOTE}>held at the second try, over {triesWords(of?.tries_at_least).replace("tries", "repairs")}</p></dd></div>
        ))}</dl>
      ) : <p className="text-[14px] font-semibold text-foreground" data-testid="not-known-yet">Not known yet. <span className="font-normal">{sentence(text(helped?.why) ?? "why was not said")}</span></p>}
      {says !== null && <p className={NOTE}>{sentence(says)}</p>}
    </div>
  );
}

/** The yes of the contract, and what this system's own tries came to: exact, and of nobody else. */
export function OfThisSystem({ answer, admin, lists, steps }: { answer: Doc; admin: boolean; lists: Lists; steps: LearnedSteps }) {
  const [contract, setContract] = useState(""), [open, setOpen] = useState(false), yes = obj(answer.allowed), unread = yes === null && answer.allowed !== null;
  const allow = (event: FormEvent) => { event.preventDefault(); if (contract.trim() !== "" && !steps.busy) steps.take("allow", { contract: contract.trim() }); };
  const from = text(yes?.counts_from), says = text(answer.says), own = Array.isArray(answer.own) ? docs(answer.own) : null;
  return (
    <>
      <Section title="May others learn from this customer?" testId="yes-section">
        {unread ? <p className={WARN} data-testid="yes-not-known">Not known: whether this customer&apos;s contract allows it.</p>
          : yes === null ? <p className="text-[14px] font-semibold text-foreground" data-testid="allowed" data-allowed="false">No. <span className="font-normal">No contract of this customer allows it. That is how every customer begins.</span></p>
            : <p className="text-[14px] leading-relaxed text-foreground" data-testid="allowed" data-allowed="true"><span className="font-semibold">Yes, by contract {text(yes.contract) ?? "of a number that was not said"}.</span> Written down by {text(yes.by) ?? "a person whose name is not on record"} on <Moment iso={text(yes.at)} />.{from !== null && <> Its tries count from <Moment iso={from} />.</>}</p>}
        {admin && !unread && (yes === null ? (
          <form onSubmit={allow} className="flex max-w-xl flex-col gap-2 sm:flex-row sm:items-end" data-testid="allow-form">
            <div className="min-w-0 flex-1"><Labelled label="The contract that says yes, by its number"><input className={FIELD} value={contract} maxLength={64} onChange={(event) => setContract(event.target.value)} /></Labelled></div>
            <button type="submit" className={BUTTON} disabled={steps.busy || contract.trim() === ""} data-testid="button-allow">{steps.pending === "allow" ? "Sending…" : "Allow it"}</button>
          </form>
        ) : (
          <OnDemand label="how to take the yes back" testId="take-back" open={open} onToggle={setOpen}>{() => (
            <div className="space-y-2"><p className="text-[14px] font-semibold text-foreground" data-testid="before-take-back">Nothing is learned for any customer until the month ends.</p>
              <button type="button" className={BUTTON} disabled={steps.busy} onClick={() => steps.take("take-back", {})} data-testid="button-take-back">{steps.pending === "take-back" ? "Taking it back…" : "Take back"}</button></div>
          )}</OnDemand>
        ))}
        {!unread && <p className={NOTE} data-testid="every-system">This holds for every system of this customer at once{admin ? "." : ". An administrator writes it down or takes it back."}</p>}
      </Section>
      <Section title="This system's own tries" testId="own-section">
        <p className={NOTE}>These counts are exact. They are of this system alone, and nobody who is not given it reads them.</p>
        {own === null ? <p className={WARN}>Not known: this system&apos;s own tries were not served.</p> : own.length === 0 ? <p className="text-[13px] text-foreground" data-testid="own-none">No answered try of this system is on record yet.</p> : (
          <ul className="divide-y divide-border/60" data-testid="own">{own.map((one, i) => {
            const tries = typeof one.tries === "number" ? one.tries : null, out = typeof one.borne_out === "number" ? one.borne_out : null;
            return <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2 text-[13px]"><span className="min-w-0 text-foreground">{sentence(`${kindWords(lists, one.kind)}, ${placeWords(lists, one.place)}: ${nameWords(lists, one.name)}`)}</span>
              <span className="font-mono text-foreground">{tries === null || out === null ? "not known" : `bore out in ${out} of ${tries} ${tries === 1 ? "try" : "tries"}`}</span></li>;
          })}</ul>
        )}
        {says !== null && <p className={NOTE}>{sentence(says)}</p>}
      </Section>
    </>
  );
}

/** How one place changed, in words; the arrow only repeats them. */
function Moved({ one, at }: { one: Placed; at: number }) {
  if (!one.moved) return null;
  const Arrow = one.from > at ? ArrowUp : ArrowDown;
  return (
    <span className="block text-[12px] leading-relaxed text-muted-foreground" data-testid="moved"><Arrow className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />{one.from > at ? "up" : "down"} from place {one.from}. {one.lesson === null ? "It has no lesson and moved because another did." : <>Because of this lesson: {text(one.lesson.says) ?? "which one could not be read"}.</>}</span>
  );
}

/** One order beside the shipped one. The press changes what stands on this page, and nothing else. */
export function Order({ title, value, lists }: { title: string; value: unknown; lists: Lists }) {
  const [back, setBack] = useState(false), id = useId(), order = orderOf(value);
  if (order === null) return <div className="space-y-1"><h3 className="text-[14px] font-semibold text-foreground">{title}</h3><p className={WARN}>Not known: the two orders could not be read as one and the same list.</p></div>;
  const first = back ? order.shipped.map((name, i): Placed => ({ name, from: i + 1, moved: false, lesson: null })) : order.proposed;
  return (
    <div className="space-y-3" data-testid="order" data-shows={back ? "shipped" : "proposed"}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[14px] font-semibold text-foreground">{title}</h3>
        {order.moved && <button type="button" className={BUTTON} aria-controls={id} onClick={() => setBack(!back)} data-testid="button-shipped">{back ? "Show the proposed order again" : "Put the shipped order in its place"}</button>}</div>
      <div className={order.moved && !back ? "grid gap-5 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]" : ""}>
        <div id={id} className="space-y-1.5"><p className="text-[12px] text-muted-foreground" aria-live="polite">{back ? "The shipped order, in its place" : order.moved ? "Proposed" : "Proposed, and the same as the shipped order"}</p>
          <ol className="space-y-1.5">{first.map((one, i) => <li key={one.name} className="grid grid-cols-[1.75rem_minmax(0,1fr)] text-[13px] leading-relaxed text-foreground"><span className="font-mono text-muted-foreground">{i + 1}</span><span><span className={one.moved ? "font-semibold" : ""}>{nameWords(lists, one.name)}</span><Moved one={one} at={i + 1} /></span></li>)}</ol></div>
        {order.moved && !back && <div className="space-y-1.5 md:border-l md:border-border/60 md:pl-5" data-testid="beside"><p className="text-[12px] text-muted-foreground">Shipped</p>
          <ol className="space-y-1.5">{order.shipped.map((name, i) => <li key={name} className="grid grid-cols-[1.75rem_minmax(0,1fr)] text-[13px] leading-relaxed text-muted-foreground"><span className="font-mono">{i + 1}</span><span>{nameWords(lists, name)}</span></li>)}</ol></div>}
      </div>
    </div>
  );
}

export type Chosen = { kind: string; place: string };
export function Orders({ answer, instead, chosen, choose, lists }: { answer: Doc | null; instead: ReactNode; chosen: Chosen; choose: (chosen: Chosen) => void; lists: Lists }) {
  const options = (words: Doc | null, now: string) => Array.from(new Set([...Object.keys(words ?? {}), now, "not_known"]));
  const says = text(answer?.says), why = text(answer?.why_nothing_learned), key = `${chosen.kind} ${chosen.place}`;
  return (
    <Section title="The proposed order, beside the shipped one" testId="orders-section">
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <Labelled label="The weak spot"><select className={FIELD} value={chosen.kind} onChange={(event) => choose({ ...chosen, kind: event.target.value })} data-testid="choose-kind">{options(lists.kinds, chosen.kind).map((word) => <option key={word} value={word}>{kindWords(lists, word)}</option>)}</select></Labelled>
        <Labelled label="Where"><select className={FIELD} value={chosen.place} onChange={(event) => choose({ ...chosen, place: event.target.value })} data-testid="choose-place">{options(lists.places, chosen.place).map((word) => <option key={word} value={word}>{placeWords(lists, word)}</option>)}</select></Labelled>
      </div>
      {answer === null ? instead : (
        <>
          {why !== null && <p className="text-[13px] text-foreground" data-testid="order-why-none">{sentence(why)}</p>}
          <div className="space-y-6"><Order key={`${key} checks`} title="Which check comes first" value={answer.checks} lists={lists} /><Order key={`${key} repairs`} title="Which repair comes first" value={answer.repair_classes} lists={lists} /></div>
          <p className={NOTE} data-testid="the-rule">A check or a repair without a lesson stands where one would that bore out in half of its tries. So one below about 3 of 5 goes behind what nobody has tried: a repair that failed more often than it held is not proposed first.</p>
          <p className="text-[13px] leading-relaxed text-foreground" data-testid="starts-nothing">Neither order starts anything. {says !== null && sentence(says)}{[answer.checks, answer.repair_classes].some((one) => orderOf(one)?.moved === true) && " The press changes what stands on this page, and nothing is written down."}</p>
        </>
      )}
    </Section>
  );
}
