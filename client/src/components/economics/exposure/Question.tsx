/**
 * One short question of a first answer: what is asked, why, who could know, and three ways to answer
 * that are equally large: a range, a figure from records, or "I do not know". A range is asked for
 * in the order the service gives: the low end, the high end, then the likeliest, and last whether the
 * truth outside would be a surprise. Each step comes once the one before it is filled, because a
 * likeliest value said first pulls both ends towards itself.
 *
 * What each way counts as is said before it is chosen. Nothing is filled in for somebody: an earlier
 * answer of the round, or what this person typed here and did not send, is all that is ever found in it.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { obj, text, type Doc } from "@/lib/economics";
import { grouped } from "@/lib/exposure";
import { answerOf, keepTyped, order, rangeWords, typedBefore, typedOf, type Typed, type Way } from "@/lib/firstAnswer";
import { WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, FIELD, NOTE, WARN } from "@/components/records/parts";
import type { Said } from "@/lib/recordWrites";
import { cn } from "@/lib/utils";
import { Known, TEXT } from "./parts";

/** The next question is where the last button was: the keyboard goes on from its heading. */
const goThere = (heading: HTMLHeadingElement | null) => heading?.focus();
const CHOICE = "flex min-h-[4.5rem] w-full cursor-pointer items-start gap-3 rounded-lg border p-3 text-left focus-within:outline focus-within:outline-2 focus-within:outline-primary";

function Choice({ name, value, chosen, title, children, onChoose, disabled }: { name: string; value: string; chosen: boolean; title: string; children: ReactNode; onChoose: () => void; disabled: boolean }) {
  return (
    <label className={cn(CHOICE, chosen ? "border-primary bg-primary/10" : "border-border hover:bg-surface-1/50")}>
      <input type="radio" className="mt-1 accent-[hsl(var(--primary))]" name={name} value={value} checked={chosen} disabled={disabled} onChange={onChoose} data-testid={`${name}-${value}`} />
      <span className="min-w-0"><span className="block text-[14px] font-semibold text-foreground">{title}</span><span className="block text-[12px] leading-relaxed text-muted-foreground">{children}</span></span>
    </label>
  );
}

export interface QuestionWrite { said: Said | null; pending: boolean; busy: boolean; send: (body: Record<string, unknown>) => void }

export default function Question({ question, steps, earlier, round, person, number, of, moved, write }: {
  question: Doc; steps: Record<string, string>; earlier: Doc | null; round: string; person: string | null; number: number; of: number; moved: boolean; write: QuestionWrite;
}) {
  const name = text(question.question) ?? "", unit = text(question.unit) ?? "a unit that was not said", start = obj(question.starting_value), only = question.only_from_records === true, who = text(question.who_could_know);
  const [typed, setTyped] = useState<Typed>(() => typedBefore(person, round, name) ?? typedOf(earlier));
  const [problem, setProblem] = useState<string | null>(null);
  const put = (part: Partial<Typed>) => { const next = { ...typed, ...part }; setTyped(next); setProblem(null); keepTyped(person, { round, question: name, typed: next }); };
  const send = (event: FormEvent) => {
    event.preventDefault();
    const made = answerOf(question, typed);
    if ("problem" in made) return setProblem(made.problem);
    write.send(made.body);
  };
  const way = (value: Way, title: string, says: ReactNode) => <Choice name="way" value={value} chosen={typed.way === value} title={title} disabled={write.pending} onChoose={() => put({ way: value })}>{says}</Choice>;
  const figure = (key: "low" | "high" | "likeliest" | "exact", label: string, says?: string) => (
    <label className="block space-y-1 text-[13px] text-foreground">
      <span className="font-medium">{label}</span>{says !== undefined && <span className="block text-[12px] text-muted-foreground">{says}</span>}
      <span className="flex items-center gap-2"><input className={cn(FIELD, "max-w-[16rem] py-2 text-[15px] tabular-nums")} inputMode="decimal" autoComplete="off" maxLength={31} value={typed[key]} disabled={write.pending} onChange={(event) => put({ [key]: event.target.value })} data-testid={`field-${key}`} /><span className="text-muted-foreground">{unit}</span></span>
      {order(typed[key]) !== null && typed[key].trim().split(".")[0].length > 4 && <span className="block text-[12px] tabular-nums text-muted-foreground" data-testid={`reads-${key}`}>reads as {grouped(typed[key].trim())}</span>}
    </label>
  );
  const low = order(typed.low) !== null || typed.high !== "", high = low && (order(typed.high) !== null || typed.likeliest !== ""), likeliest = high && (order(typed.likeliest) !== null || typed.outside !== "");
  return (
    <form className="space-y-4" onSubmit={send} data-testid="question" data-question={name}>
      <div className="space-y-1">
        <p className={NOTE} data-testid="where-one-stands">Question {number} of {of}</p>
        <h2 ref={moved ? goThere : undefined} tabIndex={-1} className="text-xl font-semibold leading-snug tracking-tight text-foreground outline-none sm:text-2xl" data-testid="asks"><Known value={text(question.asks)} /></h2>
        <p className={TEXT}><Known value={text(question.why)} absent="Why it is asked was not said." /></p>
        <p className={NOTE}>Who could know: <Known value={who} />. For example: <Known value={text(question.example)} absent="none was given" /></p>
        {question.must_be_known === true && <p className={TEXT} data-testid="must-be-known"><strong>Without this figure there is no scenario.</strong> If you do not know it, say so and ask {who ?? "somebody who does"}. You can come back to it.</p>}
        {only && <p className={TEXT} data-testid="only-records">This figure counts only from your own records, so no range is asked for.</p>}
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-[13px] font-semibold text-foreground">How do you answer?</legend>
        <div className={cn("grid gap-2", only ? "sm:grid-cols-2" : "sm:grid-cols-3")} data-testid="ways">
          {!only && way("range", "I can give a range", "It counts as a person's estimate.")}
          {way("records", "Our records have it", "It counts as your own figure, with the place where it stands.")}
          {way("unknown", "I do not know", start === null ? "It stays open. It is not counted as nought." : "It stays open, or an assumption stands in and is marked as one.")}
        </div>
      </fieldset>
      {typed.way === "range" && !only && (
        <div className="space-y-4" data-testid="range">
          {figure("low", "The low end", steps.low)}
          {low && figure("high", "The high end", steps.high)}
          {high && figure("likeliest", "The likeliest", steps.likeliest)}
          {likeliest && (
            <fieldset className="space-y-2"><legend className="mb-2 text-[13px] text-foreground">{steps.surprised_outside ?? "Would you be surprised to see the truth outside your range?"}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice name="outside" value="yes" chosen={typed.outside === "yes"} title="Yes, I would be surprised" disabled={write.pending} onChoose={() => put({ outside: "yes" })}>The range is as wide as what you do not know.</Choice>
                <Choice name="outside" value="no" chosen={typed.outside === "no"} title="No, it could well be outside" disabled={write.pending} onChoose={() => put({ outside: "no" })}>The range is too narrow: make it wider.</Choice>
              </div>
            </fieldset>
          )}
        </div>
      )}
      {typed.way === "records" && (
        <div className="space-y-4" data-testid="records">
          {figure("exact", "The figure")}
          <label className="block space-y-1 text-[13px] text-foreground"><span className="font-medium">Where it stands</span><span className="block text-[12px] text-muted-foreground">Such as the price list of December, or the ledger of last year.</span>
            <input className={cn(FIELD, "py-2 text-[14px]")} autoComplete="off" maxLength={300} value={typed.stands_in} disabled={write.pending} onChange={(event) => put({ stands_in: event.target.value })} data-testid="field-stands_in" /></label>
        </div>
      )}
      {typed.way === "unknown" && (start === null ? <p className={TEXT} data-testid="stays-open">Nothing can honestly stand in for this figure. It stays open until somebody knows, and a cost that needs it is left out by name.</p> : (
        <fieldset className="space-y-2"><legend className="mb-2 text-[13px] text-foreground">What should stand there until somebody knows?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Choice name="unknown" value="starting_value" chosen={typed.unknown === "starting_value"} title={`An assumption: ${rangeWords(start) ?? "not known"} ${unit}`} disabled={write.pending} onChoose={() => put({ unknown: "starting_value" })}>Nobody estimated it. {(text(start.rests_on) ?? "What it rests on was not said").replace(/^./, (letter) => letter.toUpperCase())}.</Choice>
            <Choice name="unknown" value="leave_open" chosen={typed.unknown === "leave_open"} title="Leave it open" disabled={write.pending} onChoose={() => put({ unknown: "leave_open" })}>A cost that needs it is left out by name, and is not counted as nought.</Choice>
          </div>
        </fieldset>
      ))}
      {problem !== null && <p role="alert" className={WARN} data-testid="form-problem">{problem}</p>}
      <button type="submit" className={cn(BUTTON, "px-4 py-2 text-[13px]")} disabled={write.busy} data-testid="button-keep">{write.pending ? "Sending…" : "Keep this answer"}</button>
      <WhatBecame said={write.said?.tone === "recorded" ? null : write.said} testId="form-said" />
      <p className={NOTE}>An answer is kept once you send it, and can be changed until the draft is confirmed. {person === null ? "What you type and do not send is not kept." : "What you type and do not send stays in this browser, for this question. You can leave and come back."}</p>
    </form>
  );
}
