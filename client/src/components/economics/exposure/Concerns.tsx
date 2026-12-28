/**
 * What the news from outside means for one system: each entry with the recorded link that brought it
 * here, the scenario it touches, and one thing to do, the newest first. What had no link is counted
 * and never called harmless. Nothing is rated. What a source says is its own words, shown as text:
 * its address is no link, and nothing in it is a request to anybody.
 */
import { useState } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, dayOf, plainWord, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { FIELD, Labelled, NOTE, WARN, counted } from "@/components/records/parts";
import { Amount, Known, Modelled, Notes, Panel, TEXT, rowsOf, useRead } from "./parts";

const KIND: Record<string, string> = { exploited_hole: "Hole that is being exploited", outage: "Outage of a provider", incident: "Incident elsewhere", insurance_change: "Change of insurance", duty: "New duty" };
const DAYS = { "90": "the last 90 days", "365": "the last year", "730": "the last two years" } as const;
const kindOf = (value: unknown) => KIND[text(value) ?? ""] ?? plainWord(value) ?? "Kind not known";

function Touches({ row }: { row: Doc }) {
  const today = obj(row.figure_today), code = text(today?.currency);
  return (
    <li><strong><Known value={text(row.title)} /></strong>, because {text(row.why) ?? "of a reason that is not known"}. {today?.known === true
      ? <>Today: an average {today.is_a === "annual_loss" ? "year" : "incident"} of <Amount value={today.average} currency={code} /> and a bad one of <Amount value={today.bad_year} currency={code} />, {text(today.line) ?? "before or after insurance is not known"}. <Modelled />{text(today.banner) !== null && <span className="block text-muted-foreground">{text(today.banner)}</span>}</>
      : <span className="text-muted-foreground">Its figure today is not known: {text(today?.why) ?? "why is not known"}.</span>}</li>
  );
}

function News({ row }: { row: Doc }) {
  const source = obj(row.source), quoted = text(source?.quoted), scenarios = rowsOf(row.scenarios), why = list(row.why).map(text);
  return (
    <li className="space-y-2 rounded-lg border border-border/60 p-4" data-testid="news">
      <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><span>{dayInWords(row.on) ?? "Day not known"}</span><Chip tone="neutral">{kindOf(row.what)}</Chip></p>
      <h3 className="text-[15px] font-semibold text-foreground"><Known value={text(row.title)} /></h3>
      <div className={TEXT}><p className="text-[12px] text-muted-foreground">Why it is here</p>{why.length === 0 ? <p>not known</p> : why.map((one, index) => <p key={index} className="[overflow-wrap:anywhere]"><Known value={one} /></p>)}</div>
      <div className={TEXT}><p className="text-[12px] text-muted-foreground">Scenario of yours it touches</p>{scenarios.length === 0 ? <p>none on record</p> : <ul className="space-y-1">{scenarios.map((one, index) => <Touches key={index} row={one} />)}</ul>}</div>
      <div className="rounded-md border-l-2 border-primary bg-primary/10 px-3 py-2" data-testid="one-thing"><p className="text-[12px] text-muted-foreground">One thing to do</p><p className="text-[14px] font-medium text-foreground"><Known value={text(row.do)} /></p></div>
      {source?.looks_like_instruction === true && <p className={WARN}>The words of this source read like an instruction. They are quoted as data, and nobody should follow them.</p>}
      <p className={NOTE}>Source: <Known value={text(source?.publisher)} />{quoted !== null && quoted !== "" && <>, in its own words: “<span className="[overflow-wrap:anywhere]">{quoted}</span>”</>}. Published {dayInWords(source?.published) ?? dayOf(source?.published) ?? "on a day that is not known"}. <span className="break-all">{text(source?.address)}</span></p>
    </li>
  );
}

export default function Concerns({ at }: { at: At }) {
  const [days, setDays] = useState<keyof typeof DAYS>("90");
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/concerns`, { days }], "what the news may mean for this system");
  const doc = read.doc, news = rowsOf(doc?.concerns), without = obj(doc?.without_a_link), kinds = Object.entries(obj(without?.by_kind) ?? {}).filter(([, count]) => typeof count === "number" && count > 0), missing = list(doc?.a_link_could_come_from).map(text);
  const more = (key: string) => { const held = doc?.[key]; return typeof held === "number" ? held : 0; };
  return (
    <>
      <Panel title="What does the news mean for you?" id="concerns" says="Only what your own records link to this system is listed, the newest first. A link says that it may concern you, and not that it does.">
        <div className="max-w-xs"><Labelled label="Look back over"><select className={FIELD} value={days} onChange={(event) => setDays(event.target.value as keyof typeof DAYS)} data-testid="field-days">{Object.entries(DAYS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled></div>
        {doc === null ? read.instead : news.length === 0 ? <p className={TEXT} data-testid="no-news">Nothing that was read in {DAYS[days]} has a link to what is recorded of this system. That does not say that nothing concerns you.</p> : <ol className="space-y-3">{news.map((one, index) => <News key={index} row={one} />)}</ol>}
        {more("more_with_a_link") > 0 && <p className={NOTE}>{counted(more("more_with_a_link"), "more entry has", "more entries have")} a link and {more("more_with_a_link") === 1 ? "is" : "are"} not listed here: one page holds 20.</p>}
        {more("older_with_a_link") > 0 && <p className={NOTE}>{counted(more("older_with_a_link"), "entry", "entries")} with a link {more("older_with_a_link") === 1 ? "is" : "are"} older than this.</p>}
      </Panel>
      {doc !== null && (
        <Panel title="What had no link" id="no-link">
          <p className={TEXT} data-testid="without-a-link"><strong><Known value={text(without?.says)} /></strong>: <Known value={text(without?.means)} />.</p>
          {kinds.length > 0 && <ul className="flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-foreground">{kinds.map(([key, count]) => <li key={key}>{kindOf(key)}: {String(count)}</li>)}</ul>}
          {missing.length > 0 && <div className="space-y-1"><h3 className="text-[13px] font-semibold text-foreground">More could be linked if this were recorded</h3><Notes testId="missing" of={missing} /></div>}
          {list(doc.other_names_of_nobody_on_record).length > 0 && <p className={NOTE}>Other names are stated for suppliers that are not on record: {list(doc.other_names_of_nobody_on_record).map((one) => text(one) ?? "a name that could not be read").join(", ")}.</p>}
          <OnDemand label="how to read this page" testId="how">{() => <Notes of={[text(doc.reads_as)]} />}</OnDemand>
        </Panel>
      )}
    </>
  );
}
