/**
 * What new evidence says about a figure somebody stated: the figure, the evidence alone and both
 * together on one scale, and what the statement weighs. A contradiction is said before any figure.
 * Nothing changes by itself: a person takes a proposal over or leaves it, says why, and it goes with
 * the digest of what was read. Taking it gives the entry for a new version, which a person writes.
 */
import { useState } from "react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { along, dayInWords, figureWords, percent, units, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, NOTE, WARN, counted, useForms, type FormWrite } from "@/components/records/parts";
import { cn } from "@/lib/utils";
import { Form, useFields } from "./forms";
import { Known, Notes, PageLink, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const KIND: Record<string, { asks: string; unit: string }> = {
  how_often: { asks: "How often does it come?", unit: "times a year" }, attempts: { asks: "How often does somebody try?", unit: "tries a year" },
  gets_through: { asks: "How many tries get through?", unit: "" }, how_long: { asks: "How long does it last?", unit: "hours" },
};
const SOURCE: Record<string, string> = { EXPERT_ESTIMATE: "a person's estimate", CUSTOMER_PROVIDED: "your own records", INDUSTRY_BENCHMARK: "a published study", TECHNICALLY_OBSERVED: "a measurement" };
interface Asked { from?: string; to?: string; because?: string; earlier_because?: string }

/** A figure of a proposal as a person reads it: a share in percent, anything else as it was served. */
const said = (kind: string, value: unknown) => (kind === "gets_through" ? percent(value) : text(value));

/** Three ranges on one scale. A place is worked out in whole numbers; the figures beside it are as served. */
function Ranges({ proposal, kind }: { proposal: Doc; kind: string }) {
  const rows = [["stated", "Your figure"], ["evidence_alone", "The evidence alone"], ["together", "Both together"]].map(([key, words]) => ({ key, words, held: obj(proposal[key]) }));
  const zero = BigInt(0), high = rows.flatMap(({ held }) => [held?.high, held?.base]).map(units).reduce<bigint>((top, one) => (one !== null && one > top ? one : top), zero), place = (value: unknown) => { const one = units(value); return one === null || one < zero ? null : along(one, high); };
  const unit = KIND[kind]?.unit ?? "";
  return (
    <ul className="space-y-3" aria-label="The three figures, each with its range" data-testid="ranges">
      {rows.map(({ key, words, held }) => {
        const low = place(held?.low), base = place(held?.base), top = place(held?.high), both = key === "together";
        return (
          <li key={key} className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[11rem_minmax(0,1fr)_16rem] sm:items-center" data-testid={`range-${key}`}>
            <span className={cn("text-[13px] text-foreground", both && "font-semibold")}>{words}</span>
            <span className="relative order-3 mx-1.5 block h-4 sm:order-none" aria-hidden="true">
              <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
              {low !== null && top !== null && <span className={cn("absolute top-1/2 h-1 -translate-y-1/2 rounded", both ? "bg-[hsl(var(--chart-4))]" : "bg-muted-foreground/60")} style={{ left: `${low}%`, width: `max(${top - low}%, 2px)` }} />}
              {base !== null && <span className={cn("absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card", both ? "bg-[hsl(var(--chart-4))]" : "bg-foreground")} style={{ left: `${base}%` }} />}
            </span>
            <span className={cn("text-[13px] text-foreground sm:text-right", both && "font-semibold")}>{held === null ? <span className="font-normal text-muted-foreground">{both ? "nothing can be put together" : "nothing on record"}</span> : <>{said(kind, held.base) ?? "not known"} {unit}<span className="block text-[12px] font-normal text-muted-foreground">from {said(kind, held.low) ?? "not known"} to {said(kind, held.high) ?? "not known"}</span></>}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Decide({ proposal, asked, write }: { proposal: Doc; asked: Asked; write: FormWrite }) {
  const { form, problem, setProblem, input } = useFields({ because: "" }, write.pending), can = obj(proposal.entry) !== null;
  const send = (choice: "taken" | "left") => {
    if (form.because.trim() === "") return setProblem("Say why. Nobody takes a figure over, or leaves it, without a reason.");
    write.send({ figure: text(proposal.figure), choice, because: form.because.trim(), digest: text(proposal.digest), ...(asked.from === undefined ? {} : { from: asked.from }), ...(asked.to === undefined ? {} : { to: asked.to }), ...(asked.because === undefined ? {} : { watched_because: asked.because }), ...(asked.earlier_because === undefined ? {} : { earlier_because: asked.earlier_because }) });
  };
  return (
    <Form write={write} problem={problem} onSend={() => send("left")} button="Keep my figure" testId="learning-form">
      <p className={NOTE}>A person decides this, with a reason. Taking it over gives you the entry for a new version of the scenario. No figure changes until somebody writes that version.</p>
      {input("because", "Why you take it over, or why you keep yours")}
      {can ? <button type="button" className={BUTTON} disabled={write.busy} onClick={() => send("taken")} data-testid="button-take">Take the two together</button> : <p className={NOTE}>Nothing can be taken over here: there is no figure of both together.</p>}
    </Form>
  );
}

function Proposal({ proposal, asked, write, open, toggle }: { proposal: Doc; asked: Asked; write: FormWrite; open: boolean; toggle: (now: boolean) => void }) {
  const kind = text(proposal.kind) ?? "", first = list(proposal.says_first).map(text).filter((one): one is string => one !== null), contradicts = obj(proposal.contradiction) !== null, decided = obj(proposal.decided), window = obj(proposal.window), pieces = rowsOf(proposal.pieces).length, left = rowsOf(proposal.left_out);
  return (
    <Panel title={KIND[kind]?.asks ?? "A figure of this scenario"} id={`learn-${text(proposal.figure) ?? "one"}`} says={<>The figure “{figureWords(proposal.figure)}”. Yours is {SOURCE[text(inside(proposal, "stated", "source_type")) ?? ""] ?? "a figure of a kind not known"}, stated for {dayInWords(inside(proposal, "stated", "stated_for")) ?? "a day that is not known"}: <Known value={text(inside(proposal, "stated", "rests_on"))} />.</>}>
      {first.length > 0 && <div role={contradicts ? "alert" : undefined} className={cn("space-y-1 rounded-lg border-2 p-3", contradicts ? "border-sev-high/50 bg-sev-high/10" : "border-border")} data-testid="says-first">{contradicts && <Chip tone="critical">a contradiction</Chip>}{first.map((one) => <p key={one} className="text-[15px] font-medium leading-relaxed text-foreground">{one}</p>)}</div>}
      <Ranges proposal={proposal} kind={kind} />
      <p className={TEXT} data-testid="evidence"><Known value={text(inside(proposal, "evidence_alone", "says"))} absent="No evidence is on record for these days." /></p>
      <p className={TEXT} data-testid="weighs"><strong>What your estimate weighs.</strong> <Known value={text(inside(proposal, "weight", "says"))} absent="It is not known here, so nothing is put together." /></p>
      <p className={NOTE}>Looked at: {dayInWords(window?.from) ?? "a day not known"} to {dayInWords(window?.to) ?? "a day not known"}, {counted(pieces, "piece")} of evidence{left.length > 0 ? `, and ${counted(left.length, "piece", "pieces")} left out` : ""}.</p>
      <Notes of={[...list(proposal.notes).map(text), ...left.map((one) => `left out: ${text(one.why) ?? "why is not known"}`)]} />
      {decided !== null && <p className={TEXT} data-testid="decided">{text(decided.by) ?? "Somebody"} {decided.choice === "taken" ? "took it over" : "kept the figure as it was"} on {dayInWords(decided.at) ?? "a day not known"}: “<Known value={text(decided.because)} />”.{decided.evidence_is_the_same === false && <strong> The evidence is another by now.</strong>}</p>}
      <OnDemand label="the decision" testId="decide" open={open} onToggle={toggle}>{() => <Decide proposal={proposal} asked={asked} write={write} />}</OnDemand>
      <OnDemand label="what this does not say" testId="does-not-say">{() => <Notes of={list(proposal.does_not_say).map(text)} />}</OnDemand>
    </Panel>
  );
}

function Days({ ask, asked }: { ask: (asked: Asked) => void; asked: Asked }) {
  const { form, problem, setProblem, input } = useFields({ from: asked.from ?? "", to: asked.to ?? "", because: asked.because ?? "", earlier: asked.earlier_because ?? "" }, false);
  const send = () => {
    if (form.from !== "" && form.to !== "" && form.from > form.to) return setProblem("The first day comes before the last.");
    if ((form.from !== "" || form.to !== "") && form.because.trim() === "") return setProblem("Say how you know that every incident of these days is in the ledger.");
    ask({ ...(form.from === "" ? {} : { from: form.from }), ...(form.to === "" ? {} : { to: form.to }), ...(form.because.trim() === "" ? {} : { because: form.because.trim() }), ...(form.earlier.trim() === "" ? {} : { earlier_because: form.earlier.trim() }) });
  };
  return (
    <Form write={{ pending: false, busy: false, said: null, send }} problem={problem} onSend={send} button="Read these days" testId="days-form">
      <div className="grid gap-2 md:grid-cols-2">{input("from", "From", { type: "date" })}{input("to", "To", { type: "date" })}{input("because", "How you know that no incident of these days is missing")}{input("earlier", "Only for days before your figure: why it did not know of them")}</div>
    </Form>
  );
}

export default function Learning({ at }: { at: At }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/learning`;
  const [asked, ask] = useState<Asked>({});
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/learning`, { from: asked.from, to: asked.to, because: asked.because, earlier_because: asked.earlier_because }], "what the evidence says of these figures", { enabled: at.scenario !== null });
  const differs = "Nothing was recorded: the evidence is not what you read any more. It is being read again.";
  const forms = useForms({ what: "this decision", recorded: "Your decision is recorded. No figure changed. What was taken over stands below as the entry for a new version.", feeds: url, refused: { learning_differs: differs, learning_not_in_force: "Nothing was recorded: a newer version of this scenario is in force. Open that one." }, changed: ["learning_differs"] });
  const proposals = rowsOf(read.doc?.proposals), against = proposals.filter((one) => obj(one.contradiction) !== null).length, entries = rowsOf(read.doc?.decisions).filter((one) => one.choice === "taken" && obj(one.entry_for_a_new_version) !== null);
  return (
    <>
      <Panel title="Do your figures still fit what happened?" id="learning" says="A figure somebody estimated, held against what has been recorded since. It is a proposal: nothing changes by itself.">
        {forms.became}
        {read.doc !== null ? proposals.length === 0 ? <p className={TEXT} data-testid="no-proposal">Nothing on record speaks of a figure of this scenario, so whether they still fit is not known.</p>
            : <p className="text-lg font-semibold text-foreground" data-testid="fits">{against === 0 ? "The evidence contradicts none of the figures it speaks of." : `The evidence contradicts ${against} of the ${counted(proposals.length, "figure")} it speaks of.`}</p>
          : read.refused === "learning_not_in_force" ? <p className={TEXT} data-testid="not-in-force">A newer version of this scenario is in force. Choose that one above: only its figures can learn.</p> : read.instead}
        {(read.doc !== null || read.refused !== null) && <OnDemand label="other days to look at" testId="days">{() => <Days ask={ask} asked={asked} />}</OnDemand>}
      </Panel>
      {proposals.map((one, index) => { const key = `decide ${text(one.figure)}`; return <Proposal key={text(one.figure) ?? index} proposal={one} asked={asked} open={forms.open === key} toggle={forms.toggle(key)} write={forms.form(key, url)} />; })}
      {read.doc !== null && (
        <Panel title="Entries for a new version" id="entries">
          {entries.length === 0 ? <p className={TEXT}>Nothing was taken over yet.</p> : (
            <Table testId="entries-table" caption="What somebody took over. It counts nowhere until a person writes it into a new version of the scenario." columns={["Figure", "Low", "Most likely", "High", "Its evidence", "Taken over by"]}
              rows={entries.map((one, index) => { const entry = obj(one.entry_for_a_new_version); return { key: text(one.uuid) ?? String(index), cells: [figureWords(one.figure), text(entry?.low) ?? "not known", text(entry?.base) ?? "not known", text(entry?.high) ?? "not known", <span key="e" className="break-all font-mono text-[12px]">{text(entry?.evidence_ref) ?? "not known"}</span>, <>{text(one.by) ?? "not known"}, {dayInWords(one.at) ?? "day not known"}{one.verified !== true && <span className={cn(WARN, "block")}>it no longer matches its own digest</span>}</>] }; })} />
          )}
          {text(read.doc.not_learned) !== null && <p className={NOTE}>{text(read.doc.not_learned)!.replace(/^./, (letter) => letter.toUpperCase())}.</p>}
          <PageLink view="checks" at={at}>Go to the ledger of real losses</PageLink>
        </Panel>
      )}
    </>
  );
}
