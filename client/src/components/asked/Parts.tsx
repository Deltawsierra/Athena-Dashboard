/**
 * Smaller answers that are a part of a page that is there, each closed until somebody opens it, so none adds a read
 * to its page: what each repair touched and what the updates closed (Repair plans), what was done by hand during an
 * outage (Back to service), whether every part reports as expected (Records still arriving), and who touched a decoy
 * and what a tool's export says in order (Logs that came in). They are read only, or keep nothing of what is handed
 * in. No Stop is on them or waits for them.
 */
import { useState, type ReactNode } from "react";
import { Layers } from "lucide-react";
import { OnDemand } from "@/components/authority/history";
import { Fact, Moment, Section } from "@/components/authority/parts";
import { NOTE, Say, lines } from "@/components/records/parts";
import { sentence, whole } from "@/lib/assuranceRecords";
import { EXAMPLES } from "@/lib/askExamples";
import { list, obj, text, type Doc } from "@/lib/economics";
import { SamplePanelLabel } from "@/sample";
import { FromBackend, useStored } from "./FromTheBackend";
import NewOutage, { CorrectOutage } from "./NewOutage";
import OwnOrders, { type Fresh } from "./OwnOrders";
import Question, { Card, Points, Verdict, many, n, names } from "./Question";
import { DecoysView, FleetView, TimelineView } from "./views";

const Closed = ({ title, label, testId, children }: { title: string; label: string; testId: string; children: () => ReactNode }) => (
  <Section title={title} icon={<Layers className="h-4 w-4 text-primary" />} testId={testId}><OnDemand label={label} testId={`${testId}-open`}>{children}</OnDemand></Section>
);
/** Of a list that is served by the page: how many of how many are shown. */
const Shown = ({ answer, rows, what }: { answer: Doc; rows: number; what: string }) => <p className={NOTE}>{rows} of {n(answer.total)} {what} shown, the newest first.</p>;

export function RepairObjects({ answer }: { answer: Doc }) {
  const repairs = list(answer.repairs).map(obj);
  return (
    <div className="space-y-2">
      <Verdict tone="neutral">{!Array.isArray(answer.repairs) ? "What the repairs touched could not be read." : repairs.length === 0 ? "Nobody has written down what a repair touched. That does not say that nothing was changed." : `${many(answer.total, "repair")} with what it touched on record.`}</Verdict>
      <ul className="grid gap-2 md:grid-cols-2">{repairs.map((repair, i) => (
        <Card key={i} title={text(repair?.finding_title) ?? "A finding without a title"} chip={lines(repair?.not_known).length > 0 ? `${lines(repair?.not_known).length} not known` : null} tone="warning">
          {list(repair?.objects).map(obj).map((one, k) => <Fact key={k} label={text(one?.path) ?? "something without a path"}>{one?.same_bytes === true ? "the same bytes as before" : one?.same_bytes === false ? "changed" : "whether it changed is not known"}, by {text(one?.made_by) ?? "somebody not known"}</Fact>)}
          <Points title="Each step" items={list(repair?.parts).map(obj).map((part) => `${text(part?.is) ?? text(part?.part) ?? "a step"}: ${text(part?.reads) ?? "not known"}${text(part?.because) === null ? "" : `, ${text(part?.because)}`}`)} />
        </Card>
      ))}</ul>
      <Shown answer={answer} rows={repairs.length} what="repairs" />
    </div>
  );
}

const advisories = (value: unknown, more: (one: Doc | null) => string) => list(value).map(obj).map((one) => `${names(one?.advisory_ids) || "an advisory without an id"}${more(one)}`);
export function AdvisoryUpdates({ answer }: { answer: Doc }) {
  const places = list(answer.places).map(obj);
  return (
    <div className="space-y-3">
      <Verdict tone="neutral">{!Array.isArray(answer.places) ? "What the updates closed could not be read." : places.length === 0 ? "No place has two lists of parts to compare, so what an update closed is not known." : text(answer.says) ?? "What each update closed, beside what it left open."}</Verdict>
      {places.map((place, i) => {
        const counts = obj(place?.counts), gone = obj(place?.no_longer_listed);
        return (
          <section key={i} className="space-y-1">
            <h4 className="text-[13px] font-semibold text-foreground"><Say value={place?.place} absent="A place without a name" />: {n(counts?.closed)} closed, {n(counts?.open)} still open, {n(counts?.not_known)} not known, {n(counts?.new)} new</h4>
            <p className={NOTE}>From the list of <Moment iso={text(place?.older_list_at)} /> to the one of <Moment iso={text(place?.newer_list_at)} />.</p>
            <ul className="grid gap-2 md:grid-cols-2">{list(place?.parts).map(obj).map((part, k) => (
              <Card key={k} title={<>{text(part?.name) ?? "A part"} {text(part?.from) ?? "?"} → {text(part?.to) ?? "?"}</>}>
                <Points title="Closed" items={advisories(part?.closed, (one) => `, ${text(one?.because) ?? "why was not said"}`)} />
                <Points title="Still open" items={advisories(part?.open, (one) => `, fixed in ${names(one?.fixed_in) || text(one?.fixed_in) || "no version that is known"}`)} />
                <Points title="Not known" items={advisories(part?.not_known, (one) => `, ${text(one?.because) ?? "why was not said"}`)} />
                <Points title="New with it" items={advisories(part?.new, () => "")} />
              </Card>
            ))}</ul>
            {whole(gone?.count) !== 0 && <p className={NOTE}>No longer listed: {n(gone?.count)}. Whether they are gone: {text(gone?.gone) ?? "not known"}.</p>}
          </section>
        );
      })}
      <Points title="Only one list, so nothing to compare" items={list(answer.one_list_only).map((one) => text(one) ?? text(obj(one)?.place) ?? "a place without a name")} />
    </div>
  );
}

export function Outages({ answer, deployment = null }: { answer: Doc; deployment?: string | null }) {
  const outages = list(answer.outages).map(obj), [fresh, setFresh] = useState<Fresh | null>(null);
  // An older Athena-Backend serves no `from_orders` at all: said once, and nothing of the orders is offered.
  const old = outages.length > 0 && outages.every((one) => one === null || !("from_orders" in one));
  return (
    <div className="space-y-2">
      <Verdict tone="neutral">{!Array.isArray(answer.outages) ? "The outages could not be read." : outages.length === 0 ? "No outage is on record. That does not say that there was none." : `${many(answer.total, "outage")} on record, with what was done meanwhile.`}</Verdict>
      {deployment !== null && <NewOutage deployment={deployment} onRecorded={setFresh} />}
      {old && <p className={NOTE} data-testid="no-own-orders-here">Not known: this Athena-Backend does not measure an outage from the customer's own orders yet. A newer version does.</p>}
      <ul className="grid gap-2">{outages.map((one, i) => {
        const document = obj(one?.document);
        return (
          <Card key={text(one?.outage) ?? i} title={text(document?.system) ?? "A system that is not named"} chip={one?.counted_within === true ? null : one?.counted_within === false ? "counted outside the outage" : "whether it was counted within is not known"} tone="warning">
            <Fact label="From">{<Moment iso={text(document?.began_at)} absent="not known" />} to <Moment iso={text(document?.ended_at)} absent="not known" /></Fact>
            {deployment !== null && one !== null && <CorrectOutage deployment={deployment} outage={one} />}
            <Points title="What was done meanwhile" items={list(one?.figures).map(obj).map((figure) => text(figure?.reads) ?? "a count that could not be read")} none="Nothing was counted." />
            <Points title="Left out" items={list(one?.left_out).map(obj).map((left) => text(left?.says) ?? "a count that could not be read")} />
            {text(one?.says) !== null && <p className={NOTE}>{sentence(text(one?.says)!)}</p>}
            {!old && one !== null && <OwnOrders deployment={deployment} outage={one} fresh={fresh} />}
          </Card>
        );
      })}</ul>
      <Shown answer={answer} rows={outages.length} what="outages" />
    </div>
  );
}

const RepairObjectsRead = ({ deployment }: { deployment: string }) => (
  <FromBackend read={useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/repair-objects`])} what="what each repair touched">{(answer) => <RepairObjects answer={answer} />}</FromBackend>
);
const AdvisoryUpdatesRead = ({ deployment }: { deployment: string }) => (
  <FromBackend read={useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/advisory-updates`])} what="what the updates closed">{(answer) => <AdvisoryUpdates answer={answer} />}</FromBackend>
);
const OutagesRead = ({ deployment }: { deployment: string }) => (
  <FromBackend read={useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/outages`])} what="the outages">{(answer) => <Outages answer={answer} deployment={deployment} />}</FromBackend>
);
export const RepairParts = ({ deployment }: { deployment: string }) => (
  <>
    <Closed title="What did each repair touch?" label="what each repair touched" testId="repair-objects">{() => <RepairObjectsRead deployment={deployment} />}</Closed>
    <Closed title="What did the updates close, and what is still open?" label="what the updates closed" testId="advisory-updates">{() => <AdvisoryUpdatesRead deployment={deployment} />}</Closed>
  </>
);
export const OutagePart = ({ deployment }: { deployment: string }) => (
  <Closed title="What was done by hand while it was down?" label="the outages" testId="outages">{() => <OutagesRead deployment={deployment} />}</Closed>
);

/** The made-up outage of sample mode: drawn by the same code, with nothing to hand in. */
export const OutageSample = ({ answer }: { answer: unknown }) => (
  <Section title="An outage, in the customer's own orders" icon={<Layers className="h-4 w-4 text-primary" />} testId="outage-sample">
    <SamplePanelLabel />
    <Outages answer={obj(answer) ?? {}} />
  </Section>
);

export const FleetPart = () => (
  <Question title="Is every part the one it says it is?" url="/api/engine/asked/fleet" example={EXAMPLES.fleet} testId="ask-fleet" view={(made) => <FleetView made={made} />}
    about="Hand in which parts there should be, such as tills or sensors, and what each last reported. A part that is silent is not one that is well."
    wants={[["fleet", "what to call it"], ["expected", "part, build, identity and owner of each"], ["reports", "part, build, identity, identity_by (checked, address or said) and at"], ["builds", "every build, the oldest first"], ["report_due_minutes", "how often each has to report"]]} />
);
export const DecoyPart = () => (
  <Question title="Did somebody touch a decoy?" url="/api/engine/asked/decoys" example={EXAMPLES.decoys} testId="ask-decoys" view={(made) => <DecoysView made={made} />}
    about="A decoy is a path, an account or a record that nobody has a reason to use. Hand in yours, and a log."
    wants={[["decoys", "name, kind (path, account or record), value, owner, content_bytes, and in expected who may touch it and why"], ["log", "lines of the web server's log"], ["events", "touches from elsewhere: touched, kind, became, at, record, account, address"], ["address_is", "peer where the log's address is the sender's own, else not_known"]]} />
);
export const TimelinePart = () => (
  <Question title="What happened, in order?" url="/api/engine/asked/timeline" example={EXAMPLES.timeline} testId="ask-timeline" view={(made) => <TimelineView made={made} />}
    about="Hand in the export of a forensic tool. It counts as what the tool said, not as what happened."
    wants={[["tool", "which tool made it"], ["made_from", "what it was made from, such as a disk"], ["shape", "csv or jsonl"], ["export", "the text of the export"], ["since, until", "the time to look at"], ["times_are_utc", "true only where the tool writes UTC without saying it"]]} />
);
