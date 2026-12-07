/**
 * A share computed from counts, drawn with the counts it is a share of
 * (client/src/lib/rate.ts): the figure, then "5 of 12 sites scanned · 1 not
 * known". `compact` keeps the counts off the line where there is no room for
 * them, and in the element's accessible label and tooltip instead; never off
 * the element altogether.
 *
 * ServedRate: a ratio the backend computed and served. Its figure is the
 * backend's, never recomputed here. Beside it, the counts the backend served it
 * with (`basis`, Athena-Backend #249): "3 of 4", how many are not known where that
 * is not 0, and why the ratio is null where it is. Where no counts are served (an
 * older backend) the screen says so, and where they are served in a shape that
 * cannot be read it says that, rather than pairing the figure with counts it may
 * not have been computed from.
 */
import type { RatioBasis } from "@shared/ratio-basis";
import { COUNTS_NOT_SERVED, COUNTS_UNREADABLE, rateOf, servedBasisWords, servedPercent, type RateCounts } from "@/lib/rate";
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

export function ServedRate({ ratio, of, basis, className, testId }: {
  ratio: number | null;
  /** What it is a share of, for the accessible label: "assets classified". */
  of: string;
  /** The counts served beside it: absent when not served, null when served and unreadable. */
  basis?: RatioBasis | null;
  className?: string;
  testId?: string;
}) {
  const percent = servedPercent(ratio);
  let counts: string;
  if (basis === undefined) counts = COUNTS_NOT_SERVED;
  else if (basis === null) counts = COUNTS_UNREADABLE;
  else {
    const words = servedBasisWords(ratio, basis);
    counts = [words.counts, words.unknown, words.why].filter((part): part is string => part !== null).join(" · ");
  }
  const said = `${percent} ${of}, as the backend served it; ${counts}`;
  return (
    <span
      className={cn("inline-flex flex-wrap items-baseline gap-x-1", className)}
      data-testid={testId}
      data-rate="served"
      data-rate-basis={basis === undefined ? "not-served" : basis === null ? "unreadable" : "served"}
      aria-label={said}
      title={said}
    >
      <span className="text-foreground" data-rate-figure="">{percent}</span>
      <span className="text-[10px] text-muted-foreground/80" data-rate-counts="">({counts})</span>
    </span>
  );
}
