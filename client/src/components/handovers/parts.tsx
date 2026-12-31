/**
 * The parts of the page "From Achilles": whether the system is stopped, how the other side was last read, where a
 * weak spot stands, what is missing, whose turn it is, and one document in words.
 */
import { useState, type ReactNode } from "react";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { OctagonX } from "lucide-react";
import { Chip, Fact, Moment } from "@/components/authority/parts";
import { RECORD_WRITE } from "@/components/authority/recordWrite";
import { NOTE, WARN, lines } from "@/components/records/parts";
import { list, obj, text, type Doc } from "@/lib/economics";
import { A_WHILE_MS, becameOf, docs, missingOf, said, severityTone, viewsOf, type Became, type Stand, type StepName } from "@/lib/handovers";
import { apiFetch, throwIfResNotOk } from "@/lib/queryClient";

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const ended = (words: string): string => (/[.!?]$/.test(words) ? words : `${words}.`);
export const sentence = (words: string): string => ended(capital(words));

/** Stopped, or not known whether: before anything else, and never drawn as "not stopped". */
export function StopFirst({ answer }: { answer: Doc }) {
  if (answer.stopped === false) return null;
  const stopped = answer.stopped === true, why = text(answer.why_nothing_goes);
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-amber-400/60 bg-amber-400/10 p-4" data-testid="stop-first" data-stopped={stopped ? "true" : "not-known"}>
      <OctagonX className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-[14px] font-semibold text-foreground">{stopped ? "This system is stopped. Nothing goes out and nothing comes in." : "It is not known whether this system is stopped. Until it is known, nothing goes out and nothing comes in."}</p>
        <p className="text-[13px] leading-relaxed text-foreground">
          {why !== null && `${sentence(why)} `}{stopped && "A yes that nobody had fetched has ended. After the stop, a person says yes again. "}The steps on this page are off until then.
        </p>
      </div>
    </div>
  );
}

/** Of each system that both sides know: when Achilles was last read to the end, and why not since. */
export function ReadOf({ answer, now }: { answer: Doc; now: number }) {
  if (!Array.isArray(answer.pairs)) return <p className={WARN}>Not known: which systems both sides share.</p>;
  const pairs = docs(answer.pairs), refused = docs(answer.refused);
  return (
    <div className="space-y-2" data-testid="read-of-achilles">
      {pairs.length === 0 && <p className={WARN} data-testid="no-pairs">This system is not shared with Achilles yet, so nothing can be handed over. Whoever runs Athena-Backend adds it to the list of shared systems.</p>}
      <ul className="space-y-1.5">{pairs.map((one, i) => {
        const system = text(one.system) ?? "A system without a name", readAt = text(one.read_at), why = text(one.why_not_read);
        if (one.usable !== true) return <li key={i} className={WARN}><span className="font-medium">{system}:</span> nothing is handed over now. {sentence(text(one.why) ?? "why was not said")}</li>;
        const lately = why === null && readAt !== null && now - Date.parse(readAt) < A_WHILE_MS;
        return lately ? <li key={i} className={NOTE}><span className="font-medium text-foreground">{system}:</span> Achilles was last read on <Moment iso={readAt} />.</li>
          : <li key={i} className={WARN} data-testid="not-read-since"><span className="font-medium">{system}:</span> {readAt === null ? "Achilles was never read." : <>Achilles was not read since <Moment iso={readAt} />.</>} {why !== null && readAt !== null && sentence(why)} What it hands over waits there.</li>;
      })}</ul>
      {refused.length > 0 && (
        <details className={NOTE} data-testid="refused"><summary className="cursor-pointer font-medium text-foreground">{refused.length === 1 ? "1 document was not taken in" : `${refused.length} documents were not taken in`}</summary>
          <ul className="mt-1 space-y-1">{refused.map((one, i) => <li key={i}><Moment iso={text(one.at)} />: {sentence(text(one.says) ?? text(one.code) ?? "why was not said")}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function StandChips({ stand, one }: { stand: Stand; one: Doc }) {
  const severity = text(one.severity);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Chip tone={stand.tone} testId="stand">{stand.words}</Chip>
      <Chip tone={severityTone(severity)}>{severity === null ? "severity not known" : `${severity} severity`}</Chip>
      {stand.key !== "two_views" && viewsOf(one) !== null && <Chip tone="warning" testId="two-views-chip">Athena and Achilles do not agree</Chip>}
      {one.whole === false && <Chip tone="warning" testId="not-whole">a signature no longer counts</Chip>}
    </span>
  );
}

/**
 * Where the two say the opposite, by Athena-Backend's word: each in its own signed sentence, side by side and of the
 * same size, and under both what would settle it. Neither is the answer, and nothing here says who is right.
 */
export function TwoViews({ one }: { one: Doc }) {
  const views = viewsOf(one);
  if (views === null) return null;
  return (
    <section aria-label="Two views" className="space-y-3 rounded-lg border border-amber-400/60 p-4" data-testid="two-views">
      <h3 className="text-[15px] font-semibold text-foreground">Athena and Achilles do not agree</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {([["Athena", views.athena, "border-sky-400"], ["Achilles", views.achilles, "border-orange-400"]] as const).map(([name, says, edge]) => (
          <div key={name} className={`rounded-md border-t-2 bg-surface-1/50 p-3 ${edge}`} data-testid={`view-of-${name.toLowerCase()}`}>
            <p className="text-[13px] font-semibold text-foreground">{name} says</p>
            <p className="mt-1 text-[13px] leading-relaxed text-foreground">{says === null ? "What it says could not be read." : said(says)}</p>
          </div>
        ))}
      </div>
      <p className="text-[13px] leading-relaxed text-foreground" data-testid="what-settles-it"><span className="font-semibold">What would settle it:</span> {views.settles === null ? "that was not said." : ended(views.settles)}</p>
      <p className={NOTE}>Both are signed, and neither has the last word. The finding stays as it is until a person decides.</p>
    </section>
  );
}

/** What closed still needs. An empty list only where it is closed; null is said as that. */
export function StillMissing({ one }: { one: Doc }) {
  const missing = missingOf(one);
  if (one.state === "closed" || missing?.length === 0) return null;
  if (missing === null) return <Fact label="Missing before it can close"><span className="text-foreground">Achilles has nothing of it yet, so all of it</span></Fact>;
  return (
    <div className="text-[12px]" data-testid="missing">
      <p className="text-muted-foreground">Missing before it can close</p>
      <ul className="list-disc pl-5 leading-relaxed text-foreground">{missing.map((words, i) => <li key={i}>{capital(words)}</li>)}</ul>
    </div>
  );
}

export const NextStep = ({ next }: { next: { who: string; does: string } }) => (
  <p className="text-[13px] leading-relaxed text-foreground" data-testid="next-step"><span className="text-muted-foreground">Next step:</span> <span className="font-semibold">{next.who}.</span> {sentence(next.does)}</p>
);

/** Every line of a document as the service wrote it: first the sentence, then each field, none left out. */
export function Words({ answer }: { answer: Doc }) {
  if (!Array.isArray(answer.words) || answer.words.length === 0) return <p className={WARN}>The words of this document could not be read.</p>;
  const [first, ...fields] = lines(answer.words).map(said);
  return (
    <div className="space-y-3 rounded-lg border border-border/60 bg-surface-1/40 p-4" data-testid="words">
      <p className="text-[14px] font-medium leading-relaxed text-foreground">{first}</p>
      <dl className="space-y-1 text-[12px] leading-relaxed">{fields.map((line, i) => {
        const cut = line.indexOf(": ");
        return (
          <div key={i} className="sm:grid sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-x-3" data-testid="word-line">
            {cut < 0 ? <dd className="text-foreground [overflow-wrap:anywhere] sm:col-span-2">{line}</dd>
              : <><dt className="text-muted-foreground">{line.slice(0, cut)}</dt><dd className="text-foreground [overflow-wrap:anywhere]">{line.slice(cut + 2)}</dd></>}
          </div>
        );
      })}</dl>
    </div>
  );
}

/** What a draft rests on and no field of it says: the finding here, and this service's own check. */
export function RestsOn({ answer }: { answer: Doc }) {
  const rests = obj(answer.rests_on);
  if (rests === null) return null;
  return (
    <div className="space-y-1 rounded-lg border border-amber-400/50 p-4" data-testid="rests-on" data-usable={String(rests.usable)}>
      <p className="text-[13px] font-semibold text-foreground">Read this too. It stays here and is not in the document</p>
      <ul className="list-disc space-y-1 pl-5 text-[12px] leading-relaxed text-foreground">{list(rests.words).map((one, i) => <li key={i} className="[overflow-wrap:anywhere]">{sentence(text(one) ?? "a line that could not be read")}</li>)}</ul>
      {rests.usable !== true && <p className={WARN}>It cannot be used now, so no yes is offered.</p>}
    </div>
  );
}

/** What a page may do: one step at a time in the whole console, sent once, and what became of the last. */
export interface Steps { pending: StepName | null; busy: boolean; became: Became | null; take: (step: StepName, body: Doc) => void }

/**
 * The steps of one weak spot, or of the list (`handover` null: a draft). SAFETY: at most one is out, and it is the
 * only connection a step keeps; this server ends it in 20 seconds. No stop waits for it.
 */
export function useSteps(deployment: string, handover: string | null, onThread: (thread: Doc) => void = () => undefined): Steps {
  const client = useQueryClient(), of = `/api/assurance/deployments/${encodeURIComponent(deployment)}`, here = `${of}/handovers${handover === null ? "" : `/${handover}`}`;
  const [became, setBecame] = useState<Became | null>(null), [pending, setPending] = useState<StepName | null>(null);
  const inFlight = useIsMutating({ mutationKey: RECORD_WRITE });
  const step = useMutation({
    mutationKey: RECORD_WRITE,
    mutationFn: async ({ name, body }: { name: StepName; body: Doc }) => {
      const res = await apiFetch("POST", name === "draft" ? `${of}/handovers/drafts` : `${here}/${name}`, body);
      // A session that ended, or a password that has to be changed: the console shows its own page for it.
      if (res.status === 401 || res.status === 403) await throwIfResNotOk(res.clone()).catch(() => undefined);
      return { status: res.status, body: obj(await res.json().catch(() => null)) };
    },
    onMutate: ({ name }) => { setBecame(null); setPending(name); },
    onSettled: (came, _error, { name }) => {
      const now = becameOf(name, came?.status ?? null, came?.body ?? null), answer = obj(came?.body?.answer), thread = obj(answer?.thread);
      // One read at a time: what is in hand is shown, and the rest is read when it is looked at.
      void client.invalidateQueries({ predicate: ({ queryKey: [at] }) => typeof at === "string" && (at.startsWith(`${of}/handovers`) || at === `${of}/decision-support`), refetchType: "none" });
      if (answer !== null && thread !== null) {
        const number = text(thread.handover);
        if (number !== null) client.setQueryData([`${of}/handovers/${number}`], answer);
        onThread(thread);
      } else void client.refetchQueries({ queryKey: [here], exact: handover !== null, type: "active" });
      setBecame(now);
      setPending(null);
    },
  });
  return { pending, busy: inFlight > 0, became, take: (name, body) => { if (inFlight === 0) step.mutate({ name, body }); } };
}

export function WhatCame({ became }: { became: Became | null }): ReactNode {
  if (became === null) return null;
  return <p role="status" data-testid="step-became" data-done={String(became.done)} className={`rounded-md border px-3 py-2 text-[13px] leading-relaxed ${became.done === true ? "border-border/60 bg-surface-1/40 text-foreground" : "border-amber-400/60 bg-amber-400/10 text-foreground"}`}>{said(became.words)}</p>;
}
