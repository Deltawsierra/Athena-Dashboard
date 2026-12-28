/**
 * Better or worse: two results held against each other, and more than two over time. Every word and
 * every reason is the service's. "Cannot be said" is a word of its own here and never drawn like
 * "stayed". Results that may not be compared stand under each other, with the reason.
 */
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { Panel, TH, WhatAResultMeans } from "../parts";
import { FIELD, LABEL } from "./Fields";
import { countWords, notCome, productWords, secondsWords, timesWords, whenWords, BY_HAND, type Compared, type Measure, type Result } from "./model";
import OverTime from "./OverTime";
import { CountsList, NotTheSameCopy, ResultName, VerdictWord } from "./ResultParts";

const valueWords = ({ id }: Measure, value: Measure["before"]): string =>
  value === null ? "Not counted" : Array.isArray(value) ? timesWords(value) : typeof value === "number" ? (id === "times" ? `Usually ${secondsWords(value)}` : String(value)) : countWords(value);
const optionWords = (one: Result): string => `${productWords(one.product)}, ${whenWords(one)}, version ${one.version}${one.how === BY_HAND ? ", entered by hand" : ""}`;

function MeasuresTable({ measures, before, after }: { measures: Measure[]; before: Result; after: Result }) {
  const small = "mb-0.5 block text-xs text-muted-foreground md:hidden";
  return (
    <table role="table" className="block w-full md:table" data-testid="compared">
      <caption className="sr-only">{productWords(after.product)} held against {productWords(before.product)}</caption>
      <thead className="hidden border-b border-border md:table-header-group">
        <tr>
          <th scope="col" className={cn(TH, "pl-0")}>What was counted</th><th scope="col" className={TH}>Before</th><th scope="col" className={TH}>Now</th>
          <th scope="col" className={TH}>Better or worse</th><th scope="col" className={TH}>Why</th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="block divide-y divide-border/60 md:table-row-group">
        {measures.map((one) => (
          <tr role="row" key={one.id} className="grid grid-cols-2 gap-x-4 gap-y-2 py-4 md:table-row md:py-0" data-testid={`measure-${one.id}`}>
            <th role="rowheader" scope="row" className="col-span-2 text-left align-top text-[15px] font-medium text-foreground first-letter:uppercase md:table-cell md:w-[22%] md:py-3.5 md:pr-3">{one.what}</th>
            <td role="cell" className="align-top text-sm tabular-nums md:table-cell md:px-3 md:py-3.5"><span className={small}>Before</span>{valueWords(one, one.before)}</td>
            <td role="cell" className="align-top text-sm font-medium tabular-nums md:table-cell md:px-3 md:py-3.5"><span className={small}>Now</span>{valueWords(one, one.after)}</td>
            <td role="cell" className="col-span-2 align-top md:table-cell md:px-3 md:py-2.5"><VerdictWord word={one.word} /></td>
            <td role="cell" className="col-span-2 align-top text-sm leading-relaxed text-muted-foreground md:table-cell md:w-[38%] md:px-3 md:py-3.5">{one.why}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Results that may not be held against the base: each with the reason first, then its own counts. */
function Apart({ held }: { held: Compared }) {
  const found = (id: string) => held.results.find((one) => one.id === id);
  if (held.not_compared.length === 0) return null;
  return (
    <div className="space-y-5" data-testid="not-compared">
      {held.not_compared.map(({ result, why }) => {
        const one = found(result);
        return one && (
          <div key={result} className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
            <div className="text-sm leading-relaxed text-foreground">
              <p className="font-medium">Not compared, because</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">{why.map((words) => <li key={words}>{words}</li>)}</ul>
            </div>
            <ResultName result={one} />
            <CountsList result={one} />
          </div>
        );
      })}
    </div>
  );
}

export default function BetterOrWorse({ id, finished }: { id: string; finished: Result[] }) {
  const [chosen, setChosen] = useState<{ before?: string; after?: string }>({});
  const [all, setAll] = useState(false);
  const fields = useId();
  const has = (name: string | undefined) => finished.find((one) => one.id === name);
  // The last two, until somebody chooses others.
  const after = has(chosen.after) ?? finished[0];
  const before = has(chosen.before) ?? finished.find((one) => one.id !== after?.id);
  // Over time: the newest ten, held against the oldest of those that are of a kind with the newest. Whether they may be compared the service says.
  const ten = finished.slice(0, 10).reverse();
  const first = ten.find((one) => one.version === finished[0]?.version && one.how === finished[0].how && one.copy === finished[0].copy);
  const ids = all && first ? [first.id, ...ten.filter((one) => one !== first).map((one) => one.id)] : [before?.id ?? "", after?.id ?? ""];
  const read = useQuery<Compared>({
    queryKey: [`/api/replicas/saved/${id}/compare`, { results: ids.join(",") }],
    enabled: before !== undefined && before.id !== after.id, staleTime: 60_000,
  });
  if (before === undefined) {
    return <Panel title="Better or worse"><p className="text-sm text-muted-foreground" data-testid="too-few-to-compare">It takes two finished results. There {finished.length === 1 ? "is one" : "is none"} so far.</p></Panel>;
  }
  const held = read.data;
  const base = held?.results.find((one) => one.id === held.base);
  const pair = held?.compared[0];
  const other = held?.results.find((one) => one.id === pair?.result);
  const pick = (name: "before" | "after", words: string, value: string, not: string) => (
    <label className={LABEL} htmlFor={`${fields}-${name}`}>{words}
      <select id={`${fields}-${name}`} className={cn(FIELD, "mt-1.5")} value={value} onChange={(e) => setChosen({ before: before.id, after: after.id, [name]: e.target.value })} data-testid={`select-${name}`}>
        {finished.map((one) => <option key={one.id} value={one.id} disabled={one.id === not}>{optionWords(one)}</option>)}
      </select>
    </label>
  );
  const changed = (held?.results ?? []).filter((one) => one.same_copy === false);
  return (
    <Panel title="Better or worse" about={all ? "The newest ten results over time, held against the first of them." : "The newer result held against the one before. Choose any other two."} testId="better-or-worse">
      <div className="space-y-5">
        {finished.length > 2 && (
          <div className="inline-grid grid-cols-2 gap-1 rounded-lg border border-border bg-background/60 p-1" role="group" aria-label="How many results">
            {([[false, "Two results"], [true, "All over time"]] as const).map(([value, words]) => (
              <button key={words} type="button" aria-pressed={all === value} onClick={() => setAll(value)} data-testid={value ? "show-over-time" : "show-two"}
                className={cn("rounded-md px-4 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", all === value ? "bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>{words}</button>
            ))}
          </div>
        )}
        {!all && <div className="grid gap-4 md:grid-cols-2">{pick("before", "Before", before.id, after.id)}{pick("after", "Now", after.id, before.id)}</div>}
        {changed.map((one) => <NotTheSameCopy key={one.id} said={one.copy_said} which={`${productWords(one.product)}, ${whenWords(one)}`} />)}
        <div aria-live="polite" className="space-y-5">
          {read.isError ? <p className="text-sm text-foreground">{notCome(read.error, "the comparison")}</p>
            : held === undefined || base === undefined ? <p className="text-sm text-muted-foreground">Holding them against each other…</p>
              : all ? <OverTime held={held} base={base} />
                : pair && other ? <MeasuresTable measures={pair.measures} before={base} after={other} />
                  : <div className="space-y-3"><ResultName result={base} /><CountsList result={base} /></div>}
          {held && <Apart held={held} />}
          {held && held.compared.length > 0 && (
            <ul className="space-y-1 border-l-2 border-border pl-4 text-sm leading-relaxed text-muted-foreground" data-testid="notes">
              {Array.from(new Set(held.compared.flatMap((one) => one.notes))).map((one) => <li key={one}>{one}</li>)}
            </ul>
          )}
          {held && <WhatAResultMeans sentences={held.transfer} />}
        </div>
      </div>
    </Panel>
  );
}
