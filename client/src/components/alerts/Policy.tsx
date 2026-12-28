/**
 * What an alert may do by itself (athena-engine engine/alert_policy.py): four kinds of evidence, and for each what
 * may be done without a person, where, for how long at most, and what it costs when it is wrong. One sentence says
 * first whether a text match can refuse somebody today.
 *
 * A change past the shipped row, and leaving the table, wait for a second person with another key and another name.
 * This console holds one key, so what it asked for is agreed to elsewhere: the page says so before the press, and the
 * engine refuses it from here in its own words. No Stop reads the table, and nothing here holds or frees an address.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BellRing } from "lucide-react";
import { ALERT_ACTIONS, ALERT_KINDS, ALERT_SECONDS_MOST } from "@shared/engine-lists";
import { known, sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, useAdmin } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Moment, Section } from "@/components/authority/parts";
import { EngineRead, WhatBecame, useEngineWrite } from "@/components/kept/parts";

export const DOES: Record<string, string> = { note: "write it down", slow_down: "slow the requests down", hold_address: "refuse one address for a while" };
const WORD = "word_in_request", THE_TABLE = "the table";
type Write = ReturnType<typeof useEngineWrite>;
const words = (may: unknown): string => list(may).map((one) => known(DOES, text(one)) ?? "something this console does not know").join(", ");
const upTo = (seconds: unknown): string => { const most = whole(seconds); return most === null ? "for a time that is not known" : most === 0 ? "" : `for at most ${most.toLocaleString("en-US")} seconds`; };

/** Whether a text match can refuse somebody today: `no` only where the table was taken and its first row allows a note and nothing else. */
export function textMatchRefuses(answer: Doc): "yes" | "no" | "not_known" {
  if (answer.taken === false) return "yes";
  const row = list(answer.table).map(obj).find((one) => one?.kind === WORD), may = Array.isArray(row?.may) ? row.may : null;
  return answer.taken === true && may !== null && may.length > 0 && may.every((one) => one === "note") ? "no" : "not_known";
}
const TODAY: Record<ReturnType<typeof textMatchRefuses>, string> = {
  yes: "Yes: today a text match in a request can refuse somebody. Nobody has taken this table, so the gateway decides as it did before.",
  no: "No: a text match in a request refuses nobody today. The gateway keeps to this table.",
  not_known: "Whether a text match in a request can refuse somebody today is not known.",
};

function RowForm({ row, write }: { row: Doc; write: Write }) {
  const kind = text(row.kind)!, shipped = obj(row.shipped), mayNow = list(row.may).map(text), [may, setMay] = useState<string[]>(mayNow.filter((one): one is string => one !== null)), [seconds, setSeconds] = useState(String(whole(row.at_most_seconds) ?? 0)), [because, setBecause] = useState("");
  const holds = may.includes("hold_address"), asked = holds ? (/^[0-9]{1,5}$/.test(seconds.trim()) ? Number(seconds) : null) : 0;
  const past = may.some((one) => !list(shipped?.may).includes(one)) || (asked !== null && asked > (whole(shipped?.at_most_seconds) ?? 0));
  const ready = may.length > 0 && asked !== null && asked <= ALERT_SECONDS_MOST && (!holds || asked > 0) && because.trim() !== "";
  return (
    <form className="space-y-2" data-testid="policy-form" onSubmit={(event) => { event.preventDefault(); if (ready) write.send("/api/engine/alert-policy", { kind, may: ALERT_ACTIONS.filter((one) => may.includes(one)), seconds: asked, because: because.trim() }); }}>
      <div className="flex flex-wrap gap-4">{ALERT_ACTIONS.map((one) => <label key={one} className="flex items-center gap-2 text-[13px] text-foreground"><input type="checkbox" checked={may.includes(one)} disabled={write.pending} onChange={(event) => setMay(event.target.checked ? [...may, one] : may.filter((each) => each !== one))} data-testid={`may-${one}`} />{DOES[one]}</label>)}</div>
      {holds && <Labelled label="Refuse an address for at most how many seconds"><input className={FIELD} inputMode="numeric" value={seconds} disabled={write.pending} onChange={(event) => setSeconds(event.target.value)} data-testid="policy-seconds" /></Labelled>}
      <Labelled label="Why"><input className={FIELD} value={because} maxLength={500} disabled={write.pending} onChange={(event) => setBecause(event.target.value)} data-testid="policy-because" /></Labelled>
      {past && <p className={WARN} data-testid="policy-past">This goes past the row as it comes. It waits up to 7 days for a second person, with another key than this console&apos;s and another name.</p>}
      <button type="submit" className={BUTTON} disabled={write.pending || !ready}>{write.pending ? "Sending…" : past ? "Ask for this" : "Put it in force"}</button>
    </form>
  );
}

function TableForm({ leave, write }: { leave: boolean; write: Write }) {
  const [because, setBecause] = useState("");
  return (
    <form className="space-y-2" data-testid={leave ? "leave-form" : "take-form"} onSubmit={(event) => { event.preventDefault(); if (because.trim() !== "") write.send(leave ? "/api/engine/alert-policy/leave" : "/api/engine/alert-policy/take", { because: because.trim() }); }}>
      <p className={NOTE}>{leave ? "Without the table a word in a request can refuse somebody again. So it waits up to 7 days for a second person, with another key than this console's and another name." : "From then on a word in a request refuses nobody, and the gateway keeps to the table. An address that is refused already is let in again at its own time."}</p>
      <Labelled label="Why"><input className={FIELD} value={because} maxLength={500} disabled={write.pending} onChange={(event) => setBecause(event.target.value)} /></Labelled>
      <button type="submit" className={BUTTON} disabled={write.pending || because.trim() === ""} data-testid={leave ? "button-leave" : "button-take"}>{leave ? "Ask to leave the table" : "Take the table"}</button>
    </form>
  );
}

/** A change on record, in one line: which row, and what it asks for. */
const asks = (one: Doc, table: Doc[]): string => {
  if (one.kind === THE_TABLE) return list(one.may).includes("left") ? "Leave the table" : "Take the table";
  return `${text(table.find((row) => row.kind === one.kind)?.label) ?? "A row this console does not know"}: ${words(one.may)}${upTo(one.seconds) === "" ? "" : `, ${upTo(one.seconds)}`}`;
};

export function PolicyView({ answer, admin }: { answer: Doc; admin: boolean }) {
  const write = useEngineWrite("alert-policy", "The engine recorded it. The table is read again from it: a change past the row as it comes waits below."), table = list(answer.table).map(obj).filter((one): one is Doc => one !== null);
  const today = textMatchRefuses(answer), waiting = list(answer.waiting).map(obj), changes = list(answer.changes).map(obj), last = changes.find((one) => one?.kind === THE_TABLE && one.state === "in force");
  return (
    <div className="space-y-4">
      <p className={today === "no" ? "rounded-md border border-border bg-surface-1/50 p-3 text-[15px] font-semibold text-foreground" : "rounded-md border border-sev-medium/50 bg-sev-medium/10 p-3 text-[15px] font-semibold text-foreground"} data-testid="text-match-today" data-today={today}>{TODAY[today]}</p>
      <Fact label="Who took it">{last ? <><Say value={last.by_name} />, <Moment iso={text(last.at)} />: {sentence(text(last.because) ?? "why was not said")}</> : answer.taken === false ? "Nobody." : "Not known: it is not among the changes that were served."}</Fact>
      <WhatBecame became={write.became} />
      {waiting.length > 0 && (
        <section className="space-y-2" data-testid="policy-waiting">
          <h3 className="text-[13px] font-semibold text-foreground">Waiting for a second person</h3>
          <ul className="space-y-2">{waiting.map((one, i) => {
            const id = whole(one?.id);
            return one === null ? <li key={i} className={WARN}>A change that could not be read.</li> : (
              <li key={id ?? i} className={CARD}>
                <p className="text-[13px] font-medium text-foreground">{asks(one, table)}</p>
                <p className={NOTE}>Asked for by <Say value={one.by_name} />, <Moment iso={text(one.at)} />: {sentence(text(one.because) ?? "why was not said")} It is not in force.</p>
                {admin && id !== null && <div className="flex flex-wrap gap-2">
                  <button type="button" className={BUTTON} disabled={write.pending} data-testid="button-agree" onClick={() => write.send(`/api/engine/alert-policy/waiting/${id}`, { agrees: true })}>Agree, in my name</button>
                  <button type="button" className={BUTTON} disabled={write.pending} data-testid="button-refuse" onClick={() => write.send(`/api/engine/alert-policy/waiting/${id}`, { agrees: false })}>Say no</button>
                </div>}
                {admin && <p className={NOTE}>The engine takes a yes only from another key than the one that asked. What was asked for from this console is agreed to with another operator key.</p>}
              </li>
            );
          })}</ul>
        </section>
      )}
      <ul className="space-y-3">
        {table.map((row, i) => {
          const kind = text(row.kind), holds = upTo(row.at_most_seconds);
          return (
            <li key={kind ?? i} className={CARD} data-testid="policy-row" data-kind={kind ?? ""}>
              <h3 className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-foreground"><Say value={row.label} /> {answer.taken !== true ? <Chip tone="warning">{answer.taken === false ? "not in force: nobody took the table" : "not known whether it is in force"}</Chip> : null}</h3>
              <p className={NOTE}><Say value={row.shows} absent="What it shows was not said." /></p>
              <Fact label="By itself"><span className="font-medium text-foreground">{words(row.may) || "not known"}{holds === "" ? "" : `, ${holds}`}</span></Fact>
              <Fact label="Where"><Say value={row.where} /></Fact>
              <Fact label="When it is wrong"><Say value={row.costs} /></Fact>
              <Fact label="Used by"><Say value={row.used_by} /></Fact>
              {kind === WORD && <p className={NOTE}>Nobody can add more to this row, and no two people can.</p>}
              {admin && kind !== null && kind !== WORD && (ALERT_KINDS as readonly string[]).includes(kind) && <OnDemand label="the form to change it" testId="policy-change">{() => <RowForm key={JSON.stringify([row.may, row.at_most_seconds])} row={row} write={write} />}</OnDemand>}
            </li>
          );
        })}
      </ul>
      <p className="text-[13px] text-foreground">Everything else waits for a person. No address is refused without an end, and none is refused a stop or a sign-in.</p>
      {admin && typeof answer.taken === "boolean" && <OnDemand label={answer.taken ? "the form to leave the table" : "the form to take the table"} testId="policy-table">{() => <TableForm leave={answer.taken === true} write={write} />}</OnDemand>}
      {changes.length > 0 && <OnDemand label="who changed what" testId="policy-changes">{() => <ul className="space-y-1">{changes.map((one, i) => <li key={i} className={NOTE}>{one === null ? "A change that could not be read." : <><Moment iso={text(one.at)} />: {asks(one, table)}, by <Say value={one.by_name} />. {sentence(text(one.state) ?? "what became of it is not known")}{text(one.second_name) ? <> Answered by <Say value={one.second_name} />.</> : null}</>}</li>)}{answer.more_changes === true && <li className={WARN}>There are older ones that are not listed.</li>}</ul>}</OnDemand>}
    </div>
  );
}

export default function Policy() {
  const admin = useAdmin(), query = useQuery<unknown>({ queryKey: ["/api/engine/alert-policy"], retry: false });
  return <Section title="What an alert may do by itself" icon={<BellRing className="h-4 w-4 text-primary" />} testId="policy-section"><EngineRead query={query} what="what an alert may do by itself">{(answer) => <PolicyView answer={answer} admin={admin} />}</EngineRead></Section>;
}
