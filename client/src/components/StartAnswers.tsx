/**
 * The first thing on the start page: three questions, each with its answer (lib/startAnswers.ts).
 *
 * SAFETY: the way to the stops stands beside the first question and is a plain link. It is there
 * whatever has been read, and waits for nothing.
 */
import { Link } from "wouter";
import { OctagonX } from "lucide-react";
import type { ReactNode } from "react";

import GlassCard from "@/components/GlassCard";
import type { AnswerLine, StartModel } from "@/lib/startAnswers";
import { cn } from "@/lib/utils";

function Question({ asks, lines, testId, tag, children }: { asks: string; lines: AnswerLine[]; testId: string; tag?: ReactNode; children?: ReactNode }) {
  return (
    <GlassCard hover={false} className="h-full" bodyClassName="flex h-full flex-col gap-3" data-testid={testId}>
      <h2 className="text-lg font-semibold">{asks}</h2>
      {tag}
      <ul className="flex-1 space-y-2 text-[13px] leading-relaxed">
        {lines.map((line) => (
          <li key={line.text} className={cn("break-words", line.alarm ? "font-medium text-foreground" : "text-muted-foreground")} data-alarm={line.alarm === true || undefined}>
            {line.href === undefined ? line.text : (
              <Link href={line.href} className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-primary">{line.text}</Link>
            )}
          </li>
        ))}
      </ul>
      {children}
    </GlassCard>
  );
}

export default function StartAnswers({ model, tag }: { model: StartModel; tag?: ReactNode }) {
  return (
    <section aria-label="First of all" className="grid grid-cols-1 gap-4 lg:grid-cols-3" data-testid="start-answers">
      <Question asks="Is anything stopped?" lines={model.stopped} testId="start-stopped" tag={tag}>
        <Link href="/stops" className="inline-flex w-fit items-center gap-2 rounded-lg border border-destructive px-3 py-2 text-sm font-semibold text-foreground hover:bg-destructive hover:text-destructive-foreground" data-testid="link-start-stops">
          <OctagonX className="h-4 w-4" aria-hidden="true" />
          Stop something
        </Link>
      </Question>
      <Question asks="What waits for a person?" lines={model.waiting} testId="start-waiting" tag={tag} />
      <Question asks="May this go live?" lines={model.live} testId="start-live" tag={tag} />
    </section>
  );
}
