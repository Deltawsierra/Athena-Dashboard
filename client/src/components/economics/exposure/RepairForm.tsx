/**
 * A new list of repairs somebody could buy: for each its cost, what it lowers and by how much, and
 * the two questions nobody may leave open. An amount and a share are sent as the text that was
 * typed. No effect entered here is taken as measured: that needs a retest, and is recorded on
 * Athena-Backend.
 */
import { useState } from "react";
import { obj, text } from "@/lib/economics";
import type { FormWrite } from "@/components/records/parts";
import { BUTTON, CARD, FIELD, Labelled, NOTE } from "@/components/records/parts";
import { AMOUNT, Form, UUID, chanceFrom } from "./forms";
import { rowsOf, useRead } from "./parts";

const EMPTY = { title: "", scenario: "", low: "", base: "", high: "", yearly: "", said: "", days: "", lowers: "", least: "", likely: "", most: "", why: "", protection: "", approval: "", needs: "", excludes: "", finding: "" };
type Row = typeof EMPTY;
const MOST = 24, GRID = "grid gap-2 md:grid-cols-3";
const YES_NO = { "": "Choose one", no: "no", yes: "yes" };
/** "30" percent as "0.3", and "0" and "100" too: an effect may be nothing or everything. */
const share = (typed: string) => (/^0+(\.0+)?$/.test(typed) ? "0" : /^100(\.0+)?$/.test(typed) ? "1" : chanceFrom(typed));
const keyOf = (index: number) => `option-${index + 1}`;

function problemOf(row: Row, index: number): string | null {
  const at = `Option ${index + 1}: `;
  if (row.title.trim() === "" || row.scenario === "") return `${at}say what it is, and which loss it lowers.`;
  if ([row.low, row.base, row.high, row.yearly].some((one) => !AMOUNT.test(one.trim())) || row.said.trim() === "") return `${at}say each cost in digits alone, and where the costs are from. Where it costs nothing each year, say 0.`;
  if (!/^[0-9]{1,4}$/.test(row.days) || Number(row.days) > 3650) return `${at}say after how many days it works.`;
  if (row.lowers === "" || [row.least, row.likely, row.most].some((one) => share(one.trim()) === null) || row.why.trim() === "") return `${at}say what it lowers, by how many percent, and why you think so.`;
  if (row.protection === "" || row.approval === "") return `${at}say whether it lowers a protection and whether it removes a human approval.`;
  return row.finding.trim() !== "" && !UUID.test(row.finding.trim()) ? `${at}give the number of the finding whole, or leave it out.` : null;
}

export default function RepairForm({ deployment, write }: { deployment: string; write: FormWrite }) {
  const listed = useRead(["/api/economics/scenarios", { deployment }], "the scenarios of this deployment"), scenarios = rowsOf(listed.doc?.scenarios).filter((one) => text(one.uuid) !== null);
  const [rows, setRows] = useState<Row[]>([EMPTY]), [currency, setCurrency] = useState(""), [problem, setProblem] = useState<string | null>(null);
  const put = (at: number, part: Partial<Row>) => { setRows(rows.map((row, index) => (index === at ? { ...row, ...part } : row))); setProblem(null); };
  const send = () => {
    const wrong = !/^[A-Z]{3}$/.test(currency.trim().toUpperCase()) ? "Say the currency by its three letters, as USD." : rows.map(problemOf).find((one) => one !== null) ?? null;
    if (wrong !== null) return setProblem(wrong);
    const today = new Date().toISOString().slice(0, 10), from = (said: string, source: string) => ({ source_type: source, evidence_ref: said.trim(), effective_date: today });
    write.send({ options: rows.map((row, index) => {
      const money = (low: string, base: string, high: string) => ({ unit: "money", currency: currency.trim().toUpperCase(), low: low.trim(), base: base.trim(), high: high.trim(), ...from(row.said, "CUSTOMER_PROVIDED") });
      return {
        key: keyOf(index), scenario: row.scenario, lowers_a_protection: row.protection === "yes", removes_a_human_approval: row.approval === "yes",
        option: { title: row.title.trim(), implementation_cost: money(row.low, row.base, row.high), recurring_cost: money(row.yearly, row.yearly, row.yearly), time_to_implement_days: Number(row.days),
          control_effect: { [row.lowers]: { unit: "ratio", low: share(row.least.trim()), base: share(row.likely.trim()), high: share(row.most.trim()), ...from(row.why, "EXPERT_ESTIMATE") } } },
        ...(row.needs === "" ? {} : { needs: [row.needs] }), ...(row.excludes === "" ? {} : { excludes: [row.excludes] }), ...(row.finding.trim() === "" ? {} : { repairs: [{ kind: "finding", id: row.finding.trim() }] }),
      };
    }) });
  };
  if (listed.doc === null) return <>{listed.instead}</>;
  if (scenarios.length === 0) return <p className={NOTE}>No scenario is recorded for this deployment. A repair lowers the loss of a scenario, so record one first.</p>;
  const losses = { "": "Choose one", ...Object.fromEntries(scenarios.map((one) => [text(one.uuid)!, `${text(one.title) ?? "a scenario without a title"}${obj(one.latest_exposure_run) === null ? " (never run)" : ""}`])) };
  return (
    <Form write={write} problem={problem} onSend={send} button="Record this list" testId="list-form">
      <p className={NOTE}>A list is kept as it was entered. To change one, enter a new list.</p>
      <div className={GRID}><Labelled label="Currency of every cost, by its three letters"><input className={FIELD} value={currency} maxLength={3} disabled={write.pending} autoComplete="off" onChange={(event) => { setCurrency(event.target.value); setProblem(null); }} data-testid="field-currency" /></Labelled></div>
      {rows.map((row, at) => {
        const input = (name: keyof Row, label: string, most = 24) => <Labelled label={label}><input className={FIELD} value={row[name]} maxLength={most} disabled={write.pending} autoComplete="off" onChange={(event) => put(at, { [name]: event.target.value })} data-testid={`field-${name}-${at}`} /></Labelled>;
        const select = (name: keyof Row, label: string, options: Record<string, string>) => <Labelled label={label}><select className={FIELD} value={row[name]} disabled={write.pending} onChange={(event) => put(at, { [name]: event.target.value })} data-testid={`field-${name}-${at}`}>{Object.entries(options).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>;
        const others = { "": "none", ...Object.fromEntries(rows.flatMap((one, index) => (index === at ? [] : [[keyOf(index), `Option ${index + 1}${one.title.trim() === "" ? "" : `: ${one.title.trim()}`}`]]))) };
        return (
          <fieldset key={at} className={CARD} data-testid="option-fields">
            <legend className="px-1 text-[13px] font-semibold text-foreground">Option {at + 1}</legend>
            <div className={GRID}>
              {input("title", "What it is", 200)}{select("scenario", "The loss it lowers", losses)}{input("days", "It works after how many days", 4)}
              {input("low", "Cost once, at the least")}{input("base", "Cost once, most likely")}{input("high", "Cost once, at the most")}
              {input("yearly", "Cost each year")}{input("said", "Where the costs are from", 300)}{select("lowers", "It lowers", { "": "Choose one", magnitude_reduction: "how much each loss costs", frequency_reduction: "how often it happens" })}
              {input("least", "By how many percent, at the least", 8)}{input("likely", "By how many percent, most likely", 8)}{input("most", "By how many percent, at the most", 8)}
              {input("why", "Why you think so", 300)}{select("protection", "Does it lower a protection?", YES_NO)}{select("approval", "Does it remove a human approval?", YES_NO)}
              {rows.length > 1 && select("needs", "It needs", others)}{rows.length > 1 && select("excludes", "It cannot go together with", others)}{input("finding", "Number of the finding it repairs, if any", 40)}
            </div>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        {rows.length < MOST && <button type="button" className={BUTTON} disabled={write.pending} onClick={() => setRows([...rows, EMPTY])} data-testid="button-add-option">Add an option</button>}
        {rows.length > 1 && <button type="button" className={BUTTON} disabled={write.pending} onClick={() => setRows(rows.slice(0, -1).map((row) => ({ ...row, needs: row.needs === keyOf(rows.length - 1) ? "" : row.needs, excludes: row.excludes === keyOf(rows.length - 1) ? "" : row.excludes })))} data-testid="button-drop-option">Take the last one out</button>}
      </div>
    </Form>
  );
}
