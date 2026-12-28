/**
 * The path to the money: which recorded weaknesses lead to a costly event, over which connections,
 * and the one repair that cuts the most of these ways. Each way is drawn as its steps in order, and
 * is a list to whoever does not see the drawing.
 *
 * What stands open, what nobody confirmed and what was repaired differ by a word and by the line
 * around them, and by colour last. Only an open way is counted. "No known way" is never told as "no
 * way": what nobody recorded stays possible. What a repair takes away is the most it can do.
 */
import { Fragment } from "react";
import { ArrowDown, ArrowRight } from "lucide-react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, joined, plainWord, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { NOTE, counted } from "@/components/records/parts";
import { cn } from "@/lib/utils";
import { Amount, Known, Modelled, Notes, PageLink, Panel, Table, TEXT, rowsOf, useLonger, useRead } from "./parts";

const SMALL = "block text-[12px] font-normal text-muted-foreground";
/** How a step or a way is drawn, by where it stands: a whole line, a broken one, a dotted one. A standing this page does not know is drawn as not confirmed. */
const STANDING = {
  open: { word: "Open", box: "border-2 border-solid border-foreground/70 bg-card", tone: "warning" },
  not_confirmed: { word: "Not confirmed", box: "border-2 border-dashed border-muted-foreground/70 bg-transparent", tone: "neutral" },
  closed: { word: "Repaired", box: "border-2 border-dotted border-muted-foreground/60 bg-transparent", tone: "positive" },
} as const;
const standingOf = (value: unknown) => (value === "open" || value === "closed" ? STANDING[value] : STANDING.not_confirmed);

/** On what a step rests, in words: a test, a record, or nothing yet. */
function restsOn(step: Doc): string {
  const on = dayInWords(inside(step, "proven", "at")), why = text(step.why) ?? "why is not known";
  if (step.standing === "open" && inside(step, "proven", "by_test") === true) return `Proven: a test showed it${on === null ? "" : `, ${on}`}`;
  if (step.standing === "open") return step.kind === "authority" ? `On record: ${why}` : `Proven: ${why}`;
  return `${standingOf(step.standing).word}: ${why}`;
}

function Step({ step, cut }: { step: Doc; cut: boolean }) {
  return (
    <div className={cn("h-full rounded-lg p-2.5", standingOf(step.standing).box)} data-testid="step" data-standing={text(step.standing) ?? "unknown"}>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{step.kind === "authority" ? "Connection" : step.kind === "gap" ? "Gap, nothing on record" : "Weakness"}</p>
      <p className="text-[13px] font-medium text-foreground"><Known value={text(step.says)} /></p>
      <p className="mt-1 text-[12px] text-muted-foreground">{restsOn(step)}</p>
      {cut && <p className="mt-1.5 text-[12px] font-semibold text-foreground" data-testid="cut-here">Cut here: this one repair ends the way</p>}
    </div>
  );
}
/** The line from one box to the next: whole where the way stands open, broken where it does not. */
const Line = ({ open }: { open: boolean }) => (
  <span className="flex shrink-0 items-center justify-center text-foreground/70 lg:w-8" aria-hidden="true">
    <span className={cn("hidden w-4 border-t-2 lg:block", open ? "border-solid" : "border-dashed", "border-current")} /><ArrowRight className="-ml-1.5 hidden h-4 w-4 lg:block" />
    <span className="flex flex-col items-center lg:hidden"><span className={cn("h-3 border-l-2 border-current", open ? "border-solid" : "border-dashed")} /><ArrowDown className="-mt-1.5 h-4 w-4" /></span>
  </span>
);

function Way({ way, number, cuts }: { way: Doc; number: number; cuts: Set<string> }) {
  const standing = standingOf(way.standing), open = way.standing === "open", steps = rowsOf(way.steps);
  return (
    <li className="space-y-2" data-testid="way" data-counted={way.counted === true ? "true" : "false"}>
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">Way {number}<Chip tone={standing.tone}>{standing.word}</Chip>{way.counted !== true && <span className="font-normal text-muted-foreground">drawn, and not counted</span>}{text(way.observed_at) !== null && <span className="font-normal text-muted-foreground">seen {dayInWords(way.observed_at) ?? "on a day that is not known"}</span>}</p>
      <ol className="flex flex-col lg:flex-row lg:items-stretch" aria-label={`The steps of way ${number}, in order, up to the event`}>
        {steps.map((step, index) => (
          <li key={index} className="flex min-w-0 flex-1 flex-col lg:flex-row lg:items-stretch"><div className="min-w-0 flex-1"><Step step={step} cut={open && cuts.has(text(step.link) ?? "")} /></div><Line open={open} /></li>
        ))}
      </ol>
      <p className="text-center text-[12px] text-muted-foreground lg:sr-only">to the event</p>
    </li>
  );
}

function Event({ event, code, title, cuts, nameOf }: { event: Doc; code: string | null; title: string; cuts: Set<string>; nameOf: (link: unknown) => string }) {
  const ways = obj(event.ways), paths = rowsOf(event.paths), today = obj(event.costs_today), a_year = obj(today?.expected_loss_a_year), known = paths.filter((one) => one.standing === "open"), rest = paths.filter((one) => one.standing !== "open");
  const count = (key: string) => { const held = ways?.[key]; return typeof held === "number" ? held : null; };
  return (
    <div className="space-y-4" data-testid="event">
      <p className={TEXT} data-testid="event-says"><strong>{(count("open") ?? 0) > 0 ? `${count("open")} known ${count("open") === 1 ? "way stands" : "ways stand"} open.` : <Known value={text(event.says)} absent="Whether a way stands open is not known." />}</strong></p>
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-muted-foreground" aria-label="What is drawn">
        {(["open", "not_confirmed", "closed"] as const).map((key) => <li key={key} className="flex items-center gap-2"><span aria-hidden="true" className={cn("h-4 w-7 rounded", STANDING[key].box)} />{STANDING[key].word}: {count(key) ?? "not known how many"}</li>)}
      </ul>
      {paths.length > 0 && (
        <div className="flex flex-col gap-1 lg:flex-row lg:items-stretch lg:gap-0">
          <div className="min-w-0 flex-1 space-y-5">
            {known.length > 0 && <ol className="space-y-5" aria-label="The ways that stand open">{known.map((one, index) => <Way key={text(one.path) ?? index} way={one} number={index + 1} cuts={cuts} />)}</ol>}
            {rest.length > 0 && <ol className="space-y-5" aria-label="The ways that are not counted">{rest.map((one, index) => <Way key={text(one.path) ?? index} way={one} number={known.length + index + 1} cuts={cuts} />)}</ol>}
          </div>
          <div className="flex flex-col justify-center rounded-lg border-2 border-solid border-primary bg-primary/10 p-3 lg:mt-7 lg:w-52" data-testid="the-event">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">The event</p>
            <p className="text-[14px] font-semibold text-foreground"><Known value={title} /></p>
            <p className="mt-2 text-[12px] text-muted-foreground">An average year of it today, before insurance</p><p className="text-[14px] font-semibold text-foreground"><Amount value={a_year?.before_insurance} currency={code} why={text(today?.why_not)} /></p>
            {text(a_year?.after_insurance) !== null && <><p className="mt-1 text-[12px] text-muted-foreground">after insurance</p><p className="text-[14px] font-semibold text-foreground"><Amount value={a_year?.after_insurance} currency={code} /></p></>}
            {today?.whole_loss_known === false && <p className="mt-1 text-[12px] text-muted-foreground">A part of it is not known, so the true figure is higher or cannot be said.</p>}
          </div>
        </div>
      )}
      {event.some_ways_left_out === true && <p className={NOTE}>There are more ways than are drawn: the search stopped at its bound.</p>}
      {list(event.made_worse_by).length > 0 && <Notes of={list(event.made_worse_by).map((one) => `Makes it worse, and is no step of a way: ${nameOf(one)}`)} />}
    </div>
  );
}

/** What goes away, in one scenario, before insurance and after it; or that it is not known, in the words that came. */
function Away({ row, money, short = false }: { row: Doc; money: Money; short?: boolean }) {
  const gone = obj(inside(row, "at_most", "goes_away", "expected_loss_a_year")), { code, title } = money(row.scenario);
  if (gone === null) return <span className={short ? "block" : undefined}><Known value={text(row.says)?.replace(/\.$/, "") ?? null} /></span>;
  return <span className={short ? "block" : undefined} data-testid="goes-away">at most <Amount value={gone.before_insurance} currency={code} /> a year before insurance{text(gone.after_insurance) !== null && <>, <Amount value={gone.after_insurance} currency={code} /> after it</>}{short ? "" : <>, of “{title}”</>}</span>;
}
type Money = (scenario: unknown) => { code: string | null; title: string };

function OneRepair({ doc, money }: { doc: Doc; money: Money }) {
  const fewest = obj(doc.fewest_repairs), links = rowsOf(fewest?.links), ways = typeof fewest?.open_ways === "number" ? fewest.open_ways : null, takes = rowsOf(fewest?.takes_away);
  if (links.length === 0) return <p className="max-w-3xl text-lg font-semibold leading-relaxed text-foreground" data-testid="one-repair"><Known value={text(fewest?.says)} absent="Which repair cuts the most is not known." /></p>;
  const names = joined(links.map((one) => `“${text(one.says) ?? "a step without a name"}”`));
  return (
    <div className="max-w-3xl space-y-2" data-testid="one-repair">
      <p className="text-lg font-semibold leading-relaxed text-foreground">{links.length === 1 ? "One repair cuts" : `${links.length} repairs together cut`} {ways === null ? "every known open way" : ways === 1 ? "the one known open way" : `all ${ways} known open ways`}: {names}.</p>
      <p className={TEXT}>{fewest?.exact === true ? (links.length === 1 ? "" : "No fewer can. ") : `This is the best that was found; at least ${typeof fewest?.at_least === "number" ? fewest.at_least : "an unknown number"} are needed. `}{links.some((one) => one.kind === "authority") && "To cut a connection means to take it away or to guard it. Work that needs it can stop, and that is not weighed here."}</p>
      {takes.map((one, index) => <p key={index} className={TEXT}>What goes away: <Away row={one} money={money} />. <span className="text-muted-foreground">This is the most it can do, {one.effect === "measured" ? "by a measured effect" : "and it is assumed, not measured"}, if no way exists that nobody recorded.</span></p>)}
      {takes.length > 0 && <Modelled />}
    </div>
  );
}

function Repairs({ doc, money, at }: { doc: Doc; money: Money; at: At }) {
  const links = rowsOf(doc.links).filter((one) => typeof one.open_ways_that_end_with_it === "number" && one.open_ways_that_end_with_it > 0);
  if (links.length === 0) return null;
  return (
    <Panel title="What each repair would cut" id="cuts" says="A repair ends the ways that lead over it. Where another known way stays open, how much of the loss goes away is not known.">
      <Table testId="cuts-table" caption="Each step of an open way, by how many of these ways end with it" columns={["Repair this", "Open ways it ends", "What goes away in an average year", "A repair on your list"]}
        rows={links.map((one, index) => ({ key: text(one.link) ?? String(index), cells: [
          <><Known value={text(one.says)} /><span className={SMALL}>{one.kind === "authority" ? "a connection" : "a weakness"}</span></>,
          `${String(one.open_ways_that_end_with_it)} of ${typeof one.open_ways === "number" ? one.open_ways : "a number not known"}`,
          <>{rowsOf(one.if_repaired).map((held, turn) => <Away key={turn} row={held} money={money} short />)}</>,
          rowsOf(one.recorded_repairs).length === 0 ? <span className="text-muted-foreground">none on record</span> : <>{rowsOf(one.recorded_repairs).map((held, turn) => { const gone = obj(inside(held, "goes_away", "expected_loss_a_year")), { code } = money(held.scenario); return <span key={turn} className="block"><Known value={text(held.title)} />: <Amount value={gone?.before_insurance} currency={code} /> a year before insurance{text(gone?.after_insurance) !== null && <>, <Amount value={gone?.after_insurance} currency={code} /> after it</>}<span className={SMALL}>its effect is {text(held.effect) ?? "not known"}</span></span>; })}</>,
        ] }))} />
      <PageLink view="repairs" at={at}>Find the best repairs for a sum</PageLink>
    </Panel>
  );
}

export default function Paths({ at }: { at: At }) {
  const first = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/paths`], "the ways to each costly event");
  const read = useLonger(first, `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/paths`, "the ways");
  const doc = read.doc, openIn = (one: Doc) => rowsOf(one.events).some((event) => rowsOf(event.paths).some((way) => way.standing === "open")), served = rowsOf(doc?.scenarios), beside = obj(doc?.beside_the_ways), others = rowsOf(beside?.findings), cuts = new Set(rowsOf(inside(doc, "fewest_repairs", "links")).map((one) => text(one.link) ?? ""));
  // Those with an open way first; among these the order Athena-Backend gave.
  const scenarios = [...served.filter(openIn), ...served.filter((one) => !openIn(one))], links = new Map(rowsOf(doc?.links).map((one) => [one.link, text(one.says)]));
  const money: Money = (scenario) => { const held = scenarios.find((one) => one.scenario === scenario); return { code: text(held?.currency), title: text(held?.title) ?? "a scenario without a title" }; };
  const left = doc?.scenarios_not_looked_at;
  return (
    <>
      <Panel title="How does a weakness become a loss?" id="path" says="Each way starts at a recorded weakness and follows recorded connections to a costly event. The best repair is the one that most ways need.">
        {doc === null ? read.instead : scenarios.length === 0 ? <p className={TEXT} data-testid="no-scenario">No scenario is in force for this system, so no way to a costly event is known. That does not say that there is none.</p> : <OneRepair doc={doc} money={money} />}
      </Panel>
      {scenarios.map((one, index) => (
        <Panel key={text(one.scenario) ?? index} title={text(one.title) ?? "A scenario without a title"} id={`ways-${index}`} says={text(one.no_figures_because) !== null ? `No figure is shown: ${text(one.no_figures_because)}.` : undefined}>
          {obj(one.loss_today) !== null && <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground"><span>A bad year of this scenario today: <Amount value={inside(one, "loss_today", "bad_year", "before_insurance")} currency={text(one.currency)} /> before insurance{text(inside(one, "loss_today", "bad_year", "after_insurance")) !== null && <>, <Amount value={inside(one, "loss_today", "bad_year", "after_insurance")} currency={text(one.currency)} /> after it</>}.</span><Modelled /></p>}
          {rowsOf(one.events).map((event, turn) => <Fragment key={text(event.event) ?? turn}><Event event={event} code={text(one.currency)} title={rowsOf(one.events).length === 1 ? text(one.title) ?? "" : plainWord(event.trigger) ?? text(event.event) ?? ""} cuts={cuts} nameOf={(link) => links.get(link) ?? "a weakness that is not named here"} /></Fragment>)}
          {rowsOf(one.events).length === 0 && <p className={TEXT}>This scenario names no event, so no way is known.</p>}
        </Panel>
      ))}
      {doc !== null && <Repairs doc={doc} money={money} at={at} />}
      {doc !== null && (
        <Panel title="Beside these ways" id="beside">
          {others.length === 0 ? <p className={TEXT}>No other open finding lies on the way.</p> : <><p className={TEXT}><Known value={text(beside?.says)} /></p><ul className="space-y-1 text-[13px] text-foreground">{others.map((one, index) => <li key={text(one.finding) ?? index} className="rounded-lg border-2 border-dashed border-muted-foreground/70 p-2.5"><Known value={text(one.title)} /><span className={SMALL}>Not confirmed; {text(one.where) ?? "where it sits is not known"}, at {text(inside(one, "component", "name")) ?? "a component not named"}</span></li>)}</ul></>}
          {beside?.more === true && <p className={NOTE}>There are more of them than are listed here.</p>}
          {typeof left === "number" && left > 0 && <p className={NOTE}>{counted(left, "scenario was", "scenarios were")} not looked at: one answer holds ten.</p>}
          <OnDemand label="what this page does not say" testId="limitations">{() => <Notes of={list(doc.limitations).map(text)} />}</OnDemand>
        </Panel>
      )}
    </>
  );
}
