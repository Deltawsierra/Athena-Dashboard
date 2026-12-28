/**
 * The next twelve months: when a policy renews and when a new duty to report begins, by month, each
 * with its reason and its source. Whether a duty concerns the deployment is "may concern you" or
 * "not known", as Athena-Backend compares recorded words; a person decides, and this is no legal
 * advice. What has no day stands apart, and is not left out.
 */
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, dayOf, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { CARD, NOTE } from "@/components/records/parts";
import { Known, Notes, PageLink, Panel, TEXT, rowsOf, useRead, type ReadOf } from "./parts";

function Source({ of }: { of: Doc }) {
  return <p className={NOTE}>Source: <Known value={text(of.publisher)} />, published {dayOf(of.published) ?? "on a day that is not known"}. <span className="break-all">{text(of.address) ?? "address not known"}</span></p>;
}
function Duty({ duty }: { duty: Doc | null }) {
  if (duty === null) return <p className={NOTE}>Why, and the source, are not known here.</p>;
  const report = obj(duty.report);
  return <>
    <p className={TEXT}>To report: <Known value={text(report?.what)} />, <Known value={text(report?.by_when)} />, to <Known value={text(report?.to_whom)} />.</p>
    <Notes of={list(inside(duty, "fit", "because")).map(text)} testId="because" /><Source of={duty} />
  </>;
}

function Entry({ row, duties, watch, at }: { row: Doc; duties: Doc[]; watch: ReadOf; at: At }) {
  const day = dayInWords(row.on), duty = row.what === "duty", found = duty ? duties.filter((one) => one.name === row.title && (row.on === undefined || inside(one, "from", "on") === row.on || row.exact !== true)) : [];
  const one = found.length === 1 ? found[0] : null, may = inside(one, "fit", "answer") === "may_concern_you";
  const policy = duty ? undefined : rowsOf(watch.doc?.policies).find((held) => held.policy === row.title && held.renews_on === row.on);
  return (
    <li className={CARD} data-testid="date" data-what={text(row.what) ?? "not known"}>
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">{day !== null && <span className="tabular-nums">{row.exact === false && "about "}{day}</span>}<span>{duty ? <Known value={text(row.title)} /> : <>The policy “<Known value={text(row.title)} />” renews</>}</span>{duty && <Chip tone={may ? "warning" : "neutral"}>{may ? "may concern you" : "not known"}</Chip>}</p>
      {duty ? <Duty duty={one} /> : <>
        <p className={TEXT}><Known value={text(row.says)} /></p>
        {rowsOf(policy?.changes).map((change, index) => <div key={index} className="border-l-2 border-border pl-3"><p className={TEXT}><Known value={text(change.in_short)} />, <Known value={text(change.who)} /></p><Source of={change} /></div>)}
        <PageLink view="cover" at={at}>Insurance and AI, with the questions to ask</PageLink>
      </>}
    </li>
  );
}

/** The months from the first to the last day the answer covers, as "2027-03". */
export function monthsBetween(from: string | null, until: string | null): string[] {
  const read = (value: string | null) => /^([0-9]{4})-([0-9]{2})-[0-9]{2}$/.exec(value ?? ""), first = read(from), last = read(until);
  if (first === null || last === null) return [];
  const at = Number(first[1]) * 12 + Number(first[2]) - 1, end = Math.min(Number(last[1]) * 12 + Number(last[2]) - 1, at + 24);
  return Array.from({ length: Math.max(0, end - at + 1) }, (_, step) => `${Math.floor((at + step) / 12)}-${String(((at + step) % 12) + 1).padStart(2, "0")}`);
}

export default function Ahead({ at }: { at: At }) {
  const dates = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/dates-ahead`], "the dates of the next twelve months");
  const duties = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/duties`], "the new duties to report", { enabled: dates.over });
  const watch = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/insurance-watch`], "the published changes of insurance", { enabled: duties.over });
  const doc = dates.doc, rows = rowsOf(doc?.dates), known = rowsOf(duties.doc?.duties), without = rowsOf(doc?.without_a_day), others = doc?.duties_published_for_others;
  const months = Array.from(new Set([...monthsBetween(text(doc?.from), text(doc?.until)), ...rows.map((one) => (text(one.on) ?? "").slice(0, 7))])).sort(), entry = (row: Doc, index: number) => <Entry key={index} row={row} duties={known} watch={watch} at={at} />;
  return (
    <>
      <Panel title="The next twelve months" id="ahead" says="Renewals of your policies and new duties to report that somebody published, the nearest first. Whether a duty is yours, a person decides. This compares recorded words and is no legal advice.">
        {doc === null ? dates.instead : (
          <>
            {duties.instead}
            {rows.length === 0 && <p className={TEXT} data-testid="no-dates">No date is on record. That does not say that nothing is coming.</p>}
            <ol className="space-y-1">
              {months.map((month) => { const here = rows.filter((one) => (text(one.on) ?? "").slice(0, 7) === month); return (
                <li key={month} className="grid gap-x-4 gap-y-2 border-t border-border/50 py-2 md:grid-cols-[9rem_1fr]" data-testid={`month-${month}`}>
                  <h3 className={here.length > 0 ? "text-[13px] font-semibold text-foreground" : "text-[13px] text-muted-foreground"}>{dayInWords(month) ?? "Month not known"}</h3>
                  {here.length === 0 ? <p className={NOTE}>nothing on record</p> : <ul className="space-y-3">{here.map(entry)}</ul>}
                </li>
              ); })}
            </ol>
          </>
        )}
      </Panel>
      {without.length > 0 && <Panel title="Without a day" id="without-a-day" says="These belong here too, and nobody has recorded when."><ul className="space-y-3">{without.map((row, index) => (row.what === "duty" ? entry(row, index) : <li key={index} className={CARD}><p className="text-[13px] font-semibold text-foreground">The policy “<Known value={text(row.title)} />”</p><p className={TEXT}><Known value={text(row.says)} /></p></li>))}</ul></Panel>}
      {typeof others === "number" && others > 0 && <p className={NOTE}>{others} more duties are published for others than what is recorded here, so whether they concern you is not known. They are listed on Athena-Backend.</p>}
    </>
  );
}
