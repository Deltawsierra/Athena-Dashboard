/**
 * What falls together when one provider falls: the systems and safeguards that stand on it, and
 * what one outage of a day and one of a week would cost, each worked out by Athena-Backend from the
 * scenarios' own figures. Every total is "at least this much". What names no provider is listed as
 * not known. How often such an outage comes is not asked here, so nothing is said of a year.
 */
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { plainWord, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { NOTE } from "@/components/records/parts";
import { Known, Modelled, Notes, Panel, Priced, Table, TEXT, rowsOf, useRead, type ReadOf } from "./parts";

const LONG = [{ key: "day", words: "a day" }, { key: "week", words: "a week" }] as const;
const SMALL = "block text-[12px] font-normal text-muted-foreground";
const outageOf = (read: ReadOf, provider: unknown) => obj(rowsOf(read.doc?.providers).find((one) => one.provider === provider)?.outage);

/** One outage of one length: its totals, one for each currency, or why there is none. */
function Total({ outage, read }: { outage: Doc | null; read: ReadOf }) {
  if (read.doc === null) return <>{read.instead}</>;
  const totals = rowsOf(outage?.totals);
  if (totals.length === 0) return <p className={TEXT}>not known: {text(outage?.why) ?? "no scenario prices an outage of this provider"}</p>;
  return <>{totals.map((one, index) => <p key={index} className="text-xl font-semibold text-foreground"><span className="block text-[12px] font-normal text-muted-foreground">{text(one.reads_as) ?? "how to read it is not known"}</span><Priced value={inside(one, "one_outage", "base")} /></p>)}</>;
}

function Provider({ row, reads, index }: { row: Doc; reads: Record<"day" | "week", ReadOf>; index: number }) {
  const systems = rowsOf(row.systems), controls = rowsOf(row.controls_that_fall_with_it), day = outageOf(reads.day, row.provider), week = outageOf(reads.week, row.provider);
  const lossOf = (outage: Doc | null, system: unknown) => rowsOf(outage?.losses).filter((one) => one.system === system);
  const cell = (outage: Doc | null, system: Doc) => { const losses = lossOf(outage, system.system); return losses.length === 0 ? "not known: nobody priced it" : <>{losses.map((one, at) => <span key={at} className="block"><Priced value={inside(one, "gross_cash", "base")} />{one.counted === false && <span className={SMALL}>the same event as another, so not counted twice</span>}{list(one.unknown_costs).length > 0 && <span className={SMALL}>a part of its cost is not known</span>}</span>)}</>; };
  return (
    <Panel title={text(row.provider) ?? "A provider without a name"} id={`provider-${index}`} says={`${list(row.kinds).map(plainWord).filter(Boolean).join(", ") || "Kind not known"}. ${systems.length === 1 ? "1 system stands" : `${systems.length} systems stand`} on it.`}>
      <div className="grid gap-4 sm:grid-cols-2">{LONG.map(({ key, words }) => <div key={key} className="rounded-lg border border-border/60 p-3" data-testid={`down-${key}`}><h3 className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">Down for {words}<Modelled /></h3><Total outage={key === "day" ? day : week} read={reads[key]} /></div>)}</div>
      <Table testId="systems-table" caption="What stands on it, and what each system loses in the same event, before insurance" columns={["System", "Down for a day", "Down for a week", "A second provider on record"]}
        rows={systems.map((one, at) => { const second = list(inside(one, "second_provider", "recorded")); return { key: text(one.system) ?? String(at), cells: [
          <><Known value={text(one.name)} /><span className={SMALL}>{rowsOf(one.components).map((part) => text(part.name)).filter(Boolean).join(", ")}</span></>, cell(day, one), cell(week, one),
          second.length === 0 ? "none" : <>{second.map((held) => text(held) ?? text(obj(held)?.provider) ?? "not named").join(", ")}<span className={SMALL}>whether a change to it was ever tried: {plainWord(inside(one, "second_provider", "tried")) ?? "not known"}</span></>,
        ] }; })} />
      {controls.length > 0 && <div className="space-y-1" data-testid="controls"><h3 className="text-[13px] font-semibold text-foreground">Safeguards that stop in the same hour</h3><ul className="space-y-1 text-[13px] text-foreground">{controls.map((one, at) => <li key={at} className="flex flex-wrap items-center gap-2"><Chip tone="warning">falls too</Chip><span><Known value={text(one.control)} />, of {text(systems.find((held) => held.system === one.system)?.name) ?? "a system not named"}</span></li>)}</ul></div>}
      {[["day", day], ["week", week]].map(([key, outage]) => rowsOf(obj(outage)?.perhaps_twice).length > 0 && <p key={String(key)} className={NOTE}>Some of these losses may be one and the same, and may be counted twice for a {String(key)}.</p>)}
    </Panel>
  );
}

export default function OneProvider({ at }: { at: At }) {
  const day = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/provider-concentration`, { hours: "24", source: "a day, asked on this page" }], "what falls with one provider");
  const week = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/provider-concentration`, { hours: "168", source: "a week, asked on this page" }], "what falls with one provider", { enabled: day.over });
  const doc = day.doc, providers = rowsOf(doc?.providers), unknown = obj(doc?.not_known_what_it_depends_on), nameless = rowsOf(unknown?.systems), scenarios = list(unknown?.scenarios);
  return (
    <>
      <Panel title="What falls with one provider?" id="one-provider" says="When a provider your AI stands on is down, everything on it stops at the same time. This shows what stands on each, and what one outage would cost.">
        {doc === null ? day.instead : (
          <>
            {providers.length === 0 && <p className={TEXT} data-testid="no-provider">No record names a provider, so what would fall together is not known.</p>}
            <div data-testid="nameless"><h3 className="text-[13px] font-semibold text-foreground">Not known what it depends on</h3>{nameless.length + scenarios.length === 0 ? <p className={TEXT}>Every system that you can read names its provider.</p> : <ul className="list-disc pl-5 text-[13px] text-foreground">{nameless.map((one, at) => <li key={at}><Known value={text(one.name)} />: {text(one.why) ?? "why is not known"}</li>)}{scenarios.length > 0 && <li>{scenarios.length} scenario(s) price an outage and name no provider</li>}</ul>}</div>
            <p className={TEXT}>Every total here is {text(doc.every_total_is) ?? "to be read with care"}: {text(doc.because) ?? "why is not known"}.</p>
            <OnDemand label="how it was worked out" testId="rules">{() => <Notes of={list(doc.rules).map(text)} />}</OnDemand>
          </>
        )}
      </Panel>
      {providers.map((one, index) => <Provider key={text(one.provider) ?? index} row={one} reads={{ day, week }} index={index} />)}
    </>
  );
}
