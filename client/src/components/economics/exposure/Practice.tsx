/**
 * Ten questions of general knowledge, to practise honest ranges before one's own figures are asked
 * (athena-backend assurance/economics/engine/practice.py). The service serves a result to the person
 * who made it and to nobody else, whatever their role; this console keeps no line of it, and the
 * page says so before the first question. It is about no system and changes no figure.
 */
import { useState } from "react";
import { obj, text, type Doc } from "@/lib/economics";
import { dayInWords, grouped, type At } from "@/lib/exposure";
import { IN_DIGITS, order } from "@/lib/firstAnswer";
import { useRecordWrite, WhatBecame } from "@/components/authority/recordWrite";
import { OnDemand } from "@/components/authority/history";
import { FIELD, Labelled, NOTE } from "@/components/records/parts";
import { Form } from "./forms";
import { Known, PageLink, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

type Ends = Record<string, { low: string; high: string }>;
const NONE = { low: "", high: "" };

function Ten({ questions, how, write }: { questions: Doc[]; how: string | null; write: Parameters<typeof Form>[0]["write"] }) {
  const [ends, setEnds] = useState<Ends>({}), [problem, setProblem] = useState<string | null>(null);
  const put = (id: string, part: Partial<Ends[string]>) => { setEnds((held) => ({ ...held, [id]: { ...NONE, ...held[id], ...part } })); setProblem(null); };
  const send = () => {
    for (let index = 0; index < questions.length; index += 1) {
      const one = questions[index];
      const held = ends[text(one.id) ?? ""] ?? NONE, low = order(held.low), high = order(held.high);
      if (low === null || high === null) return setProblem(`Question ${index + 1} needs a low and a high end. ${IN_DIGITS}`);
      if (high < low) return setProblem(`Question ${index + 1}: the high end is below the low end.`);
    }
    write.send(Object.fromEntries(questions.map((one) => { const id = text(one.id)!; return [id, { low: ends[id].low.trim(), high: ends[id].high.trim() }]; })));
  };
  return (
    <Form write={write} problem={problem} onSend={send} button="See how many held the truth" testId="practice-form">
      <p className={TEXT}><Known value={how} absent="How to answer was not said." /></p>
      <ol className="grid gap-4 lg:grid-cols-2">{questions.map((one, index) => { const id = text(one.id) ?? String(index), held = ends[id] ?? NONE; return (
        <li key={id}>
          <fieldset className="space-y-2" data-testid="practice-question"><legend className="mb-1 text-[14px] font-medium text-foreground">{index + 1}. <Known value={text(one.asks)} /> <span className="font-normal text-muted-foreground">In {text(one.unit) ?? "a unit that was not said"}.</span></legend>
            <div className="grid grid-cols-2 gap-2">{(["low", "high"] as const).map((end) => (
              <Labelled key={end} label={end === "low" ? "Low end" : "High end"}><input className={FIELD} inputMode="decimal" autoComplete="off" maxLength={31} value={held[end]} disabled={write.pending} onChange={(event) => put(id, { [end]: event.target.value })} data-testid={`${end}-${id}`} /></Labelled>
            ))}</div>
          </fieldset>
        </li>
      ); })}</ol>
    </Form>
  );
}

function Result({ result }: { result: Doc }) {
  const plain = (value: unknown) => { const said = text(value); return said === null ? "not known" : grouped(said); };
  return (
    <div className="space-y-3" data-testid="practice-result">
      <p className="text-lg font-semibold text-foreground"><Known value={text(result.says)} /></p>
      <Table testId="practice-table" caption="Your ranges beside the truth." columns={["Question", "Your range", "The truth", "Held", "Source"]}
        rows={rowsOf(result.lines).map((one) => ({ key: text(one.id) ?? "", mark: one.held !== true, cells: [<Known key="q" value={text(one.asks)} />, <span key="r" className="tabular-nums">{plain(one.low)} to {plain(one.high)}</span>, <span key="t" className="tabular-nums">{plain(one.truth)} <span className="text-muted-foreground">{text(one.unit)}</span></span>, one.held === true ? "yes" : one.held === false ? "no" : "not known", <Known key="s" value={text(one.source)} />] }))} />
    </div>
  );
}

export default function Practice({ at }: { at: At }) {
  const url = "/api/assurance/economics/range-practice", [open, setOpen] = useState(false);
  const read = useRead(["/api/assurance/economics/range-practice"], "your practice"), yours = rowsOf(read.doc?.yours), questions = rowsOf(read.doc?.questions).filter((one) => text(one.id) !== null);
  const write = useRecordWrite<Record<string, unknown>>({ what: "your practice", recorded: "Marked. Only you see it.", feeds: url, refused: {}, onRecorded: () => setOpen(false), send: (body) => [url, body] });
  const ten = () => <Ten questions={questions} how={text(read.doc?.how)} write={{ ...write, said: write.said?.tone === "recorded" ? null : write.said }} />;
  return (
    <Panel title="Practise honest ranges" id="practice" says="Most people's first ranges are too narrow. Ten questions of general knowledge show you yours, before you are asked about your own system.">
      {read.doc === null ? read.instead : (
        <>
          <p className="rounded-lg border border-border p-3 text-[13px] text-foreground" data-testid="only-you"><Known value={text(read.doc.says)} absent="Who else sees this was not said, so do not take it as private." /> This console keeps no note of it.</p>
          {write.said?.tone === "recorded" && <WhatBecame said={write.said} testId="practice-said" />}
          {yours.length === 0 ? ten() : (
            <>
              <Result result={yours[0]} />
              {yours.length > 1 && <p className={NOTE} data-testid="practice-earlier">Before that: {yours.slice(1).map((one) => `${String(one.held)} of ${String(one.of)} on ${dayInWords(one.at) ?? "a day not known"}`).join(", ")}.</p>}
              <OnDemand label="the ten questions again" testId="again" open={open} onToggle={setOpen}>{() => <><p className={NOTE}>You have seen the answers, so a second try says less about your ranges.</p>{ten()}</>}</OnDemand>
            </>
          )}
          {at.deployment !== "" && <PageLink view="first" at={at}>Go to the questions about your system</PageLink>}
        </>
      )}
    </Panel>
  );
}
