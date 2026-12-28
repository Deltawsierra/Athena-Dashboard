/**
 * What waits for a second person, in one place: lines, losses, statements that a period is
 * complete, and drafts of incidents of others. Each is opened in full before it can be confirmed.
 * What is confirmed is the row that was read: its digest goes along, and where the row is another
 * by now Athena-Backend refuses it and it is read again. Whoever entered it is told that somebody
 * else has to, and is offered no button. Everything a person typed is shown, whatever it is called.
 */
import type { ReactNode } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, percent, plainWord, type At } from "@/lib/exposure";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, CARD, NOTE, counted, useForms, type FormWrite } from "@/components/records/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { Drafts } from "./Others";
import { Amount, Known, Panel, TEXT, rowsOf, useRead, type ReadOf } from "./parts";

export const CHANGED = { stated_read_differs: "It changed since you read it, and nothing was confirmed. It is shown here again as it is now: read it again, and then confirm it." };

const LABEL: Record<string, string> = {
  chance: "The accepted chance", amount: "That a year costs more than", measure: "Counted", why: "Why", from: "From", what: "What happened", kind: "Kind", happened_on: "It happened on", state: "How it stands",
  near_miss: "A near miss", costs: "What it cost", recovered: "What came back", for: "Paid for", source: "What shows it", said: "Which paper", exact: "Amount", low: "At the least", high: "At the most", events: "How many events", cost: "What they cost together", period: "Period", currency: "Currency",
};
/** What belongs to one part stands under it: set in on a narrow screen, where every part is one below the other. */
const INNER = "border-l border-border pl-3 sm:border-0 sm:pl-0";
const MONEY = new Set(["amount", "exact", "low", "high"]);

/** Whatever was stated, each part under its name: a part this page has no word for is shown under its own. */
export function Stated({ of, currency = null }: { of: Doc; currency?: string | null }) {
  const code = text(of.currency) ?? currency, money = Object.keys(of).some((key) => MONEY.has(key));
  const shown = (key: string, value: unknown): ReactNode => {
    if (value === null) return "not stated";
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (Array.isArray(value)) return value.length === 0 ? "none" : <ul className="space-y-2">{value.map((one, index) => <li key={index} className={obj(one) !== null ? INNER : undefined}>{obj(one) !== null ? <Stated of={obj(one)!} currency={code} /> : shown(key, one)}</li>)}</ul>;
    if (obj(value) !== null) return <div className={INNER}><Stated of={obj(value)!} currency={code} /></div>;
    if (key === "chance") return percent(value) ?? "not known";
    if (MONEY.has(key) && typeof value === "string") return code === null ? <>{value} (currency not stated)</> : <Amount value={value} currency={code} />;
    const said = String(value);
    return dayInWords(said) ?? (key === "kind" || key === "state" || key === "measure" || key === "recovered" ? said.replace(/_/g, " ") : said);
  };
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-[minmax(9rem,auto)_1fr]">
      {Object.entries(of).filter(([key]) => !(key === "currency" && money)).map(([key, value]) => (
        <div key={key} className="contents"><dt className="text-muted-foreground">{LABEL[key] ?? key.replace(/_/g, " ")}</dt><dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">{shown(key, value)}</dd></div>
      ))}
    </dl>
  );
}

function ConfirmRead({ write, digest }: { write: FormWrite; digest: string }) {
  return (
    <div className="space-y-2 border-t border-border/60 pt-3">
      <p className={NOTE}>Compare it with the papers it names. Your confirmation is recorded with your name, and only for what stands above.</p>
      <button type="button" className={BUTTON} disabled={write.busy} onClick={() => write.send({ digest })} data-testid="button-confirm-read">{write.pending ? "Sending…" : "Confirm what I read"}</button>
      <WhatBecame said={write.said} testId="form-said" />
    </div>
  );
}

function Item({ row, what, about, open, onToggle, write }: { row: Doc; what: string; about: ReactNode; open: boolean; onToggle: (now: boolean) => void; write: FormWrite }) {
  const digest = text(row.digest), stated = obj(row.stated), yours = row.yours, earlier = text(row.replaces) ?? text(row.corrects);
  return (
    <li className={CARD} data-testid="waits">
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">{what}{yours === true && <Chip tone="neutral">you entered this</Chip>}{row.origin === "made_up" && <Chip tone="info">made up</Chip>}</p>
      <p className="text-[13px] text-foreground">{about}</p>
      <p className={NOTE}>Entered by <Known value={text(row.by)} />, {dayInWords(row.at) ?? "on a day that is not known"}. {yours === true ? <span data-testid="somebody-else">Somebody else has to confirm it: nobody confirms what they entered. Until then it does not count.</span> : "It does not count yet."}</p>
      <OnDemand label="all of it" testId="read-in-full" open={open} onToggle={onToggle}>
        {() => (
          <div className="space-y-3">
            {stated === null ? <p className={TEXT}>Not known: what was entered could not be read, so it cannot be confirmed here.</p> : <Stated of={stated} />}
            {row.scenario !== undefined && <p className={NOTE}>It is for {text(row.scenario) === null ? "the whole system, or names no scenario" : <>the scenario with the number <span className="break-all">{text(row.scenario)}</span></>}.{earlier !== null && <> It takes the place of the entry with the number <span className="break-all">{earlier}</span>.</>}</p>}
            {stated !== null && digest !== null && yours === false && <ConfirmRead write={write} digest={digest} />}
            {stated !== null && yours !== true && (yours !== false || digest === null) && <p className={NOTE}>Whether you may confirm it is not known, so no button is offered.</p>}
          </div>
        )}
      </OnDemand>
    </li>
  );
}

export default function Waiting({ at }: { at: At }) {
  const root = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/`;
  const lines = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/tolerance`], "the lines somebody accepts");
  const losses = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/losses`], "the ledger of real losses", { enabled: lines.over });
  const periods = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/forecasts`], "the forecasts that were kept", { enabled: losses.over });
  const forms = useForms({ what: "this confirmation", recorded: "Confirmed, and recorded by Athena-Backend. It counts from now on.", feeds: [root, "/api/economics/report"], refused: CHANGED, changed: Object.keys(CHANGED) });
  const parts: Array<{ key: string; title: string; none: string; read: ReadOf; what: string; about: (row: Doc) => ReactNode; confirm: (uuid: string) => string }> = [
    { key: "line", title: "Lines", none: "No line waits.", read: lines, what: "An accepted line", confirm: (uuid) => `${root}tolerance/${encodeURIComponent(uuid)}/confirm`,
      about: (row) => { const said = obj(row.stated); return <>A chance of {percent(said?.chance) ?? "not known"} that a year costs more than <Amount value={said?.amount} currency={text(said?.currency)} /> <Known value={plainWord(said?.measure)} /></>; } },
    { key: "loss", title: "Losses", none: "No entry of the ledger waits.", read: losses, what: "An entry of the ledger", confirm: (uuid) => `${root}losses/${encodeURIComponent(uuid)}/confirm`,
      about: (row) => { const said = obj(row.stated); return <><Known value={text(said?.what)} />, {dayInWords(said?.happened_on) ?? "day not known"}</>; } },
    { key: "period", title: "Periods stated complete", none: "No statement about a period waits.", read: periods, what: "A statement that a period is complete", confirm: (uuid) => `${root}forecasts/complete/${encodeURIComponent(uuid)}/confirm`,
      about: (row) => { const period = obj(row.period); return <>From {dayInWords(period?.from) ?? "a day not known"} to {dayInWords(period?.to) ?? "a day not known"}{text(row.statement) !== null && <span className="block text-[12px] text-muted-foreground">{text(row.statement)}</span>}</>; } },
  ];
  const { open, toggle } = forms, all = parts.flatMap(({ key, read }) => rowsOf(read.doc?.waiting).map((row) => `${key} ${text(row.uuid)}`));
  // What was open and waits no more, as somebody else confirmed it, is closed: what became of a confirmation is then said above.
  // Done while drawing, for the state is this component's own: it is drawn once more, with nothing open.
  if (open !== null && periods.over && !all.includes(open)) toggle(open)(false);
  return (
    <>
      <Panel title="What waits for a second person" id="waiting" says="One person enters a figure, and another confirms it. Until then it counts nowhere. Open each one, read all of it, and confirm only what you have checked.">
        {forms.became}
        {parts.map(({ key, title, none, read, what, about, confirm }) => (
          <section key={key} className="space-y-2" aria-labelledby={`waits-${key}`} data-testid={`waits-${key}`}>
            <h3 id={`waits-${key}`} className="text-[13px] font-semibold text-foreground">{title}{Array.isArray(read.doc?.waiting) && list(read.doc.waiting).length > 0 ? `: ${counted(list(read.doc.waiting).length, "waits", "wait")}` : ""}</h3>
            {read.doc === null ? read.instead : !Array.isArray(read.doc.waiting) ? <p className={NOTE} data-testid="not-listed">Not known: this Athena-Backend does not list yet what waits here.</p>
              : read.doc.waiting.length === 0 ? <p className={NOTE}>{none}</p> : (
                <ul className="space-y-3">{rowsOf(read.doc.waiting).map((row, index) => { const uuid = text(row.uuid) ?? "0", name = `${key} ${uuid}`; return <Item key={text(row.uuid) ?? index} row={row} what={what} about={about(row)} open={open === name} onToggle={toggle(name)} write={forms.form(name, confirm(uuid))} />; })}</ul>
              )}
          </section>
        ))}
        <section className="space-y-1" aria-labelledby="waits-policy"><h3 id="waits-policy" className="text-[13px] font-semibold text-foreground">Policies</h3><p className={NOTE}>None can wait here. What somebody enters about the wording of a policy counts at once, by their name, and Athena-Backend asks no second person for it.</p></section>
      </Panel>
      <Drafts enabled={periods.over} />
    </>
  );
}
