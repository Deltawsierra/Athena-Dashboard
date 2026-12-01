/**
 * Two served records that disagree, shown as that: its own state, with every
 * side and where each came from, and no side picked (item 57).
 *
 * Where two records the console reads say different things about one fact --
 * the engine's verdict on a retest and Athena-Backend's record of the same
 * check, or the checks recorded against one finding, some closed and some
 * still open -- a screen that draws one of them draws a verdict nobody made.
 * So the screen says they disagree and shows each.
 */
import { AlertTriangle } from "lucide-react";

import { cn } from "@/lib/utils";

/** One side: where it came from, what it says, and when, where that is served. */
export interface DisagreeingSide {
  source: string;
  says: string;
  at?: string | null;
}

/** The verdicts a retest check files that are each other's opposite. */
const OPPOSITES: Record<string, string> = { closed: "still_open", still_open: "closed" };

/** Whether two verdicts on the same check say opposite things. Unknown or missing words are no side. */
export function verdictsOpposed(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === "string" && typeof b === "string" && OPPOSITES[a] === b;
}

/** Whether a set of verdicts holds both a closed and a still-open one. */
export function verdictsSplit(verdicts: Array<string | null | undefined>): boolean {
  return verdicts.includes("closed") && verdicts.includes("still_open");
}

export default function Disagreement({ title, sides, className, testId }: {
  title: string;
  sides: DisagreeingSide[];
  className?: string;
  testId?: string;
}) {
  return (
    <div
      className={cn("rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs", className)}
      data-testid={testId}
      data-disagreement=""
      role="note"
    >
      <p className="flex items-center gap-1.5 font-medium text-amber-400">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        {title}
      </p>
      <ul className="mt-1 space-y-0.5 text-muted-foreground">
        {sides.map((side, index) => (
          <li key={index} data-testid={testId && `${testId}-side-${index}`}>
            {side.source}: <span className="text-foreground">{side.says}</span>
            {side.at ? <> ({side.at})</> : null}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-muted-foreground">Neither is shown as the answer: both are as served.</p>
    </div>
  );
}
