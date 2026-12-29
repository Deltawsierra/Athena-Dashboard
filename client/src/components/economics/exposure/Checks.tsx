/**
 * What incidents really cost, and forecasts held against it. The ledger sums only what a second
 * person confirmed and what is final, and says beside each sum what is not in it. "Not yet" and
 * "too few to say anything about accuracy" are the ordinary state of a forecast and are drawn so.
 * Made-up periods only try the arithmetic: they stand apart, under their own heading.
 */
import { list, obj, text, type Doc } from "@/lib/economics";
import { percent, rate, type At } from "@/lib/exposure";
import { Chip, When } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { CARD, NOTE, counted, useForms, type Forms } from "@/components/records/parts";
import { whole } from "@/lib/assuranceRecords";
import { CompleteForm, ConfirmForm, ForecastForm, LossForm, recordedAs } from "./forms";
import { Amount, Between, Known, Notes, Panel, Table, TEXT, ToWaiting, economicsAt, useRead } from "./parts";

const rowsOf = (value: unknown): Doc[] => list(value).map((one) => obj(one) ?? {});

function Entry({ row, url, forms, at }: { row: Doc; url: string; forms: Forms; at: At | null }) {
  const uuid = text(row.uuid), key = `loss ${uuid}`, near = row.near_miss === true;
  const costs = Array.isArray(row.costs) ? rowsOf(row.costs) : null, back = Array.isArray(row.recovered) ? rowsOf(row.recovered) : null;
  const amount = (one: Doc) => (one.exact !== undefined ? <Amount value={one.exact} currency={text(one.currency)} /> : <Between value={{ exact: false, least: one.low, most: one.high }} currency={text(one.currency)} />);
  const amounts = (of: Doc[], name: string) => of.map((one, index) => <span key={index} className="block">{text(one[name]) ?? "not known"}: {amount(one)} ({(text(obj(one.source)?.kind) ?? "source not known").replace(/_/g, " ")})</span>);
  return (
    <li className={CARD} data-testid="loss-entry">
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">
        <When iso={text(row.happened_on)} absent="day not known" /> <Known value={text(row.what) ?? text(row.not_reported)} />
        {near ? <Chip tone="neutral">near miss, cost nothing</Chip> : <Chip tone={row.state === "final" ? "neutral" : "info"}>{row.state === "final" ? "final" : row.state === "open" ? "still open" : "state not known"}</Chip>}
        {text(row.corrected_by) !== null && <Chip tone="neutral">corrected by a later entry</Chip>}
      </p>
      {!near && <div className="grid gap-2 text-[12px] text-foreground md:grid-cols-2"><div><span className="text-muted-foreground">Cost</span>{costs === null ? <span className="block">not known</span> : amounts(costs, "for")}</div>
        <div><span className="text-muted-foreground">Came back</span>{back !== null ? amounts(back, "from") : <span className="block">{row.recovered === "none" ? "nothing" : "not known"}</span>}</div>
        {Array.isArray(row.planned) && <div><span className="text-muted-foreground">Planned, and in no sum of what was spent</span>{amounts(rowsOf(row.planned), "for")}</div>}</div>}
      <p className={NOTE}>Entered by <Known value={text(row.entered_by)} />; {text(row.confirmed_by) !== null ? `confirmed by ${text(row.confirmed_by)}` : "not confirmed by a second person, so in no sum"}.</p>
      {at !== null && text(row.confirmed_by) === null && <ToWaiting at={at} />}
      {at === null && uuid !== null && row.verified === true && text(row.confirmed_by) === null && (
        <OnDemand label="the confirmation by a second person" testId="confirm-loss" open={forms.open === key} onToggle={forms.toggle(key)}>
          {() => <ConfirmForm write={forms.form(key, `${url}/${encodeURIComponent(uuid)}/confirm`)} check="Compare what it says above with the papers it names." agree="I compared this entry with its papers, and it is right" />}
        </OnDemand>
      )}
    </li>
  );
}

/** What was planned beside what was spent, over the entries for which both are known. It is in no sum of the ledger. */
export function PlannedBesideSpent({ ledger }: { ledger: Doc }) {
  // An older Athena-Backend serves no `planned`, which says nothing of what was planned.
  if (!Array.isArray(ledger.planned)) return <p className={NOTE} data-testid="planned-not-served">What was planned beside what was spent is not known: this Athena-Backend does not keep it yet. A newer version does.</p>;
  const rows = rowsOf(ledger.planned);
  return (
    <div className="space-y-1" data-testid="planned-beside-spent">
      <h3 className="text-[13px] font-semibold text-foreground">Planned, beside what was spent</h3>
      {rows.length === 0 ? <p className={NOTE}>No confirmed entry says what was planned.</p> : (
        <Table testId="planned-table" caption={text(ledger.planned_rule) ?? "What is planned is in no sum of what was spent"} columns={["Year and kind", "Planned in all", "Where both are known: planned", "Spent", "Spent less planned"]}
          rows={rows.map((one, index) => { const code = text(one.currency), both = obj(one.both_known), why = <Known key="why" value={null} absent={`not known${text(one.not_known) === null ? "" : `: ${text(one.not_known)}`}`} />; return { key: String(index), cells: [
            <span key="of" className="inline-block min-w-[6.5rem]"><Known value={text(one.year)} />, <Known value={text(one.kind_label)} /></span>,
            <><Between value={one.planned} currency={code} /><span className="block text-[12px] text-muted-foreground">{whole(one.entries) === null ? "over a number of entries that is not known" : counted(whole(one.entries)!, "entry", "entries")}</span></>,
            both === null ? why : <><Between value={both.planned} currency={code} /><span className="block text-[12px] text-muted-foreground">{whole(both.entries) ?? "not known"} of {whole(one.entries) ?? "not known"} entries</span></>,
            both === null ? <Known key="spent" value={null} /> : <Between value={both.spent} currency={code} />,
            both === null ? <Known key="less" value={null} /> : <LessPlanned value={both.difference} currency={code} />,
          ] }; })} />
      )}
    </div>
  );
}
/** Spent less planned, its direction in words: a range may reach from under what was planned to over it. */
function LessPlanned({ value, currency }: { value: unknown; currency: string | null }) {
  const both = obj(value), edge = (one: unknown) => (typeof one !== "string" ? <Known value={null} /> : /^-?[0.]+$/.test(one) ? <>as planned</> : <><Amount value={one.replace(/^-/, "")} currency={currency} /> {one.startsWith("-") ? "under" : "over"}</>);
  return both === null ? <Known value={null} /> : both.exact === true ? edge(both.least) : <>{edge(both.least)} to {edge(both.most)}</>;
}

/** `at`: where what waits is shown in full and confirmed; null with an Athena-Backend that does not list it yet. */
function Ledger({ ledger, url, forms, at }: { ledger: Doc; url: string; forms: Forms; at: At | null }) {
  const sums = rowsOf(ledger.sums), left = rowsOf(ledger.left_out), near = rowsOf(ledger.near_misses), entries = rowsOf(ledger.entries), more = whole(ledger.entries_not_listed);
  return (
    <>
      {sums.length === 0 ? <p className={TEXT} data-testid="no-sums">No entry is confirmed and final, so there is no sum. That is not a sum of nothing.</p> : (
        <Table testId="sums-table" caption={text(ledger.rule) ?? "The sums of the ledger"} columns={["Year and kind", "Entries", "Cost", "Came back", "After what came back"]}
          rows={sums.map((one, index) => { const code = text(one.currency); return { key: String(index), cells: [
            <span key="of" className="inline-block min-w-[6.5rem]"><Known value={text(one.year)} />, <Known value={text(one.kind_label)} /></span>, whole(one.entries) ?? "not known",
            <><Between value={one.cost} currency={code} />{(whole(one.amounts_that_are_estimates) ?? 0) > 0 && <span className="block text-[12px] text-muted-foreground">{counted(whole(one.amounts_that_are_estimates)!, "amount is an estimate", "amounts are estimates")}</span>}</>,
            <><Between value={one.recovered} currency={code} />{text(one.in_other_currencies) !== null && <span className="block text-[12px] text-muted-foreground">{text(one.in_other_currencies)}</span>}</>, <Between key="after" value={one.after_recovery} currency={code} />,
          ] }; })} />
      )}
      <div className="space-y-1" data-testid="left-out">
        <h3 className="text-[13px] font-semibold text-foreground">Not in these sums</h3>
        {left.length === 0 ? <p className={NOTE}>Nothing that was entered is left out. A loss nobody entered is not known here.</p>
          : <Notes of={left.map((one) => `${text(one.year) ?? "year not known"}: ${counted(whole(one.entries) ?? 0, "entry", "entries")}, ${text(one.why) ?? "why is not known"}`)} />}
        {near.length > 0 && <Notes of={near.map((one) => `${text(one.year) ?? "year not known"}: ${counted(whole(one.entries) ?? 0, "near miss", "near misses")} (${(text(one.kind) ?? "kind not known").replace(/_/g, " ")}), which cost nothing`)} />}
      </div>
      <PlannedBesideSpent ledger={ledger} />
      {entries.length > 0 && <OnDemand label={`every entry (${entries.length})`} testId="loss-entries">{() => <ul className="space-y-3">{entries.map((one, index) => <Entry key={text(one.uuid) ?? index} row={one} url={url} forms={forms} at={at} />)}</ul>}</OnDemand>}
      {more !== null && more > 0 && <p className={NOTE}>{counted(more, "older entry is", "older entries are")} not listed here.</p>}
    </>
  );
}

function Forecast({ row, url, forms }: { row: Doc; url: string; forms: Forms }) {
  const forecast = obj(row.forecast), check = obj(row.check), period = obj(row.period), code = text(forecast?.currency), uuid = text(row.uuid), madeUp = row.origin === "made_up", key = `complete ${uuid}`;
  const checked = check?.state === "checked", over = madeUp || (text(period?.to) ?? "9999") < new Date().toISOString().slice(0, 10);
  return (
    <li className={CARD} data-testid="forecast" data-state={text(check?.state) ?? "not known"} data-origin={text(row.origin) ?? "not known"}>
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">
        <When iso={text(period?.from)} /> to <When iso={text(period?.to)} />{madeUp && <Chip tone="info">made up</Chip>}<Chip tone="neutral">{text(check?.state) ?? "not known"}</Chip>
      </p>
      <p className="text-[13px] text-foreground" data-testid="forecast-says"><Known value={text(check?.sentence)} /></p>
      <p className={NOTE}>Expected: {rate(forecast?.expected_events) ?? "an unknown number of"} events and <Amount value={forecast?.expected_loss} currency={code} />, <Known value={text(forecast?.measure)} />. The chance of no loss: {percent(forecast?.chance_of_no_loss) ?? "not known"}. Fixed by <Known value={text(row.fixed_by)} /> on <When iso={text(row.fixed_at)?.slice(0, 10) ?? null} />.</p>
      {text(row.why_not) !== null && <p className={NOTE}>Not counted: {text(row.why_not)}.</p>}
      <OnDemand label="the marks of this forecast" testId="forecast-marks">
        {() => <Table caption="Each mark: the amount that the period stays at or below in that share of the simulated periods" columns={["Mark", "Amount", "Simulated periods above it"]} rows={rowsOf(forecast?.marks).map((one, index) => ({ key: String(index), cells: [<Known key="m" value={text(one.mark)} />, <Amount key="a" value={one.amount} currency={code} />, percent(one.simulated_periods_above) ?? "not known"] }))} />}
      </OnDemand>
      {uuid !== null && !checked && over && (
        <OnDemand label="the statement that this period is complete" testId="complete-period" open={forms.open === key} onToggle={forms.toggle(key)}>
          {() => <CompleteForm madeUp={madeUp} write={forms.form(key, `${url}/${encodeURIComponent(uuid)}/complete`)} />}
        </OnDemand>
      )}
    </li>
  );
}

function Forecasts({ of, url, forms, none }: { of: Doc | null; url: string; forms: Forms; none: string }) {
  const all = obj(of?.over_all_periods), rows = rowsOf(of?.forecasts), marks = rowsOf(all?.marks), more = whole(of?.not_listed);
  if (of === null) return <p className={TEXT}>Not known: this part of the answer could not be read.</p>;
  return (
    <div className="space-y-3">
      {text(of.statement) !== null && <p className={TEXT}><strong>{text(of.statement)}</strong></p>}
      <p className={TEXT} data-testid="over-all">Over all finished periods: <Known value={text(all?.statement)} />.</p>
      {marks.length > 0 && <Table caption="How often a finished period lay above each mark. The interval says how far chance alone may move the share." columns={["Mark", "Should have been above", "Were above", "Interval for the share", "What that says"]}
        rows={marks.map((one, index) => { const [least, most] = list(one.fell_above).map(whole); return { key: String(index), cells: [
          <Known key="m" value={text(one.mark)} />, `${rate(one.should_have) ?? "not known"} of ${whole(one.of) ?? "not known"}`, least === undefined || least === null ? "not known" : most === least ? least : `${least} to ${most ?? "not known"}`,
          list(one.interval).map((edge) => percent(edge) ?? "not known").join(" to ") || "not known", <Known key="s" value={text(one.sentence)} />,
        ] }; })} />}
      {rows.length === 0 ? <p className={TEXT}>{none}</p> : <ul className="space-y-3">{rows.map((one, index) => <Forecast key={text(one.uuid) ?? index} row={one} url={url} forms={forms} />)}</ul>}
      {more !== null && more > 0 && <p className={NOTE}>{counted(more, "older one is", "older ones are")} not listed here.</p>}
    </div>
  );
}

export default function Checks({ at }: { at: At }) {
  const lossesAt = economicsAt(at.deployment, "losses"), forecastsAt = economicsAt(at.deployment, "forecasts");
  const losses = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/losses`], "the ledger of real losses"), forecasts = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/forecasts`], "the forecasts that were kept", { enabled: losses.over });
  const forms = useForms({ what: "this", recorded: recordedAs, feeds: [lossesAt, forecastsAt], refused: {} });
  return (
    <>
      {forms.became}
      <Panel title="What did incidents really cost?" id="losses" says="The ledger of real losses. An entry counts once a second person confirmed it and nothing about it is open any more. A correction is a new entry, and the old one stays.">
        {losses.doc === null ? losses.instead : <Ledger ledger={losses.doc} url={lossesAt} forms={forms} at={Array.isArray(losses.doc.waiting) ? at : null} />}
        {losses.doc !== null && <OnDemand label="the form for a new entry" testId="new-loss" open={forms.open === "new"} onToggle={forms.toggle("new")}>{() => <LossForm scenario={at.scenario} entries={rowsOf(losses.doc?.entries)} write={forms.form("new", lossesAt)} />}</OnDemand>}
      </Panel>
      <Panel title="What came of our forecasts?" id="forecasts" says="A forecast is fixed before its period begins and cannot be changed. When the period is over and two people have said that its ledger is complete, it is held against what happened. Until then the answer is “not yet”, and that is as it should be.">
        {forecasts.doc === null ? forecasts.instead : (
          <>
            <Forecasts of={obj(forecasts.doc.real)} url={forecastsAt} forms={forms} none="No forecast is fixed yet." />
            <OnDemand label="the form that fixes a forecast" testId="new-forecast" open={forms.open === "forecast"} onToggle={forms.toggle("forecast")}>{() => <ForecastForm scenario={at.scenario} write={forms.form("forecast", forecastsAt)} />}</OnDemand>
            {Array.isArray(forecasts.doc.waiting) ? list(forecasts.doc.waiting).length > 0 && <ToWaiting at={at} /> : <OnDemand label="the confirmation of a statement that a period is complete" testId="confirm-period" open={forms.open === "period"} onToggle={forms.toggle("period")}>
              {() => <ConfirmForm byNumber write={(number) => forms.form("period", `${forecastsAt}/complete/${encodeURIComponent(number)}/confirm`)} check="Athena-Backend does not list these statements here. Ask the person who made it for its number, and for what it says." agree="I know what this statement says, and the ledger of its period is complete" />}
            </OnDemand>}
          </>
        )}
      </Panel>
      {forecasts.doc !== null && rowsOf(obj(forecasts.doc.made_up)?.forecasts).length > 0 && (
        <div className="rounded-xl border-2 border-dashed border-border p-2" data-testid="made-up">
          <Panel title="Made-up periods" id="made-up-periods" says="These periods never happened. They only show how the arithmetic works, and they are never counted with real ones."><Forecasts of={obj(forecasts.doc.made_up)} url={forecastsAt} forms={forms} none="None." /></Panel>
        </div>
      )}
    </>
  );
}
