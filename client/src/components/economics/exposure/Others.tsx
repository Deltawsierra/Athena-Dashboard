/**
 * Losses that happened to others, as the collection holds them: each with who says it, what an
 * amount leaves out, and what is not known of it. No amount is added to another, a claim stands
 * beside the cost and never in it, and none is called typical. The drafts the reading desk made
 * count nowhere until an administrator has read them. The collection belongs to the installation
 * and to no deployment. Its texts were written outside: they are text here, and an address is too.
 */
import { useState } from "react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, dayOf, plainWord } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, CARD, NOTE, WARN, counted, useAdmin, useForms, type FormWrite } from "@/components/records/parts";
import { Form, useFields } from "./forms";
import { Amount, Known, Notes, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const AT = "/api/assurance/economics/incidents";
const BY: Record<string, string> = { attacker: "the attacker", authority: "an authority", press: "the press", organisation: "the organisation itself", court: "a court", insurer: "an insurer" };
/** An amount of a record from outside: exact, or a range. */
function Said({ amount }: { amount: unknown }) {
  const said = obj(amount), code = text(said?.currency);
  return said?.exact !== undefined ? <Amount value={said.exact} currency={code} /> : <><Amount value={said?.low} currency={code} /> to <Amount value={said?.high} currency={code} /></>;
}
const words = (value: unknown) => list(value).map(plainWord).filter(Boolean).join(", ") || "not known";

function Losses({ row }: { row: Doc }) {
  const cost = obj(inside(row, "as_known", "cost")), beside = rowsOf(inside(row, "as_known", "beside"));
  const line = (one: Doc) => <><Said amount={one.amount} />: {words(one.holds)}, {plainWord(one.stage) ?? "how far it went is not known"}. By the word of {BY[text(one.said_by) ?? ""] ?? plainWord(one.said_by) ?? "somebody not named"}. <span className="text-muted-foreground">It leaves out: {text(one.leaves_out) ?? "not known"}.</span></>;
  return (
    <div className="space-y-1 text-[13px] text-foreground">
      <p data-testid="incident-cost"><strong>What it cost:</strong> {cost === null ? <Known value={null} absent="not known. No confirmed amount is published, as far as this collection holds it." /> : line(cost)}</p>
      {beside.map((one, index) => <p key={index}><Chip tone="neutral">{text(one.standing) ?? "standing not known"}, not counted</Chip> {line(one)}</p>)}
    </div>
  );
}

function Reports({ of }: { of: Doc[] }) {
  return (
    <ul className="space-y-2">{of.map((one, index) => (
      <li key={text(one.uuid) ?? index} className="text-[12px] leading-relaxed text-muted-foreground">
        <span className="text-foreground"><Known value={text(one.publisher)} /></span>, published {dayOf(one.published) ?? "on a day that is not known"}. <span className="break-all">{text(one.address) ?? "address not known"}</span>
        {text(one.extract) !== null && one.extract !== "" && <blockquote className="mt-1 border-l-2 border-border pl-2 [overflow-wrap:anywhere]">“{text(one.extract)}”{one.extract_cut === true && " (cut)"}</blockquote>}
        {one.looks_like_instruction === true && <span className="block">This text reads like a request to somebody. It is a text from outside and nothing more.</span>}
      </li>
    ))}</ul>
  );
}

const FACTS: Array<[key: string, label: string]> = [["happened", "when it happened"], ["became_known", "when it became known"], ["industry", "the industry"], ["country", "the country"], ["size", "the size of the organisation"], ["ai", "whether AI took part"]];
const factOf = (facts: Doc | null, key: string) => { const value = facts?.[key], said = obj(value); return key === "ai" ? plainWord(said?.part) : said !== null ? dayOf(said) ?? plainWord(said.about) : key === "country" ? (value === "not_known" ? null : text(value)) : plainWord(value); };

function Incident({ row }: { row: Doc }) {
  const facts = obj(row.facts), missing = FACTS.filter(([key]) => factOf(facts, key) === null).map(([, label]) => label), reports = rowsOf(row.reports);
  if (row.verified === false) return <div className={CARD}><p className={WARN}>An entry that no longer matches its own digest is not shown: {text(row.not_reported) ?? "it is not read"}.</p></div>;
  return (
    <div className={CARD} data-testid="incident" data-state={text(row.state) ?? "not known"}>
      <p className="text-[13px] font-semibold text-foreground"><Known value={text(inside(facts, "who", "name"))} />: <Known value={text(row.kind_meaning)} /></p>
      <p className={NOTE}>{[["Happened", "happened"], ["known", "became_known"]].map(([label, key]) => `${label} ${factOf(facts, key) ?? "on a day that is not known"}`).join(", ")}. Industry: {plainWord(facts?.industry) ?? "not known"}. Country: {factOf(facts, "country") ?? "not known"}.</p>
      {row.state !== "draft" && <Losses row={row} />}
      <p className="text-[13px] text-foreground" data-testid="does-not-show"><strong>What it does not show:</strong> {missing.length === 0 ? "none of the facts this page asks for is missing" : missing.join(", ")}.</p>
      {row.state === "draft" ? <Reports of={reports} /> : <OnDemand label={counted(reports.length, "source")} testId="sources">{() => <Reports of={reports} />}</OnDemand>}
    </div>
  );
}

function AcceptForm({ write }: { write: FormWrite }) {
  const { form, problem, setProblem, input } = useFields({ why: "" }, write.pending);
  return (
    <Form write={write} problem={problem} onSend={() => (form.why.trim() === "" ? setProblem("Say what you read, and why it is right.") : write.send({ why: form.why.trim() }))} button="Confirm what I read" testId="accept-form">
      <p className={NOTE}>Read the source itself first. What this draft states is then taken into the collection. What it does not know stays not known, and no amount is taken over.</p>
      {input("why", "What you read, and why it is right")}
    </Form>
  );
}

/** The drafts of incidents that wait for a person. An administrator accepts; everybody the backend lets read them sees them. */
export function Drafts({ enabled = true }: { enabled?: boolean }) {
  const admin = useAdmin(), read = useRead(["/api/assurance/economics/incidents", { state: "draft" }], "the drafts of incidents", { enabled });
  const forms = useForms({ what: "this acceptance", recorded: "Athena-Backend recorded it. The incident is now in the collection.", feeds: AT, refused: {} }), rows = rowsOf(read.doc?.incidents).filter((one) => one.state === "draft");
  return (
    <Panel title="Drafts of incidents of others" id="drafts" says="The reading desk made these from lists that authorities publish. They count nowhere until an administrator has read the source and says why it is right.">
      {forms.became}
      {read.doc === null ? read.instead : rows.length === 0 ? <p className={TEXT} data-testid="no-drafts">No draft waits.</p> : (
        <ul className="space-y-4">{rows.map((row, index) => {
          const open = rowsOf(row.reports).filter((one) => one.state === "draft" && text(one.uuid) !== null);
          return (
            <li key={text(row.uuid) ?? index} className="space-y-2">
              <Incident row={row} />
              {!admin ? <p className={NOTE}>An administrator accepts it.</p> : open.map((one) => { const key = `draft ${text(one.uuid)}`; return (
                <OnDemand key={key} label="the confirmation of what I read" testId="accept-draft" open={forms.open === key} onToggle={forms.toggle(key)}>{() => <AcceptForm write={forms.form(key, `${AT}/reports/${encodeURIComponent(text(one.uuid)!)}/accept`)} />}</OnDemand>
              ); })}
            </li>
          );
        })}</ul>
      )}
    </Panel>
  );
}

function Published() {
  const read = useRead(["/api/assurance/economics/watches"], "the published changes and their drafts"), drafts = rowsOf(read.doc?.drafts);
  return (
    <Panel title="Drafts of published changes and duties" id="watch-drafts" says="Changes of insurance and new duties that the reading desk found. To accept one, a person writes down what the source says. That is done on Athena-Backend and not here.">
      {read.doc === null ? read.instead : drafts.length === 0 ? <p className={TEXT}>No such draft waits.</p> : <ul className="space-y-3">{drafts.map((one, index) => <li key={text(one.uuid) ?? index} className={CARD}><p className="text-[13px] font-semibold text-foreground">{one.about === "duty" ? "A duty to report" : one.about === "insurance" ? "A change of insurance" : "What it is about is not known"}</p><Reports of={[one]} /></li>)}</ul>}
    </Panel>
  );
}

function Use() {
  const read = useRead(["/api/assurance/economics/incidents/use"], "what the collection may be used for");
  if (read.doc === null) return <>{read.instead}</>;
  return (
    <>
      <p className={TEXT} data-testid="never-typical"><strong>{text(read.doc.statement) ?? "Whether this is typical is not known."}</strong></p>
      <Table testId="use-table" caption="What the collection holds, by what happened and by industry" columns={["What happened", "Industry", "Incidents", "With a confirmed amount", "Range of the confirmed amounts"]}
        rows={rowsOf(read.doc.groups).map((one, index) => ({ key: String(index), cells: [
          <Known key="k" value={text(one.kind_meaning)} />, plainWord(one.industry) ?? "not known", String(one.incidents ?? "not known"), String(one.with_a_confirmed_amount ?? "not known"),
          rowsOf(one.amounts).length === 0 ? "none: no confirmed amount" : <>{rowsOf(one.amounts).map((held, at) => { const range = obj(held.range), code = text(held.currency); return <span key={at} className="block">{range === null ? `none: ${text(held.no_range_because) ?? "why is not known"}` : <><Amount value={range.least} currency={code} /> to <Amount value={range.most} currency={code} /></>}</span>; })}</>,
        ] }))} />
      <Notes of={[text(read.doc.rule)]} />
    </>
  );
}

export default function Others() {
  const [before, setBefore] = useState<string | null>(null);
  const read = useRead(["/api/assurance/economics/incidents", { state: "stands", before: before ?? undefined }], "the incidents of others"), rows = rowsOf(read.doc?.incidents), next = read.doc?.next;
  return (
    <>
      <Panel title="What did it cost others?" id="others" says="Incidents that others reported, each with its source. They change none of your figures.">
        <Use />
        {read.doc === null ? read.instead : rows.length === 0 ? <p className={TEXT}>No incident is in the collection{before === null ? " yet" : " before these"}.</p> : <ul className="space-y-3">{rows.map((row, index) => <li key={text(row.uuid) ?? index}><Incident row={row} /></li>)}</ul>}
        <div className="flex gap-2">
          {before !== null && <button type="button" className={BUTTON} onClick={() => setBefore(null)}>The newest incidents</button>}
          {(typeof next === "number" || typeof next === "string") && <button type="button" className={BUTTON} onClick={() => setBefore(String(next))} data-testid="older">Older incidents</button>}
        </div>
      </Panel>
      <Drafts enabled={read.over} />
      <Published />
    </>
  );
}
