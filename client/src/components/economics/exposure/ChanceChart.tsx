/**
 * One chart: the chance that a year costs more than an amount, before and after insurance, from
 * the points the report holds, with the accepted lines drawn in and, at the bad year, how far a
 * lighter and a heavier tail move the figure. Its table holds every point.
 *
 * The chance is on a scale of tenfold steps, or the rare and expensive years could not be seen. A place
 * on the chart is worked out in whole numbers (lib/exposure.ts `units`), and every amount shown is
 * the served text. The reading under the chart moves with the pointer, and with the arrow keys
 * on its slider.
 */
import { useState, type PointerEvent } from "react";
import { at, currencyOf, list, obj, text, type Doc } from "@/lib/economics";
import { MEASURES, along, chanceOf, measureOf, percent, ticks, units, type Measure } from "@/lib/exposure";
import { OnDemand } from "@/components/authority/history";
import { cn } from "@/lib/utils";
import { Amount, Table } from "./parts";

const KEYS = Object.keys(MEASURES) as Measure[];
/** The console's chart colours that a colour-blind reader tells apart on this card, light and dark. */
const COLOUR: Record<Measure, { line: string; dot: string }> = {
  gross_cash: { line: "stroke-[hsl(var(--chart-4))]", dot: "bg-[hsl(var(--chart-4))]" },
  retained_cash: { line: "stroke-[hsl(var(--chart-3))]", dot: "bg-[hsl(var(--chart-3))]" },
};
interface Point { chance: number; said: string; loss: unknown; at: bigint }
const MARKS = [0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.001];

function pointsOf(report: Doc, key: Measure): Point[] {
  return list(at(report, "charts", "lines", key, "exceedance")).flatMap((one) => {
    const point = obj(one), chance = chanceOf(point?.probability), amount = units(point?.loss);
    return point === null || chance === null || chance <= 0 || amount === null ? [] : [{ chance, said: String(point.probability), loss: point.loss, at: amount }];
  });
}

export default function ChanceChart({ report, lines }: { report: Doc; lines: Doc[] }) {
  const { code } = currencyOf(report), severe = chanceOf(at(report, "summary", "severe_percentile"));
  const curves = KEYS.map((key) => ({ key, points: pointsOf(report, key) })).filter((one) => one.points.length > 1);
  const chances = Array.from(new Set(curves.flatMap((one) => one.points.map((point) => point.said)))).sort((a, b) => Number(b) - Number(a));
  const bad = severe === null ? -1 : chances.findIndex((one) => Math.abs(Number(one) - (100 - severe) / 100) < 1e-9);
  const [picked, pick] = useState<number | null>(null);
  if (curves.length === 0) return <p className="text-[13px] text-muted-foreground" data-testid="no-chart">No chart: the report holds no curve of its simulated years, so the chance of a costlier year is not known here.</p>;

  const drawn = lines.flatMap((line, index) => {
    const amount = units(line.amount), chance = chanceOf(line.accepted_chance), key = measureOf(text(line.measure));
    return amount === null || chance === null || chance <= 0 || key === null || line.currency !== code ? [] : [{ number: index + 1, amount, chance, key, verdict: text(line.verdict) }];
  });
  const amounts = [...curves.flatMap((one) => one.points.map((point) => point.at)), ...drawn.map((one) => one.amount)];
  const top = amounts.reduce((most, one) => (one > most ? one : most), BigInt(1)), most = (top * BigInt(105)) / BigInt(100);
  const all = [...chances.map(Number), ...drawn.map((one) => one.chance)], high = Math.max(...all), low = Math.min(...all);
  const x = (amount: bigint) => along(amount, most);
  const y = (chance: number) => 4 + (92 * Math.log(high / chance)) / Math.log(high / low || Math.E);
  const now = picked ?? (bad >= 0 ? bad : 0), reading = chances[now];
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect(), height = box.height || 1, here = ((event.clientY - box.top) / height) * 100;
    pick(chances.reduce((best, one, index) => (Math.abs(y(Number(one)) - here) < Math.abs(y(Number(chances[best])) - here) ? index : best), 0));
  };
  const at_ = (key: Measure, said: string) => curves.find((one) => one.key === key)?.points.find((point) => point.said === said);
  const said = KEYS.flatMap((key) => { const point = at_(key, reading); return point === undefined ? [] : [{ key, point }]; });

  return (
    <figure className="space-y-3" data-testid="chance-chart">
      <figcaption className="text-[13px] font-medium text-foreground">The chance that one year costs more than an amount, in {code}</figcaption>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted-foreground" aria-label="What is drawn">
        {curves.map(({ key }) => <li key={key} className="flex items-center gap-2"><span aria-hidden="true" className={cn("h-0.5 w-5", COLOUR[key].dot)} />{MEASURES[key]}</li>)}
        {drawn.length > 0 && <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-3 rotate-45 border-2 border-foreground bg-card" />an accepted line, by its number in the table above</li>}
        <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-4 border-x-2 border-foreground/70" />from the lighter to the heavier tail</li>
      </ul>
      <div className="pl-12 pr-2">
        <div className="relative h-72 touch-pan-y border-b border-l border-border" onPointerMove={move} onPointerLeave={() => pick(null)} aria-hidden="true">
          {MARKS.filter((one) => one <= high && one >= low).map((one) => (
            <div key={one} className="absolute inset-x-0 border-t border-border/50" style={{ top: `${y(one)}%` }}><span className="absolute -left-12 -top-2 w-10 text-right text-[11px] text-muted-foreground">{Number((one * 100).toFixed(1))} %</span></div>
          ))}
          <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
            {curves.map(({ key, points }) => <polyline key={key} points={points.map((point) => `${x(point.at)},${y(point.chance)}`).join(" ")} className={cn("fill-none stroke-2", COLOUR[key].line)} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />)}
          </svg>
          <div className="absolute inset-x-0 border-t border-dashed border-foreground/50" style={{ top: `${y(Number(reading))}%` }} />
          {said.map(({ key, point }) => <span key={key} className={cn("absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card", COLOUR[key].dot)} style={{ left: `${x(point.at)}%`, top: `${y(point.chance)}%` }} />)}
          {bad >= 0 && curves.map(({ key }) => {
            const shape = obj(at(report, "tail_shapes", "lines", key)), from = units(shape?.lighter), to = units(shape?.heavier);
            return from === null || to === null || to < from ? null : <span key={key} className="absolute h-3 -translate-y-1/2 border-x-2 border-foreground/70" style={{ left: `${x(from)}%`, width: `max(3px, ${x(to) - x(from)}%)`, top: `${y(Number(chances[bad]))}%` }} />;
          })}
          {drawn.map((one) => (
            <span key={one.number} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(one.amount)}%`, top: `${y(one.chance)}%` }}>
              <span className={cn("absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 bg-card", one.key === "gross_cash" ? "border-[hsl(var(--chart-4))]" : "border-[hsl(var(--chart-3))]")} />
              <span className="relative text-[11px] font-semibold text-foreground">{one.number}</span>
            </span>
          ))}
        </div>
        <div className="relative h-6 text-[11px] text-muted-foreground" aria-hidden="true">
          {ticks(most).map((one) => <span key={one.label} className="absolute top-1 -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(one.at)}%` }}>{one.label}</span>)}
        </div>
      </div>
      <label className="block space-y-1 text-[13px] text-foreground">
        <span className="block" role="status" data-testid="chart-reading">
          With a chance of {percent(reading) ?? "an unknown size"}, a year costs more than{" "}
          {said.map(({ key, point }, index) => <span key={key}>{index > 0 && " and more than "}<Amount value={point.loss} currency={code} /> {MEASURES[key]}</span>)}.
        </span>
        <span className="sr-only">Read the chart at another chance</span>
        <input type="range" className="w-full max-w-md accent-primary" min={0} max={chances.length - 1} step={1} value={now} onChange={(event) => pick(Number(event.target.value))} aria-valuetext={percent(reading) ?? undefined} data-testid="chart-slider" />
      </label>
      <p className="text-[12px] leading-relaxed text-muted-foreground">
        The lower on the chart, the rarer the year. Where an accepted line lies below and to the left of its curve, such a year comes more often than was accepted. Between the points of the report the curve is drawn and not measured.
      </p>
      <OnDemand label="the chart as a table" testId="chart-table">
        {() => (
          <Table caption={`The points of the chart: an amount that a year passes with the chance beside it, in ${code}`} columns={["Chance", ...curves.map((one) => `More than, ${MEASURES[one.key]}`)]}
            rows={chances.map((one) => ({ key: one, cells: [percent(one), ...curves.map(({ key }) => <Amount key={key} value={at_(key, one)?.loss} currency={code} />)] }))} />
        )}
      </OnDemand>
    </figure>
  );
}
