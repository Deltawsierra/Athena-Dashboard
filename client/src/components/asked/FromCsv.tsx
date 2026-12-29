/**
 * A CSV export read into one list of a record (athena-engine `/api/ask/from-csv`), for a question that takes a record.
 * The engine reads it and keeps nothing. EACH ROW THAT WAS NOT READ IS SHOWN WITH ITS REASON BEFORE anything goes into
 * the box, and what is put in says how many rows it lacks. Nothing is asked until the person asks the question.
 */
import { useState, type ChangeEvent } from "react";
import { LOGS_MOST } from "@shared/engine-lists";
import { useQuestion } from "@/components/alerts/Asked";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";

export interface CsvInto { record: "supplier-reach" | "authority" | "loaded"; into: Array<{ list: string; label: string; fields: string }> }
/** "who = Account", one to a line, as {who: "Account"}; null where a line is in no such form. */
export function columnsOf(words: string): Record<string, string> | null {
  const pairs = words.split("\n").map((line) => line.trim()).filter((line) => line !== "").map((line) => /^([a-z_][a-z_.]*)\s*=\s*(.+)$/.exec(line));
  return pairs.length === 0 || pairs.some((one) => one === null) ? null : Object.fromEntries(pairs.map((one) => [one![1], one![2].trim()]));
}

export function RowsRead({ made }: { made: Doc }) {
  const left = list(made.rows_not_read).map(obj), unread = whole(made.not_read);
  return (
    <div className="space-y-2" data-testid="csv-read">
      <p className="text-[13px] font-semibold text-foreground">{whole(made.read) ?? "An unknown number"} of {whole(made.rows) ?? "an unknown number of"} rows read{unread === null ? ". How many were not is not known." : unread === 0 ? "." : `, ${unread} not:`}</p>
      {left.length > 0 && <ul className="max-h-48 list-disc space-y-1 overflow-auto pl-5 text-[12px] text-amber-400 [overflow-wrap:anywhere]" data-testid="rows-not-read">{left.map((one, i) => <li key={i}>{one?.row === 0 ? "The titles" : `Row ${whole(one?.row) ?? "not known"}`}{text(one?.field) !== null && `, ${text(one?.field)}`}: {sentence(text(one?.why) ?? "why was not said")}</li>)}</ul>}
      {unread !== null && unread > left.length && <p className={WARN}>{unread - left.length} more rows were not read and are not listed.</p>}
      {text(made.cannot_tell) !== null && <p className={NOTE}>{text(made.cannot_tell)}</p>}
    </div>
  );
}

export default function FromCsv({ takes, onRead }: { takes: CsvInto; onRead: (list: string, rows: unknown[]) => string | null }) {
  const { pending, error, answer, ask } = useQuestion("/api/engine/asked/from-csv");
  const [into, setInto] = useState(takes.into[0].list), [csv, setCsv] = useState(""), [columns, setColumns] = useState(""), [every, setEvery] = useState(""), [zone, setZone] = useState(""), [problem, setProblem] = useState<string | null>(null), [put, setPut] = useState(false);
  const chosen = takes.into.find((one) => one.list === into)!, outer = obj(answer?.answer), made = obj(outer?.answer), rows = made === null ? null : made[text(made.into) ?? ""];
  const change = (set: (words: string) => void) => (event: { target: { value: string } }) => { set(event.target.value); setProblem(null); };
  const open = (event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; event.target.value = ""; if (file === undefined) return; if (file.size > LOGS_MOST) return setProblem("This file is larger than one question takes."); file.text().then(setCsv, () => setProblem("This file could not be read.")); };
  const read = () => {
    const named = columnsOf(columns), same = every.trim() === "" ? {} : columnsOf(every);
    if (csv.trim() === "") return setProblem("Paste the export first, or open the file.");
    if (named === null || same === null) return setProblem("Name each column as field = title, one to a line, as in: who = Account");
    setProblem(null); setPut(false);
    ask({ record: takes.record, into, export: csv, columns: named, ...(every.trim() === "" ? {} : { on_every_row: same }), ...(zone.trim() === "" ? {} : { times_without_a_zone_are_in: zone.trim() }) });
  };
  return (
    <details className={NOTE} data-testid="from-csv">
      <summary className="cursor-pointer font-medium text-foreground">Read it from a CSV export</summary>
      <div className="mt-2 space-y-2 rounded-lg border border-border/60 p-3">
        <Labelled label="What each row is"><select className={FIELD} value={into} onChange={change(setInto)}>{takes.into.map((one) => <option key={one.list} value={one.list}>{one.label}</option>)}</select></Labelled>
        <Labelled label="The export, with its titles in the first line"><textarea className={`${FIELD} h-28 font-mono`} spellCheck={false} value={csv} onChange={change(setCsv)} data-testid="csv-export" /></Labelled>
        <label className={`${BUTTON} inline-block cursor-pointer focus-within:ring-2 focus-within:ring-ring`}>Open a CSV file<input type="file" accept="text/*" className="sr-only" onChange={open} /></label>
        <div className="grid gap-2 md:grid-cols-2">
          <Labelled label="Which column holds what, one to a line"><textarea className={`${FIELD} h-24 font-mono`} spellCheck={false} placeholder={"who = Account\non = System"} value={columns} onChange={change(setColumns)} data-testid="csv-columns" /></Labelled>
          <Labelled label="What is the same on every row, if anything"><textarea className={`${FIELD} h-24 font-mono`} spellCheck={false} placeholder="origin = configured" value={every} onChange={change(setEvery)} /></Labelled>
        </div>
        <p>Fields: {chosen.fields}.</p>
        <Labelled label="The time zone of times that name none"><input className={FIELD} placeholder="America/New_York" value={zone} onChange={change(setZone)} /></Labelled>
        {problem !== null && <p role="alert" className={WARN}>{problem}</p>}{error !== null && <p role="alert" className={WARN}>{error}</p>}
        <button type="button" className={BUTTON} disabled={pending} onClick={read} data-testid="csv-ask">{pending ? "Reading…" : "Read the rows"}</button>
        {answer !== null && made === null && <p className={WARN}>Not worked out. {text(outer?.page) ?? "The engine did not say why."}</p>}
        {made !== null && <><RowsRead made={made} />
          {!Array.isArray(rows) ? <p className={WARN}>The rows that were read are not in the answer.</p> : <button type="button" className={BUTTON} disabled={rows.length === 0} onClick={() => { const why = onRead(text(made.into)!, rows); setProblem(why); setPut(why === null); }} data-testid="csv-put">Put {rows.length} into the record</button>}
          {put && <p role="status" className="text-foreground">They are in the box, in place of its {text(made.into)}.{(whole(made.not_read) ?? 1) > 0 ? " The rows that were not read are not." : ""}</p>}</>}
      </div>
    </details>
  );
}
