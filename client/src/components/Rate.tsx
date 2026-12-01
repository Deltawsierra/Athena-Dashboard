/**
 * A share computed from counts, drawn with the counts it is a share of
 * (client/src/lib/rate.ts): the figure, then "5 of 12 sites scanned · 1 not
 * known". `compact` keeps the counts off the line where there is no room for
 * them, and in the element's accessible label and tooltip instead; never off
 * the element altogether.
 *
 * ServedRate: a ratio the backend computed and served without the counts it
 * computed it from. Its figure is the backend's, and beside it the screen says
 * that its counts are not served, rather than pairing it with counts it may not
 * have been computed from.
 */
import { COUNTS_NOT_SERVED, rateOf, servedPercent, type RateCounts } from "@/lib/rate";
import { cn } from "@/lib/utils";

export default function Rate({
  counts, of, compact = false, className, figureClassName, testId,
}: {
  counts: RateCounts;
  /** What the denominator counts and the numerator is, as in "of 12 sites scanned": "sites scanned". */
  of: string;
  compact?: boolean;
  className?: string;
  figureClassName?: string;
  testId?: string;
}) {
  const reading = rateOf(counts);
  const said = `${reading.percent}: ${reading.counts} ${of}; ${reading.unknown}`;
  return (
    <span
      className={cn("inline-flex flex-wrap items-baseline gap-x-1.5", className)}
      data-testid={testId}
      data-rate={reading.known ? "known" : "not-known"}
      aria-label={said}
      title={said}
    >
      <span className={figureClassName} data-rate-figure="">{reading.percent}</span>
      {!compact && (
        <span className="text-[11px] text-muted-foreground" data-rate-counts="">
          {reading.counts} {of} · {reading.unknown}
        </span>
      )}
    </span>
  );
}

export function ServedRate({ ratio, of, className, testId }: {
  ratio: number | null;
  /** What it is a share of, for the accessible label: "assets classified". */
  of: string;
  className?: string;
  testId?: string;
}) {
  const percent = servedPercent(ratio);
  const said = `${percent} ${of}, as the backend served it; ${COUNTS_NOT_SERVED}`;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-1", className)} data-testid={testId} data-rate="served" aria-label={said} title={said}>
      <span className="text-foreground" data-rate-figure="">{percent}</span>
      <span className="text-[10px] text-muted-foreground/80" data-rate-counts="">({COUNTS_NOT_SERVED})</span>
    </span>
  );
}
