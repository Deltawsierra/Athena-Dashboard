/**
 * One outage in the customer's own counted orders (athena-backend assurance/records/outage_orders.py), and the form
 * an administrator hands them in with (server/own-orders.ts).
 *
 * THE WORDS AND NUMBERS ARE THE BACKEND'S. Nothing is worked out, rounded or added up here: a served number is only
 * turned into a length on the chart. "not known", an hour not counted and 0 look different. Each limit stands beside
 * the figure it limits, and none is folded away. An hour not counted is a gap, never a bar of no length.
 *
 * The file is read here only to hold it to the backend's size; every line of it is the backend's to judge.
 * No Stop is on these parts or waits for them.
 */
import { useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { ORDERS_FILE_BYTES, ORDERS_MOST_ROWS, ORDERS_SAMPLE_NAME, ORDERS_SAMPLE_PATH } from "@shared/own-orders";
import { BUTTON, FIELD, Labelled, NOTE, WARN, useAdmin } from "@/components/records/parts";
import { Absent, Moment } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import { Table } from "@/components/economics/exposure/parts";
import AppFileLink from "@/components/AppFileLink";
import { list, obj, text, type Doc } from "@/lib/economics";
import { whole } from "@/lib/assuranceRecords";
import { FromBackend, Pager, useStored } from "./FromTheBackend";

const ROUTES: Array<[string, string]> = [["normal", "The normal way"], ["fallback", "The fallback way"], ["unknown", "Way not known"]];
/** Told apart without color: solid, striped, dotted. */
const FILL: Record<string, React.CSSProperties> = {
  normal: { background: "hsl(var(--chart-4))" },
  fallback: { background: "repeating-linear-gradient(135deg, hsl(var(--chart-3)) 0 4px, transparent 4px 6px)", border: "1px solid hsl(var(--chart-3))" },
  unknown: { background: "radial-gradient(hsl(var(--foreground)) 1.5px, transparent 2px) 0 0 / 6px 6px", border: "1px solid hsl(var(--foreground))" },
};
const BAND: React.CSSProperties = { background: "hsl(var(--muted-foreground) / 0.22)", borderLeft: "2px solid hsl(var(--muted-foreground))", borderRight: "2px solid hsl(var(--muted-foreground))" };

const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** The backend's sentence for why a part has no number. */
const whyOf = (from: Doc, part: Doc | null) => {
  const why = text(part?.why);
  return why === null ? null : text(obj(from.why_in_words)?.[why]) ?? why;
};

/** The limits beside one figure. A limit this console does not place stands beside what is missing. */
const PLACED: Record<string, string> = {
  fell_in_it: "missing", may_come_later: "missing", ordinary_unless_named: "usual", rising: "usual", falling: "usual", an_unusual_day: "usual",
  fallback_before: "usual", hours_not_counted: "hours", fallback_not_counted: "done", normal_not_counted: "done",
};
function Limits({ from, at }: { from: Doc; at: string }) {
  const here = list(from.limits).map(obj).filter((one) => (PLACED[text(one?.key) ?? ""] ?? "missing") === at);
  return here.length === 0 ? null : (
    <ul className="space-y-1 border-l-2 border-amber-400/70 pl-2 text-[12px] leading-relaxed text-foreground" data-testid={`limits-${at}`}>
      {here.map((one, i) => <li key={i}>{text(one?.says) ?? "A limit that could not be read."}</li>)}
    </ul>
  );
}

/** A served sentence as the figure: one that reads "not known" is drawn as absent. */
function Reads({ part }: { part: Doc | null }) {
  const reads = text(part?.reads);
  return reads === null || reads.startsWith("not known") ? <Absent>{reads ?? "not known"}</Absent> : <span className="text-[14px] font-medium text-foreground [overflow-wrap:anywhere]">{reads}</span>;
}

function Figure({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5 rounded-lg border border-border/60 p-3" data-testid={`own-${id}`}>
      <h5 className="text-[12px] font-semibold text-muted-foreground">{title}</h5>
      {children}
    </section>
  );
}

/** Done by route beside what is usual, and the hours nobody counted as a gap of their own. The table holds the same. */
function Chart({ from }: { from: Doc }) {
  const done = obj(from.done), usual = obj(from.usual), elsewhere = obj(from.usual_in_hours_not_counted), hours = obj(from.hours);
  const missing = number(hours?.not_counted) ?? 0;
  const top = Math.max(1, ...[number(done?.all), number(usual?.high), number(elsewhere?.high)].map((one) => one ?? 0));
  const share = (value: number) => (100 * value) / top;
  const band = (part: Doc | null) => {
    const low = number(part?.low), middle = number(part?.middle), high = number(part?.high);
    return low === null || high === null ? null : (
      <>
        <div aria-hidden="true" className="absolute inset-y-0" style={{ ...BAND, left: `${share(low)}%`, width: `${share(high - low)}%`, minWidth: 2 }} data-band={`${low}-${high}`} />
        {middle !== null && <div aria-hidden="true" className="absolute inset-y-0 w-px bg-foreground" style={{ left: `${share(middle)}%` }} />}
      </>
    );
  };
  return (
    <figure className="space-y-2" data-testid="orders-chart">
      <div role="img" aria-label={`${text(from.says) ?? "What was done beside what is usual."} The table below holds the same.`} className="space-y-2">
        <p className={NOTE}>Counted hours of the outage: done by way, over the band of what is usual.</p>
        <div className="relative h-8 rounded border border-border/60">
          {band(usual)}
          <div className="absolute inset-y-2 left-0 right-0 flex gap-[2px]">
            {ROUTES.map(([key]) => {
              const orders = number(obj(done?.[key])?.orders);
              return orders === null || orders === 0 ? null : <div key={key} style={{ ...FILL[key], width: `${share(orders)}%` }} data-route={key} />;
            })}
          </div>
        </div>
        {missing > 0 && (
          <>
            <p className={NOTE}>Hours not counted: a gap, not zero.</p>
            <div className="relative flex h-8 items-center justify-center rounded border-2 border-dashed border-muted-foreground/70" data-testid="gap">
              {band(elsewhere)}
              <span className="relative rounded bg-card px-2 text-[11px] font-semibold text-foreground">not counted</span>
            </div>
          </>
        )}
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        {ROUTES.map(([key, label]) => <span key={key} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5" style={FILL[key]} />{label}</span>)}
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5" style={BAND} />Usual, lowest to highest, with the middle</span>
      </figcaption>
    </figure>
  );
}

/** The chart's table. It wraps on a phone, so nothing is off the side. */
const Narrow = ({ rows }: { rows: ReadonlyArray<readonly [string, ReactNode]> }) => (
  <table className="w-full border-collapse text-left text-[13px] [overflow-wrap:anywhere]" data-testid="own-table">
    <caption className="pb-1 text-left text-[12px] text-muted-foreground">The counted hours of the outage</caption>
    <thead className="sr-only"><tr><th scope="col">What</th><th scope="col">Orders</th></tr></thead>
    <tbody>{rows.map(([label, cell]) => <tr key={label} className="border-t border-border/50"><th scope="row" className="w-2/5 py-2 pr-2 align-top font-medium text-foreground">{label}</th><td className="py-2 align-top text-foreground">{cell}</td></tr>)}</tbody>
  </table>
);

export function OrdersAnswer({ from }: { from: Doc }) {
  const done = obj(from.done), usual = obj(from.usual), missing = obj(from.missing), kept = obj(from.kept_going), back = obj(from.back_to_usual);
  const worth = obj(from.value_of_what_is_missing), hours = obj(from.hours), elsewhere = obj(from.usual_in_hours_not_counted);
  const notOrdinary = list(from.not_ordinary).map(text).join(", ");
  const because = text(from.because);
  const why = (part: Doc | null) => (whyOf(from, part) === null ? null : <p className={NOTE}>Why: {whyOf(from, part)}.</p>);
  return (
    <div className="space-y-2" data-testid="own-orders">
      <p className={NOTE}>From {text(from.standing) ?? "orders whose standing was not said"}. Time zone {text(from.time_zone) ?? "not known"}. {whole(from.rows) ?? "An unknown number of"} rows, from <Moment iso={text(from.counted_from)} /> to <Moment iso={text(from.counted_to)} />.{notOrdinary !== "" && ` Days named as out of the ordinary: ${notOrdinary}.`}</p>
      <p className="text-[13px] text-foreground" data-testid="own-says">{text(from.says) ?? "not known"}</p>
      {hours !== null && (
        <Figure title="Hours of the outage" id="hours">
          <p className="text-[13px] text-foreground">{whole(hours.touched) ?? "not known"} touched, {whole(hours.counted) ?? "not known"} counted, <strong>{whole(hours.not_counted) ?? "not known"} not counted</strong>, {whole(hours.with_an_order) ?? "not known"} with an order.</p>
          {elsewhere !== null && <><p className="text-[12px] text-muted-foreground">Usual in the hours not counted: <Reads part={elsewhere} /></p>{why(elsewhere)}</>}
          <Limits from={from} at="hours" />
        </Figure>
      )}
      {because === null && done !== null && (
        <>
          <Chart from={from} />
          <Figure title="Done, by way" id="done">
            <Narrow rows={[
              ...ROUTES.map(([key, label]) => [label, <Reads key="r" part={obj(done[key])} />] as const),
              ["All ways", whole(done.all) === null ? <Absent>not known</Absent> : String(done.all)],
              ["Usual for those hours", <Reads key="r" part={usual} />],
              ["Hours not counted", whole(hours?.not_counted) === 0 ? "none" : <span key="r">not counted; usual there: <Reads part={elsewhere} /></span>],
            ]} />
            <Limits from={from} at="done" />
          </Figure>
          <div className="grid gap-2 md:grid-cols-2">
            <Figure title="Usual" id="usual">
              <p><Reads part={usual} /></p>{why(usual)}
              {text(usual?.method) !== null && <p className={NOTE}>{text(usual?.method)}</p>}
              <Limits from={from} at="usual" />
            </Figure>
            <Figure title="Missing" id="missing"><p><Reads part={missing} /></p>{why(missing)}<Limits from={from} at="missing" /></Figure>
            <Figure title="How far the business went on" id="kept">
              <p><Reads part={kept} /></p>{why(kept)}
              <p className={NOTE}>Of what is usual in the counted hours only.</p>
            </Figure>
          </div>
        </>
      )}
      {back !== null && (
        <Figure title="When it was usual again" id="back">
          <p><Reads part={back} /></p>{why(back)}
          {text(back.method) !== null && <p className={NOTE}>{text(back.method)}</p>}
        </Figure>
      )}
      {because === null && done !== null && (
        <Figure title="What is missing, at your own value for one order" id="value">
          {worth === null ? <p><Absent>not given: no value of one order was handed in</Absent></p> : (
            <>
              <p><Reads part={worth} /></p>{why(worth)}
              <p className="text-[12px] leading-relaxed text-foreground">{text(worth.says)}</p>
              <p className={NOTE}>Whose value: {text(worth.whose) ?? "not said"}.</p>
            </>
          )}
        </Figure>
      )}
      {(because !== null || done === null) && list(from.limits).length > 0 && ["missing", "usual", "done"].map((at) => <Limits key={at} from={from} at={at} />)}
    </div>
  );
}

function HandedRows({ deployment, outage }: { deployment: string; outage: string }) {
  const [offset, setOffset] = useState(0);
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/outages/${encodeURIComponent(outage)}/orders`, { offset }]);
  return (
    <FromBackend read={read} what="the counted hours">{(answer) => (
      <div className="space-y-2">
        {text(answer.because) !== null && <p className={WARN}>{text(answer.because)}</p>}
        <Table testId="own-rows" caption="An hour with no row was not counted" columns={["Hour (UTC)", "Way", "Orders"]}
          rows={list(answer.rows).map(obj).map((row, i) => ({ key: String(i), cells: [text(row?.hour) ?? "not known", text(row?.route) ?? "not known", whole(row?.count) ?? "not known"] }))} />
        <Pager answer={answer} offset={offset} onOffset={setOffset} />
      </div>
    )}</FromBackend>
  );
}

const REFUSED = {
  supersedes_not_head: "Somebody recorded another version of this outage in between, so nothing was recorded. It is being read again: look at it, then hand this in again.",
};

/** A file or typed rows, held to the backend's size here and judged there. */
export function fileProblem(file: string): string | null {
  if (file.trim() === "") return "Type the rows, or open the file.";
  if (new Blob([file]).size > ORDERS_FILE_BYTES) return "A file of orders is at most 1 MiB.";
  const rows = file.split(/\r\n|\r|\n/).filter((line) => line !== "").length - 1;
  return rows > ORDERS_MOST_ROWS ? "A file of orders holds at most 10,000 rows." : null;
}

function HandIn({ deployment, outage, digest, orders, zone }: { deployment: string; outage: string; digest: string; orders: Doc | null; zone: string }) {
  const given = obj(orders?.value_per_order);
  const [form, setForm] = useState({
    file: "", zone: text(orders?.time_zone) ?? zone, days: list(orders?.not_ordinary).map(text).join(", "),
    amount: text(given?.amount) ?? "", currency: text(given?.currency) ?? "", why: "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const write = useRecordWrite<Record<string, unknown>>({
    what: "these orders", recorded: "Recorded. The answer above is read from these orders.", refused: REFUSED, changed: ["supersedes_not_head"],
    feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/outages`, onRecorded: () => setForm((now) => ({ ...now, file: "", why: "" })),
    send: (body) => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/outages/${encodeURIComponent(outage)}/orders`, body],
  });
  const put = (field: keyof typeof form) => (event: { target: { value: string } }) => { setForm({ ...form, [field]: event.target.value }); setProblem(null); };
  const open = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    if (file.size > ORDERS_FILE_BYTES) return setProblem("A file of orders is at most 1 MiB.");
    file.text().then((words) => { setForm((now) => ({ ...now, file: words })); setProblem(null); }, () => setProblem("This file could not be read."));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const days = form.days.split(/[\s,;]+/).filter((day) => day !== ""), amount = form.amount.trim(), currency = form.currency.trim().toUpperCase();
    const wrong = fileProblem(form.file) ?? (form.zone.trim() === "" ? "Name the time zone, as Europe/Berlin." : null)
      ?? ((amount === "") !== (currency === "") ? "Give the value of one order with its currency, or neither." : null)
      ?? (form.why.trim() === "" ? "Say why these orders are handed in." : null);
    setProblem(wrong);
    if (wrong !== null) return;
    write.send({
      file: form.file,
      said: {
        time_zone: form.zone.trim(), why: form.why.trim(), supersedes: digest,
        ...(days.length === 0 ? {} : { not_ordinary: days }), ...(amount === "" ? {} : { value_per_order: { amount, currency } }),
      },
    });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="hand-in">
      <p className={NOTE}>One line for each hour and way: time,route,count. The route is normal, fallback or unknown. An hour with no order is written with 0. An hour nobody counted is left out. Count the weeks before too: they say what is usual.{orders !== null && " This takes the place of every row handed in before."}</p>
      <div className="flex flex-wrap gap-2">
        <label className={`${BUTTON} cursor-pointer focus-within:ring-2 focus-within:ring-ring`}>Open a CSV file<input type="file" accept="text/*" className="sr-only" onChange={open} data-testid="hand-in-file" /></label>
        <AppFileLink path={ORDERS_SAMPLE_PATH} fileName={ORDERS_SAMPLE_NAME} className={BUTTON} testId="orders-sample">Download a small sample</AppFileLink>
      </div>
      <Labelled label="The rows, typed or from the file"><textarea className={`${FIELD} h-32 font-mono`} spellCheck={false} placeholder={"time,route,count\n2026-12-01T09:00,fallback,6"} value={form.file} onChange={put("file")} data-testid="hand-in-rows" /></Labelled>
      <div className="grid gap-2 sm:grid-cols-2">
        <Labelled label="Time zone"><input className={FIELD} placeholder="Europe/Berlin" value={form.zone} onChange={put("zone")} data-testid="hand-in-zone" /></Labelled>
        <Labelled label="Days out of the ordinary, such as holidays (2026-12-24)"><input className={FIELD} value={form.days} onChange={put("days")} /></Labelled>
        <Labelled label="Your own value of one order (may be left out)"><input className={FIELD} inputMode="decimal" placeholder="38.50" value={form.amount} onChange={put("amount")} /></Labelled>
        <Labelled label="Currency"><input className={FIELD} maxLength={3} placeholder="EUR" value={form.currency} onChange={put("currency")} /></Labelled>
      </div>
      <Labelled label="Why they are handed in"><input className={FIELD} maxLength={1000} value={form.why} onChange={put("why")} data-testid="hand-in-why" /></Labelled>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Hand in the orders"}</button>
      <WhatBecame said={write.said} testId="hand-in-became" />
    </form>
  );
}

/** The customer's own orders of one outage. `deployment` null: a sample, which reads and writes nothing. */
export default function OwnOrders({ deployment, outage, fresh = null }: { deployment: string | null; outage: Doc; fresh?: Fresh | null }) {
  const orders = obj(outage.from_orders), id = text(outage.outage), digest = text(obj(outage.word)?.digest);
  return (
    <div className="space-y-2 border-t border-border/60 pt-2">
      <h4 className="text-[13px] font-semibold text-foreground">In the customer's own orders</h4>
      {orders === null ? <p className={NOTE} data-testid="no-orders">No counted orders have been handed in for this outage.</p> : <OrdersAnswer from={orders} />}
      {deployment !== null && id !== null && <Forms deployment={deployment} outage={id} digest={digest} orders={orders} fresh={fresh !== null && fresh.outage === id ? fresh : null} />}
    </div>
  );
}

/** The outage just stated here: its form opens by itself, with the zone its times were given in. */
export interface Fresh { outage: string; zone: string }

function Forms({ deployment, outage, digest, orders, fresh }: { deployment: string; outage: string; digest: string | null; orders: Doc | null; fresh: Fresh | null }) {
  // Open by itself for the outage just stated, whether its row or that word arrives first; after that as the person leaves it.
  const admin = useAdmin(), [chosen, setOpen] = useState<boolean | null>(null), open = chosen ?? fresh !== null;
  return (
    <>
      {orders !== null && <OnDemand label="the counted hours handed in" testId="own-rows-open">{() => <HandedRows deployment={deployment} outage={outage} />}</OnDemand>}
      {admin && digest !== null && <OnDemand label="the form to hand in orders" testId="hand-in-open" open={open} onToggle={setOpen}>{() => <HandIn deployment={deployment} outage={outage} digest={digest} orders={orders} zone={fresh?.zone ?? ""} />}</OnDemand>}
    </>
  );
}
