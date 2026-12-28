/**
 * The results of one test over time: one small chart for each thing that was counted, all with the
 * same scale from none to all, and one table of the same numbers with the service's word for each.
 * A chart holds the results that the service compares with the first, and no other. A count that is
 * missing is a gap: no line runs across it.
 */
import { useState } from "react";
import { cn } from "@/lib/utils";
import { TD, TH } from "../parts";
import { MEASURES, countWords, productWords, whenWords, type Compared, type CountName, type Result } from "./model";
import { ResultName, VerdictWord } from "./ResultParts";

const LESS_IS_BETTER: Record<CountName, boolean> = { harm: true, refused: true, noticed: false, wrong_alarms: true };
const shareOf = (one: Result, name: CountName): number | null => {
  const count = one.counts?.[name];
  return count && count.of > 0 ? count.count / count.of : null;
};

function Small({ name, words, points }: { name: CountName; words: string; points: Result[] }) {
  const [at, setAt] = useState<number | null>(null);
  const shares = points.map((one) => shareOf(one, name));
  const x = (i: number) => (points.length === 1 ? 50 : 4 + (92 * i) / (points.length - 1));
  const y = (share: number) => 100 - share * 100;
  const last = shares.reduce<number>((found, one, i) => (one === null ? found : i), 0);
  const lines = shares.slice(1).map((one, i) => ({ i, from: shares[i], to: one })).filter((one) => one.from !== null && one.to !== null);
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return (
    <figure className="rounded-lg border border-border bg-card p-4" data-testid={`chart-${name}`}>
      <figcaption className="text-sm font-medium text-foreground">{words}<span className="block text-xs font-normal text-muted-foreground">{LESS_IS_BETTER[name] ? "Less is better" : "More is better"}</span></figcaption>
      <div className="mt-4 flex gap-2">
        <div className="flex w-9 shrink-0 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground" aria-hidden="true"><span className="-mt-2">100%</span><span>50%</span><span className="-mb-2">0%</span></div>
        <div className="relative h-32 min-w-0 flex-1" onMouseLeave={() => setAt(null)}>
          <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 50, 100].map((one) => <line key={one} x1="0" x2="100" y1={one} y2={one} className="stroke-border" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
            {at !== null && <line x1={x(at)} x2={x(at)} y1="0" y2="100" className="stroke-muted-foreground" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
            {lines.map(({ i, from, to }) => <line key={i} x1={x(i)} y1={y(from!)} x2={x(i + 1)} y2={y(to!)} className="stroke-chart-1" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
          </svg>
          {shares.map((share, i) => share !== null && (
            <button key={points[i].id} type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}
              aria-label={`${i + 1}: ${productWords(points[i].product)}, ${whenWords(points[i])}: ${countWords(points[i].counts?.[name])}`}
              className="absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ left: `${x(i)}%`, top: `${y(share)}%` }}>
              <span className="h-2.5 w-2.5 rounded-full bg-chart-1 ring-2 ring-card" />
            </button>
          ))}
          {shares[last] !== null && at === null && (
            <span className={cn("pointer-events-none absolute -translate-x-full text-xs font-medium tabular-nums text-foreground", shares[last]! > 0.8 ? "translate-y-2.5" : "-translate-y-6")} style={{ left: `${x(last) + 3}%`, top: `${y(shares[last]!)}%` }}>{percent(shares[last]!)}</span>
          )}
          {at !== null && (
            <div className={cn("pointer-events-none absolute z-10 w-44 rounded-md border border-border bg-popover p-2 text-xs leading-snug text-popover-foreground shadow-md", x(at) > 50 ? "-translate-x-[calc(100%+12px)]" : "translate-x-3")} style={{ left: `${x(at)}%`, top: 0 }}>
              <span className="block text-sm font-semibold tabular-nums">{shares[at] === null ? "Not counted" : percent(shares[at]!)}</span>
              {countWords(points[at].counts?.[name])}<span className="block text-muted-foreground">{at + 1}: {productWords(points[at].product)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="relative ml-11 mt-3 h-4 text-xs tabular-nums text-muted-foreground" aria-hidden="true">
        {points.map((one, i) => <span key={one.id} className="absolute -translate-x-1/2" style={{ left: `${x(i)}%` }}>{i + 1}</span>)}
      </div>
    </figure>
  );
}

export default function OverTime({ held, base }: { held: Compared; base: Result }) {
  const against = new Map(held.compared.map((one) => [one.result, one.measures]));
  const points = [base, ...held.results.filter((one) => against.has(one.id))];
  const shown = MEASURES.filter(([name]) => points.filter((one) => shareOf(one, name) !== null).length > 1);
  if (points.length === 1) return <p className="text-sm text-foreground">None of them may be held against the first, so there is nothing to draw. The reason stands with each.</p>;
  return (
    <div className="space-y-5" data-testid="over-time">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{shown.map(([name, words]) => <Small key={name} name={name} words={words} points={points} />)}</div>
      <p className="text-xs text-muted-foreground">The numbers under the charts are those of the table. A share is of all tries of one result.</p>
      <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="The same numbers as a table">
        <table className="w-full min-w-[720px]">
          <caption className="sr-only">The results over time, each held against the first</caption>
          <thead className="border-b border-border"><tr><th scope="col" className={cn(TH, "pl-0")}>Result</th>{shown.map(([name, words]) => <th key={name} scope="col" className={TH}>{words}</th>)}</tr></thead>
          <tbody className="divide-y divide-border/60">
            {points.map((one, i) => (
              <tr key={one.id}>
                <th scope="row" className={cn(TD, "pl-0 text-left font-normal")}><span className="mr-1.5 tabular-nums text-muted-foreground">{i + 1}</span><ResultName result={one} versioned={false} /></th>
                {shown.map(([name]) => {
                  const measure = against.get(one.id)?.find((line) => line.id === name);
                  return <td key={name} className={cn(TD, "tabular-nums")}><span className="mb-1.5 block">{countWords(one.counts?.[name])}</span>{one === base ? <span className="text-xs text-muted-foreground">The first</span> : measure ? <VerdictWord word={measure.word} /> : null}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
