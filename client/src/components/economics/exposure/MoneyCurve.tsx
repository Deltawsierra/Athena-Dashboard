/**
 * One small chart: what the best set at each cost lowers the loss by, before and after insurance,
 * with the sum that was asked about, and on each line the point past which every further set costs
 * more than it lowers. Its tables hold every point. A place is worked out in whole numbers
 * (lib/exposure.ts `units`); every amount shown is the served text.
 */
import { useState, type PointerEvent } from "react";
import { at as inside, obj, text, type Doc } from "@/lib/economics";
import { along, ticks, units } from "@/lib/exposure";
import { OnDemand } from "@/components/authority/history";
import { cn } from "@/lib/utils";
import { Amount, Modelled, Table, rowsOf } from "./parts";

/** The console's two chart colours that a colour-blind reader tells apart on this card, light and dark, as on the chart of chances. */
const LINES = [
  { key: "before_insurance", words: "before insurance", line: "stroke-[hsl(var(--chart-4))]", dot: "bg-[hsl(var(--chart-4))]", edge: "border-[hsl(var(--chart-4))]" },
  { key: "after_insurance", words: "after insurance", line: "stroke-[hsl(var(--chart-3))]", dot: "bg-[hsl(var(--chart-3))]", edge: "border-[hsl(var(--chart-3))]" },
] as const;
interface Step { said: string; cost: bigint; low: bigint; row: Doc }
const ZERO = BigInt(0);
const most = (of: bigint[]) => (of.reduce((top, one) => (one > top ? one : top), BigInt(1)) * BigInt(106)) / BigInt(100);

export default function MoneyCurve({ answer, aim, named }: { answer: Doc; aim: string; named: (set: unknown) => string }) {
  const [picked, pick] = useState<number | null>(null);
  const code = text(inside(answer, "question", "currency")), sum = units(inside(answer, "question", "budget")), what = aim === "bad_year" ? "one bad year" : "the loss over these years";
  const curves = LINES.flatMap((line) => {
    const curve = rowsOf(answer.curves).find((one) => one.aim === aim && one.line === line.key);
    const steps = rowsOf(curve?.steps).flatMap((row): Step[] => { const cost = units(row.cost), low = units(row.lowers_by); return cost === null || low === null || cost < ZERO ? [] : [{ said: String(row.cost), cost, low: low < ZERO ? ZERO : low, row }]; });
    return steps.length === 0 ? [] : [{ ...line, steps, stop: obj(curve?.more_money_no_longer_helps_after) }];
  });
  if (curves.length === 0) return <p className="text-[13px] text-muted-foreground" data-testid="no-curve">Not known: the answer holds no such line.</p>;
  const costs = Array.from(new Map(curves.flatMap((one) => one.steps.map((step) => [step.said, step.cost] as const)))).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const right = most([...costs.map((one) => one[1]), ...(sum === null ? [] : [sum])]), top = most(curves.flatMap((one) => one.steps.map((step) => step.low)));
  const x = (cost: bigint) => along(cost, right), y = (low: bigint) => 100 - along(low, top);
  const same = curves.length === 2 && curves[0].stop !== null && curves[0].stop.cost === curves[1].stop?.cost && curves[0].stop.set === curves[1].stop?.set;
  const start = costs.findIndex((one) => one[0] === text(curves[0].stop?.cost)), now = Math.min(picked ?? Math.max(start, 0), costs.length - 1), here = costs[now];
  const reading = curves.flatMap((one) => { const step = one.steps.find((held) => held.said === here[0]); return step === undefined ? [] : [{ ...one, step }]; });
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect(), place = ((event.clientX - box.left) / (box.width || 1)) * 100;
    pick(costs.reduce((best, one, index) => (Math.abs(x(one[1]) - place) < Math.abs(x(costs[best][1]) - place) ? index : best), 0));
  };
  return (
    <figure className="space-y-3" data-testid="money-curve">
      <div className="space-y-1" data-testid="no-longer-helps">
        {same ? <p className="text-[13px] text-foreground"><strong>Past <Amount value={curves[0].stop?.cost} currency={code} /></strong> ({named(curves[0].stop?.set)}), every further set costs more than it lowers {what}, before insurance and after it.</p> : curves.map((one) => <p key={one.key} className="text-[13px] text-foreground"><strong>Past <Amount value={one.stop?.cost} currency={code} /></strong> ({named(one.stop?.set)}), every further set costs more than it lowers {what}, {one.words}.</p>)}
      </div>
      <figcaption className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">What the best set at each cost lowers {what} by, in {code}<Modelled /></figcaption>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted-foreground" aria-label="What is drawn">
        {curves.map((one) => <li key={one.key} className="flex items-center gap-2"><span aria-hidden="true" className={cn("h-0.5 w-5", one.dot)} />{one.words}</li>)}
        <li className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rotate-45 border-2 border-foreground bg-card" />past here, more money no longer helps</li>
        {sum !== null && <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 border-l-2 border-dashed border-foreground/70" />your sum</li>}
      </ul>
      <div className="max-w-3xl pl-14 pr-2">
        <div className="relative h-56 touch-pan-y border-b border-l border-border" onPointerMove={move} onPointerLeave={() => pick(null)} aria-hidden="true">
          {ticks(top).filter((one) => one.at > ZERO).map((one) => <div key={one.label} className="absolute inset-x-0 border-t border-border/50" style={{ top: `${y(one.at)}%` }}><span className="absolute -left-14 -top-2 w-12 text-right text-[11px] text-muted-foreground">{one.label}</span></div>)}
          {sum !== null && <div className="absolute inset-y-0 border-l-2 border-dashed border-foreground/50" style={{ left: `${x(sum)}%` }} />}
          <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
            {curves.map((one) => <polyline key={one.key} points={one.steps.map((step) => `${x(step.cost)},${y(step.low)}`).join(" ")} className={cn("fill-none stroke-2", one.line)} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />)}
          </svg>
          <div className="absolute inset-y-0 border-l border-foreground/30" style={{ left: `${x(here[1])}%` }} />
          {curves.flatMap((one) => one.steps.map((step) => step.said === text(one.stop?.cost)
            ? <span key={`${one.key} ${step.said}`} className={cn("absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 bg-card", one.edge)} style={{ left: `${x(step.cost)}%`, top: `${y(step.low)}%` }} />
            : <span key={`${one.key} ${step.said}`} className={cn("absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card", one.dot)} style={{ left: `${x(step.cost)}%`, top: `${y(step.low)}%` }} />))}
        </div>
        <div className="relative h-6 text-[11px] text-muted-foreground" aria-hidden="true">{ticks(right).map((one) => <span key={one.label} className="absolute top-1 -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(one.at)}%` }}>{one.label}</span>)}</div>
        <p className="text-center text-[11px] text-muted-foreground" aria-hidden="true">What the set costs</p>
      </div>
      <label className="block space-y-1 text-[13px] text-foreground">
        <span className="block" role="status" data-testid="curve-reading">For <Amount value={here[0]} currency={code} />: {reading.map((one, index) => <span key={one.key}>{index > 0 && "; "}{named(one.step.row.set)} lowers it by <Amount value={one.step.row.lowers_by} currency={code} /> {one.words}</span>)}.</span>
        <span className="sr-only">Read the chart at another cost</span>
        <input type="range" className="w-full max-w-md accent-primary" min={0} max={costs.length - 1} step={1} value={now} onChange={(event) => pick(Number(event.target.value))} aria-valuetext={`${code ?? ""} ${here[0]}`} data-testid="curve-slider" />
      </label>
      <OnDemand label="the chart as a table" testId="curve-table">
        {() => <div className="space-y-4">{curves.map((one) => (
          <Table key={one.key} caption={`The best set at each cost, ${one.words}`} columns={["Best set at this cost", "It costs", `It lowers ${what} by`, "The step costs", "The step lowers it by"]}
            rows={one.steps.map(({ said, row }) => ({ key: said, mark: said === text(one.stop?.cost), cells: [
              <>{named(row.set)}{said === text(one.stop?.cost) && <span className="block text-[12px] font-normal text-muted-foreground">past here, more money no longer helps</span>}</>, <Amount key="c" value={row.cost} currency={code} />, <Amount key="l" value={row.lowers_by} currency={code} />,
              ...(row.step_costs === null ? ["", ""] : [<Amount key="s" value={row.step_costs} currency={code} />, <Amount key="b" value={row.step_lowers_by} currency={code} />]),
            ] }))} />
        ))}</div>}
      </OnDemand>
    </figure>
  );
}
