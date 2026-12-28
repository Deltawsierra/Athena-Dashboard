/**
 * Amounts beside one another as bars, each with its name and its figure in words: what each cause
 * moved a figure by, or what each system adds. A place is worked out in whole numbers
 * (lib/exposure.ts `units`); every figure shown is the served text. What cannot be told from
 * chance, or moves nothing, has its words and no bar.
 *
 * `moves`: the amounts are differences, a larger loss in the one colour and a smaller one in the other.
 * Where some raise and some lower, the bars leave one line to its two sides, and the word "more" or
 * "less" stands by each figure: neither the side nor the colour says it alone.
 */
import type { ReactNode } from "react";
import { along, units } from "@/lib/exposure";
import { cn } from "@/lib/utils";

export interface Bar { key: string; name: ReactNode; value: unknown; shown: ReactNode; bar?: boolean; mark?: boolean }
const ZERO = BigInt(0);
const size = (one: bigint) => (one < ZERO ? -one : one);

export default function ShareBars({ label, bars, moves = false, testId }: { label: string; bars: Bar[]; moves?: boolean; testId?: string }) {
  const read = bars.map((one) => ({ ...one, at: one.bar === false ? null : units(one.value) }));
  const both = read.some((one) => one.at !== null && one.at < ZERO), most = read.reduce((top, { at }) => (at !== null && size(at) > top ? size(at) : top), ZERO);
  return (
    <ul className="space-y-3" aria-label={label} data-testid={testId}>
      {read.map(({ key, name, at, shown, mark }) => {
        const less = at !== null && at < ZERO, long = at === null ? 0 : along(size(at), most) / (both ? 2 : 1);
        return (
          <li key={key} className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_14rem] sm:items-center" data-testid="share" data-bar={at === null || at === ZERO ? "none" : less ? "less" : "more"}>
            <span className={cn("text-[13px] text-foreground", mark && "font-semibold")}>{name}</span>
            <span className="relative order-3 block h-3 sm:order-none" aria-hidden="true">
              <span className={cn("absolute -inset-y-1 w-px bg-foreground/40", both ? "left-1/2" : "left-0")} />
              {at !== null && at !== ZERO && (
                <span className={cn("absolute inset-y-0", less ? "rounded-l" : "rounded-r", moves && !less ? "bg-[hsl(var(--chart-3))]" : "bg-[hsl(var(--chart-4))]")}
                  style={{ width: `max(${long}%, 2px)`, ...(less ? { right: "50%" } : { left: both ? "50%" : "0" }) }} />
              )}
            </span>
            <span className={cn("text-[13px] text-foreground sm:text-right", mark && "font-semibold")}>{shown}</span>
          </li>
        );
      })}
    </ul>
  );
}
