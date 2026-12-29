/**
 * "Is anything stopped?", on the start page, with its answer (lib/startAnswers.ts). What waits for a person and
 * what may go live stand above it, in the watch (components/watch/Watch.tsx).
 *
 * SAFETY: the way to the stops stands beside the answer and is a plain link. It is there whatever has been
 * read, and waits for nothing.
 */
import { Link } from "wouter";
import { OctagonX } from "lucide-react";
import type { ReactNode } from "react";

import { Sign } from "@/components/look/marks";
import type { AnswerLine } from "@/lib/startAnswers";
import { cn } from "@/lib/utils";

export default function StartAnswers({ stopped, waiting, tag }: { stopped: AnswerLine[]; waiting: AnswerLine[]; tag?: ReactNode }) {
  return (
    <>
    <section aria-label="Is anything stopped?" className="mt-1 grid items-center gap-x-7 gap-y-3 border-t border-border py-[18px] min-[900px]:grid-cols-[auto_minmax(0,1fr)_auto]" data-testid="start-stopped">
      <div><h2 className="section-title">Is anything stopped?</h2>{tag}</div>
      <ul className="text-[14px] leading-[21px]">
        {stopped.map((line) => (
          <li key={line.text} className={cn("mr-1.5 inline break-words", line.alarm ? "font-medium text-foreground" : "text-muted-foreground")} data-alarm={line.alarm === true || undefined}>
            {line.alarm && <Sign kind="held" className="mr-1.5 inline align-[-3px]" />}
            {line.href === undefined ? line.text : <Link href={line.href} className="underline underline-offset-4">{line.text}</Link>}
          </li>
        ))}
      </ul>
      <Link href="/stops" className="no-print inline-flex h-9 w-fit items-center gap-2 rounded-lg border border-input px-3.5 text-sm font-medium hover:bg-surface-2 max-[899px]:h-11" data-testid="link-start-stops">
        <OctagonX className="h-4 w-4" aria-hidden="true" />
        Stop something
      </Link>
    </section>
    {/* What waits on the records that are not a release decision: beside what the watch lists above. */}
    <ul className="border-t border-border py-3 text-[13px] leading-[21px]" data-testid="start-waiting-elsewhere" aria-label="What waits on the other records">
      {waiting.map((line) => (
        <li key={line.text} className={cn("mr-1.5 inline break-words", line.alarm ? "text-foreground" : "text-muted-foreground")}>
          {line.href === undefined ? line.text : <Link href={line.href} className="underline decoration-border underline-offset-4 hover:text-foreground">{line.text}</Link>}
        </li>
      ))}
    </ul>
    </>
  );
}
