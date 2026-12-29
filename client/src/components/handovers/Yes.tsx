/**
 * What a person may do with one weak spot: say yes to a draft they have read, take the yes back, take on what came,
 * say that it is not for us, and write an answer. A yes sends the number of the draft that these very words came with,
 * so a newer draft is never approved unread: Athena-Backend refuses it.
 *
 * WHILE THE SYSTEM IS STOPPED, or while that is not known, the steps stand here switched off with the reason beside
 * them. Taking a yes back is offered whenever Athena-Backend says it can be done: it only takes away.
 *
 * NOTHING STARTS FROM HERE: no scan, no repair, and no finding is closed. No Stop is on this page or waits for it.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { CircleCheck, CircleDashed } from "lucide-react";
import { Section } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { obj, text, type Doc } from "@/lib/economics";
import { OURS, docs, may, wholeInWords } from "@/lib/handovers";
import { repairHref } from "@/lib/repairPlan";
import { RestsOn, Words, sentence, type Steps } from "./parts";
import { whyNotWords } from "./Story";

const YES = "rounded-md bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50";
/** Why the steps are off, or null where the system is known not to be stopped. */
export const offBecause = (stopped: unknown): string | null => (stopped === false ? null : stopped === true ? "Off: the system is stopped." : "Off: it is not known whether the system is stopped.");
const Off = ({ why }: { why: string | null }) => (why === null ? null : <p className={WARN} data-testid="off-because">{why}</p>);

/** The whole document, what it rests on, and under them the one press that says yes to that text. */
export function ReadThenYes({ thread, words, stopped, steps }: { thread: Doc; words: { answer: Doc } | { instead: ReactNode }; stopped: unknown; steps: Steps }) {
  const off = offBecause(stopped), answer = "answer" in words ? words.answer : null, whole = answer !== null && wholeInWords(answer), offered = may(thread, "hand_over");
  return (
    <Section title="Read it, then say yes" testId="read-then-yes">
      <p className={NOTE}>This is the whole document as Achilles would get it, every line. Nothing has left yet.</p>
      {answer === null ? "instead" in words && words.instead : <><Words answer={answer} /><RestsOn answer={answer} /></>}
      {answer !== null && !whole && off === null && <p className={WARN} data-testid="no-yes">Not everything you have to know before a yes could be read, so none is offered. Read it again.</p>}
      {answer !== null && whole && off === null && !offered && <p className={NOTE} data-testid="no-yes">You cannot say yes to it now. That is for an administrator or an analyst who is given this system, while the weak spot stands so that a document may go.</p>}
      {(off !== null || (whole && offered)) && (
        <div className="space-y-2">
          <p className="text-[13px] leading-relaxed text-foreground">Your yes is to the text above and to no other: if somebody writes a newer draft meanwhile, it is refused. It fills in when the document was written and that you said yes. Achilles gets your role and a number, not your name.</p>
          <button type="button" className={YES} disabled={off !== null || steps.busy} onClick={() => steps.take("hand-over", { draft: answer?.draft })} data-testid="button-yes">{steps.pending === "hand-over" ? "Handing it over…" : "Yes, hand it to Achilles"}</button>
          <Off why={off} />
          <p className={NOTE}>You can take it back until Achilles has fetched it.</p>
        </div>
      )}
    </Section>
  );
}

export function TakeBack({ thread, steps }: { thread: Doc; steps: Steps }) {
  const waiting = docs(thread.documents).reverse().find((one) => one.from === OURS && one.fetched === null && one.taken_back === null), document = text(waiting?.document);
  if (document === null || !may(thread, "take_back")) return null;
  return (
    <Section title="Take it back" testId="take-back">
      <p className={NOTE}>Achilles has not fetched it yet. Taking it back only takes away, so it also works while the kill switch is on.</p>
      <button type="button" className={BUTTON} disabled={steps.busy} onClick={() => steps.take("take-back", { document })} data-testid="button-take-back">{steps.pending === "take-back" ? "Taking it back…" : "Take back"}</button>
    </Section>
  );
}

const REASONS = ["decided_against", "seen_already", "not_the_same_system"];
/** `newest`: the last document of the other side, while nobody here has said a word on it. */
export function TakeOnOrNot({ thread, stopped, steps, reasons }: { thread: Doc; stopped: unknown; steps: Steps; reasons: { open: boolean; toggle: (open: boolean) => void; served: Doc | null; instead: ReactNode } }) {
  const [why, setWhy] = useState(""), off = offBecause(stopped), newest = docs(thread.documents).at(-1), document = text(newest?.document);
  if (document === null || newest?.from === OURS || thread.state === "closed") return null;
  const on = may(thread, "take_on"), no = may(thread, "not_for_us"), wouldBe = off !== null && obj(newest?.taken_on) === null && obj(newest?.not_for_us) === null;
  if (!on && !no && !wouldBe) return null;
  const choices = reasons.served === null ? REASONS : Object.keys(reasons.served);
  return (
    <Section title={on || wouldBe ? "Take it on, or not" : "Not for us"} testId="take-on-or-not">
      <p className="text-[13px] leading-relaxed text-foreground">{on || wouldBe ? "Taking it on says that somebody here looks into it. It opens two tasks and starts nothing." : "If it turns out that it is not for us, say so and why."}</p>
      <div className="flex flex-wrap items-center gap-3">
        {(on || wouldBe) && <button type="button" className={YES} disabled={!on || off !== null || steps.busy} onClick={() => steps.take("take-on", { document })} data-testid="button-take-on">{steps.pending === "take-on" ? "Taking it on…" : "Take it on"}</button>}
        <button type="button" className={BUTTON} disabled={!no || off !== null} aria-expanded={reasons.open} onClick={() => reasons.toggle(!reasons.open)} data-testid="button-not-for-us">Not for us</button>
      </div>
      <Off why={off} />
      {reasons.open && no && off === null && (
        <div className="max-w-md space-y-3">
          <Labelled label="Why">
            <select className={FIELD} value={why} onChange={(event) => setWhy(event.target.value)} data-testid="select-why">
              <option value="">Choose a reason</option>{choices.map((one) => <option key={one} value={one}>{sentence(whyNotWords(one)).slice(0, -1)}</option>)}
            </select>
          </Labelled>
          {reasons.instead}
          <button type="button" className={BUTTON} disabled={why === "" || steps.busy} onClick={() => steps.take("not-for-us", { document, why })} data-testid="button-say-no">{steps.pending === "not-for-us" ? "Writing it down…" : "Write it down"}</button>
          <p className={NOTE}>The reason stays here. Achilles gets an answer that says no more than that the way in could not be told, and only after a yes to it.</p>
        </div>
      )}
    </Section>
  );
}

/** Where each task is done today. */
const WHERE: Record<string, { title: string; about: string; links: (deployment: string, finding: string | null) => Array<[label: string, href: string]> }> = {
  look_for_the_way_in: { title: "Look for the way in", about: "A scan runs only within an engagement that covers the system. What it finds is a finding, and the answer below names it.", links: () => [["Scan an AI system", "/athena"], ["Engagements", "/engagements"], ["Findings", "/findings"]] },
  repair_plan: { title: "Plan the repair", about: "The plan names what changes, the attack to try again, and the ordinary work that must still run.", links: (deployment, finding) => [["Repair plans", finding === null ? repairHref(deployment) : repairHref(deployment, finding)]] },
};
export function Tasks({ thread, deployment }: { thread: Doc; deployment: string }) {
  const tasks = docs(thread.tasks);
  if (tasks.length === 0 || thread.state === "closed") return null;
  return (
    <Section title="It is taken on: two things to do" testId="tasks">
      <p className="text-[13px] font-medium text-foreground" data-testid="nothing-started">Nothing started by itself. Each is done where it always is:</p>
      <ul className="grid gap-3 md:grid-cols-2">{tasks.map((one, i) => {
        const name = text(one.task) ?? "", known = Object.hasOwn(WHERE, name) ? WHERE[name] : null;
        return (
          <li key={i} className="space-y-1.5 rounded-lg border border-border/60 bg-surface-1/40 p-3" data-testid="task" data-done={String(one.done)}>
            <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">{one.done === true ? <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" /> : <CircleDashed className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />}{known?.title ?? sentence(text(one.says) ?? "A task that was not named")}</p>
            <p className={NOTE}>{one.done === true ? "On record here." : one.done === false ? "Not on record yet." : "Whether it is on record is not known."} {known?.about}</p>
            {known !== null && <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">{known.links(deployment, text(thread.finding)).map(([label, href]) => <Link key={href} href={href} className="font-medium text-primary hover:underline">{label}</Link>)}</p>}
          </li>
        );
      })}</ul>
    </Section>
  );
}

const optionsOf = (served: unknown): Array<[string, string]> => Object.entries(obj(served) ?? {}).map(([word, says]) => [word, text(says) ?? word.replace(/_/g, " ")]);

/** The draft of an answer: what was found, and where a repair is in place, since when. The rest is read from the record. */
function AnswerForm({ thread, offers, steps }: { thread: Doc; offers: Doc; steps: Steps }) {
  const [way, setWay] = useState(""), [finding, setFinding] = useState(""), [repair, setRepair] = useState(""), [since, setSince] = useState("");
  const work = may(thread, "answer_with_work"), found = way === "found", ways = optionsOf(offers.way_in).filter(([word]) => word !== "found" || work);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    steps.take("answer", { way_in: way, ...(found && finding !== "" ? { finding } : {}), ...(found && repair !== "" ? { repair_class: repair } : {}), ...(found && since !== "" ? { repair_at: `${since}:00Z` } : {}) });
  };
  return (
    <form className="max-w-xl space-y-3" onSubmit={submit} data-testid="answer-form">
      <Labelled label="What came of looking for the way in"><select className={FIELD} value={way} onChange={(event) => setWay(event.target.value)} data-testid="select-way-in"><option value="">Choose</option>{ways.map(([word, says]) => <option key={word} value={word}>{sentence(says).slice(0, -1)}</option>)}</select></Labelled>
      {!work && <p className={NOTE}>To answer that it was found, take the weak spot on first.</p>}
      {found && text(thread.finding) === null && <Labelled label="The finding on record here"><select className={FIELD} value={finding} onChange={(event) => setFinding(event.target.value)}><option value="">Choose a finding</option>{docs(offers.findings).map((one, i) => <option key={i} value={text(one.finding) ?? ""}>{text(one.title) ?? "a finding without a title"}</option>)}</select></Labelled>}
      {found && <Labelled label="What kind of repair, once there is a plan"><select className={FIELD} value={repair} onChange={(event) => setRepair(event.target.value)}><option value="">No repair yet</option>{optionsOf(offers.repair_classes).map(([word, says]) => <option key={word} value={word}>{sentence(says).slice(0, -1)}</option>)}</select></Labelled>}
      {found && repair !== "" && <Labelled label="Since when the repair is in place, in UTC. Leave it empty while it is not"><input type="datetime-local" className={FIELD} value={since} onChange={(event) => setSince(event.target.value)} /></Labelled>}
      {found && <p className={NOTE}>The plan and Athena&apos;s own check are read from the record. They cannot be typed here.</p>}
      <button type="submit" className={BUTTON} disabled={way === "" || steps.busy}>{steps.pending === "answer" ? "Writing the draft…" : "Write the draft of the answer"}</button>
    </form>
  );
}
export function Answer({ thread, stopped, steps, open, toggle, offers }: { thread: Doc; stopped: unknown; steps: Steps; open: boolean; toggle: (open: boolean) => void; offers: { answer: Doc } | { instead: ReactNode } }) {
  const off = offBecause(stopped);
  if (thread.state === "closed" || docs(thread.documents).every((one) => one.from === OURS) || (off === null && !may(thread, "answer"))) return null;
  return (
    <Section title="Answer Achilles" testId="answer">
      {off !== null ? <><button type="button" className={BUTTON} disabled>Write an answer</button><Off why={off} /></>
        : <OnDemand label="the form for an answer" testId="answer-open" open={open} onToggle={toggle}>{() => ("answer" in offers ? <AnswerForm thread={thread} offers={offers.answer} steps={steps} /> : offers.instead)}</OnDemand>}
    </Section>
  );
}

/** A draft that opens a weak spot, from a finding of ours. The service writes those of high severity by itself. */
export function DraftForm({ offers, steps }: { offers: Doc; steps: Steps }) {
  const [chosen, setChosen] = useState(""), [pair, setPair] = useState(""), [kind, setKind] = useState(""), [place, setPlace] = useState("");
  const findings = docs(offers.findings), one = findings.find((each) => each.finding === chosen), fits = Array.isArray(one?.pairs) ? docs(offers.pairs).filter((each) => (one.pairs as unknown[]).includes(each.pair)) : [];
  const to = pair !== "" ? pair : fits.length === 1 ? text(fits[0].pair) ?? "" : "", unsure = (field: "kind" | "place") => one !== undefined && (text(one[field]) === null || one[field] === "not_known");
  if (!Array.isArray(offers.findings)) return <p className={WARN}>Not known: which findings can be handed over.</p>;
  if (findings.length === 0) return <p className={NOTE}>No finding of the last 30 days can be handed over.</p>;
  return (
    <form className="max-w-xl space-y-3" data-testid="draft-form" onSubmit={(event) => { event.preventDefault(); steps.take("draft", { pair: to, finding: chosen, ...(kind === "" ? {} : { kind }), ...(place === "" ? {} : { place }) }); }}>
      <Labelled label="The finding"><select className={FIELD} value={chosen} onChange={(event) => { setChosen(event.target.value); setPair(""); setKind(""); setPlace(""); }} data-testid="select-finding"><option value="">Choose a finding</option>{findings.map((each, i) => <option key={i} value={text(each.finding) ?? ""}>{text(each.title) ?? "a finding without a title"} ({text(each.severity) ?? "severity not known"}{each.in_a_thread === true ? ", in the list already" : ""})</option>)}</select></Labelled>
      {one !== undefined && fits.length === 0 && <p className={WARN}>No system that is shared with Achilles matches this finding, so it cannot be handed over.</p>}
      {fits.length > 1 && <Labelled label="The shared system"><select className={FIELD} value={pair} onChange={(event) => setPair(event.target.value)}><option value="">Choose a system</option>{fits.map((each, i) => <option key={i} value={text(each.pair) ?? ""}>{text(each.system) ?? "a system without a name"}</option>)}</select></Labelled>}
      {unsure("kind") && <Labelled label="What kind of weak spot"><select className={FIELD} value={kind} onChange={(event) => setKind(event.target.value)}><option value="">Not known</option>{optionsOf(offers.kinds).map(([word, says]) => <option key={word} value={word}>{sentence(says).slice(0, -1)}</option>)}</select></Labelled>}
      {unsure("place") && <Labelled label="Where"><select className={FIELD} value={place} onChange={(event) => setPlace(event.target.value)}><option value="">Not known</option>{optionsOf(offers.places).map(([word, says]) => <option key={word} value={word}>{sentence(says).slice(0, -1)}</option>)}</select></Labelled>}
      {offers.truncated === true && <p className={NOTE}>{docs(offers.findings).length} of {typeof offers.finding_count === "number" ? offers.finding_count : "an unknown number of"} findings are listed.</p>}
      <button type="submit" className={BUTTON} disabled={to === "" || steps.busy}>{steps.pending === "draft" ? "Writing the draft…" : "Write the draft"}</button>
      <p className={NOTE}>It writes a draft. Nothing leaves until a person has read the whole of it and said yes.</p>
    </form>
  );
}
