/**
 * What changed since last time: two runs of one scenario, three sentences first, then each cause with
 * its share as a bar beside its number, what is left over, and what to do. Athena-Backend works out
 * every share; nothing here adds one up. A difference that chance in the draw could make is told as
 * chance and has no bar. A share says what the arithmetic gives, and not why somebody changed it.
 */
import { useState } from "react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, directed, pageFor, percent, points, spaced, type At } from "@/lib/exposure";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { cn } from "@/lib/utils";
import ShareBars, { type Bar } from "./ShareBars";
import { Amount, Difference, Known, Modelled, Notes, PageLink, Panel, Table, TEXT, rowsOf, useLonger, useRead } from "./parts";

const FIGURES = [["average_year", "The average year"], ["bad_year", "The bad year"], ["chance_over_the_line", "The chance of going over the line"]] as const;
type Figure = (typeof FIGURES)[number][0];
const INDEX = Object.fromEntries(FIGURES);

/** A share or a change of one figure, in words: money, or percentage points for a chance. */
function Moved({ value, unit }: { value: unknown; unit: string | null }) {
  if (unit !== "chance") return <Difference value={value} currency={unit} />;
  const said = directed(value);
  return said === null ? <Known value={null} /> : said.way === "none" ? <span className="text-muted-foreground">nothing</span> : <span data-way={said.way}>{said.way} by {points(value) ?? "an unknown amount"}</span>;
}
const Level = ({ value, unit }: { value: unknown; unit: string | null }) => (unit === "chance" ? <Known value={percent(value)} /> : <Amount value={value} currency={unit} />);
/** What a share reads as where it is not told as a difference: chance is named as chance. */
const instead = (share: Doc | null): string | null => (share === null ? "not known" : share.told === true ? null : text(share.reads) === "no difference that can be told" ? "chance: no difference that can be told" : text(share.reads) ?? "not known");

/** What stays over once every cause has its share. It is named, whatever it is. */
function restOf(rest: Doc | null, unit: string | null) {
  if (rest === null) return <Known value={null} />;
  const why = text(rest.why) ?? "why is not known";
  return directed(rest.value)?.way === "none" ? <span className="text-muted-foreground">nothing is left over</span> : <><Moved value={rest.value} unit={unit} /><span className="block text-[12px] text-muted-foreground">{why}</span></>;
}

function Causes({ doc }: { doc: Doc }) {
  const [figure, pick] = useState<Figure>("average_year");
  const held = obj(inside(doc, "figures", figure)), unit = text(held?.unit), causes = rowsOf(doc.causes), rest = obj(inside(doc, "rest", figure)), name = INDEX[figure].toLowerCase();
  const bars: Bar[] = causes.map((one, index) => {
    const share = obj(inside(one, "shares", figure)), other = instead(share);
    return { key: text(one.cause) ?? String(index), name: <Known value={text(one.name)} />, value: share?.value, bar: other === null, shown: other === null ? <Moved value={share?.value} unit={unit} /> : <span className="text-muted-foreground">{other}</span> };
  });
  if (rest !== null) bars.push({ key: "rest", name: "The rest", value: rest.value, shown: restOf(rest, unit) });
  return (
    <Panel title="What moved it" id="causes" says="Each cause has its own share of the difference. More means a larger loss, less a smaller one.">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Which figure</legend>
        {FIGURES.map(([key, words]) => (
          <label key={key} className={cn("cursor-pointer rounded-full border px-3 py-1.5 text-[12px] font-medium focus-within:outline focus-within:outline-2 focus-within:outline-primary", figure === key ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground")}>
            <input type="radio" name="moved-figure" className="sr-only" checked={figure === key} onChange={() => pick(key)} data-testid={`figure-${key}`} />{words}
          </label>
        ))}
      </fieldset>
      {held?.change === null || held === null ? <p className={TEXT} data-testid="no-shares">What moved {name} is not known: {text(held?.why) ?? "it was not said why"}.</p> : (
        <>
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground" data-testid="figure-change"><span>{INDEX[figure]}: from <Level value={held.older} unit={unit} /> to <strong><Level value={held.newer} unit={unit} /></strong>{held.told === true ? <>, <Moved value={held.change} unit={unit} /></> : ". Chance alone could make this difference, so it is not told as one"}.</span><Modelled /></p>
          <ShareBars label={`What moved ${name}`} testId="share-bars" bars={bars} moves />
          {text(held.why) !== null && <p className={NOTE}>{text(held.why)}.</p>}
        </>
      )}
      {text(doc.told_together) !== null && <p className={TEXT}>{text(doc.told_together)}.</p>}
      <OnDemand label="every share as a table" testId="shares-table">
        {() => <Table caption={`Every share. ${text(doc.adds_up) ?? ""}`} columns={["What moved it", ...FIGURES.map(([, words]) => words)]}
          rows={[
            ...causes.map((one, index) => ({ key: String(index), cells: [<Known key="n" value={text(one.name)} />, ...FIGURES.map(([key]) => { const share = obj(inside(one, "shares", key)); return <span key={key}>{instead(share) ?? <Moved value={share?.value} unit={text(inside(doc, "figures", key, "unit"))} />}</span>; })] })),
            { key: "rest", cells: ["The rest", ...FIGURES.map(([key]) => <span key={key}>{restOf(obj(inside(doc, "rest", key)), text(inside(doc, "figures", key, "unit")))}</span>)] },
            { key: "all", mark: true, cells: ["Together", ...FIGURES.map(([key]) => <Moved key={key} value={inside(doc, "figures", key, "change")} unit={text(inside(doc, "figures", key, "unit"))} />)] },
          ]} />}
      </OnDemand>
    </Panel>
  );
}

function Read({ doc, at }: { doc: Doc; at: At }) {
  const older = obj(doc.older), newer = obj(doc.newer), changes = rowsOf(doc.causes).flatMap((cause) => rowsOf(cause.changes).map((one) => ({ cause: text(cause.name), one })));
  const day = (run: Doc | null) => dayInWords(run?.recorded_at) ?? "a day not known", sameDay = day(older) === day(newer), hour = (run: Doc | null) => (sameDay ? `, ${/T([0-9]{2}:[0-9]{2})/.exec(text(run?.recorded_at) ?? "")?.[1] ?? "time not known"} UTC` : "");
  const banner = text(newer?.banner), line = text(inside(doc, "accepted_line", "sentence"));
  return (
    <>
      <Panel title="What changed since last time?" id="changed" says={<>{text(doc.title) ?? "A scenario without a title"}: the run of {day(newer)}{hour(newer)} against the one of {day(older)}{hour(older)}, {text(inside(doc, "measured", "newer")) ?? "before or after insurance is not known"}.</>}>
        {banner !== null && <p role="alert" className={WARN}>Of the newer run: {banner}</p>}
        <div className="max-w-3xl space-y-2" data-testid="sentences">{list(doc.sentences).map((one, index) => <p key={index} className={index === 0 ? "text-lg font-semibold leading-relaxed text-foreground" : "text-[15px] leading-relaxed text-foreground"}><Known value={text(one)} /></p>)}</div>
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><Modelled />A bad year is {text(doc.bad_year_is) ?? "not described"}. Neither figure is a forecast.</p>
        <p className={TEXT} data-testid="accepted">{line !== null ? spaced(line) : "No accepted line is in force for this, so the chance of going over one is not known."}</p>
      </Panel>
      <Causes doc={doc} />
      <Panel title="What is different" id="different" says="Every input that is not the same in the two runs, and the cause it stands under.">
        {changes.length === 0 ? <p className={TEXT}>No input differs between the two runs.</p> : (
          <Table testId="different-table" caption="The inputs that changed" columns={["What", "Cause", "Then", "Now"]}
            rows={changes.map(({ cause, one }, index) => ({ key: String(index), cells: [
              <><Known value={text(one.what)?.replace(/[._]/g, " ") ?? null} />{list(one.findings).map((held, turn) => <span key={turn} className="block text-[12px] font-normal text-muted-foreground"><Known value={text(held)} /></span>)}</>,
              <Known key="c" value={cause} />, <Known key="o" value={spaced(text(one.older) ?? "")} />, <Known key="n" value={spaced(text(one.newer) ?? "")} />,
            ] }))} />
        )}
      </Panel>
      <Panel title="What you can do" id="to-do">
        <ul className="space-y-2">{rowsOf(doc.what_to_do).map((one, index) => { const page = pageFor(one.link); return <li key={index} className={TEXT}><Known value={text(one.says)} />{page !== null && <span className="mt-1 block"><PageLink view={page} at={at}>Go to the best repairs</PageLink></span>}</li>; })}</ul>
        <OnDemand label="how it was worked out" testId="how">{() => <Notes of={[...list(doc.limits), inside(doc, "how", "shares"), inside(doc, "how", "noise")].map(text)} />}</OnDemand>
      </Panel>
    </>
  );
}

export default function Changed({ at }: { at: At }) {
  const [day, setDay] = useState(""), [since, setSince] = useState<string | undefined>(undefined);
  const first = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/changes`, { since }], "what changed between two runs", { enabled: at.scenario !== null });
  const read = useLonger(first, `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/changes${since === undefined ? "" : `?since=${encodeURIComponent(since)}`}`, "what changed");
  const none = read.refused === "changes_no_earlier_run";
  return (
    <>
      {read.doc !== null ? <Read doc={read.doc} at={at} /> : (
        <Panel title="What changed since last time?" id="changed" says="Two runs of one scenario, held against each other.">
          {none ? <p className={TEXT} data-testid="no-earlier-run">There is no earlier run of this scenario{since === undefined ? "" : ` up to ${dayInWords(since) ?? since}`}, so there is nothing to compare with. That does not say that nothing changed.</p> : read.instead}
        </Panel>
      )}
      <Panel title="Compare with another day" id="other-day">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); setSince(day === "" ? undefined : day); }}>
          <div className="w-44"><Labelled label="The last run up to this day"><input type="date" className={FIELD} value={day} onChange={(event) => setDay(event.target.value)} data-testid="field-since" /></Labelled></div>
          <button type="submit" className={BUTTON} data-testid="button-since">Compare</button>
        </form>
        <p className={NOTE}>Left empty, the newest run is compared with the one before it.</p>
      </Panel>
    </>
  );
}
