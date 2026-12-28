/**
 * Say what to build: a person's words, what was understood of them and what was not, the plan, and
 * the yes to exactly that plan. A follow-up wish goes into the same box. The replica service reads
 * the words and makes the plan (server/replicas.ts); a build begins with the digest of the plan that
 * is on the screen, and by nothing else. When the plan has changed meanwhile, the new one is shown
 * and asked about anew. The words are kept nowhere: they are gone when the page is left.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { MessageSquareText, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { ApiError } from "@/lib/queryClient";
import type { FormDocument, Job, QuestionForm } from "@/lib/replicas";
import { formOf, leftOver, openIn, planOf, readAgain, readWords, sayYes, talkOf, touched, unsettled, type Plan, type Talk } from "@/lib/replicaPrompt";
import AiSeat from "./AiSeat";
import { Panel, replicasChanged } from "./parts";
import PlanView from "./PlanView";
import { rememberBuild, type Build } from "./saved/model";
import { SaveTest } from "./saved/SaveTest";
import { useLatest } from "./useLatest";
import WhatWasUnderstood from "./WhatWasUnderstood";

const EXAMPLES = [
  "a customer portal in Python for a chain of bicycle shops, written by juniors, with one hole where a customer sees somebody else's bill",
  "a ticket system for a government agency in JavaScript, with one hole: sql injection. Draw the rest.",
  "a web shop in Python for a family business, with payments and no hole",
];
/** The most the service reads. */
const MOST = 4000;

/** A refusal of the service without its first word, which the sentence around it says already. */
export const refusalWords = (cause: unknown): string => errorMessage(cause).replace(/^refused: /, "");
const isOlder = (cause: unknown): boolean => cause instanceof ApiError && cause.status === 501;

export interface Planned { plan?: Plan; refusal?: unknown; open: number | null; round: number }

export default function SayWhatToBuild({ onForm }: { onForm: () => void }) {
  const [, go] = useLocation();
  const questions = useQuery<QuestionForm>({ queryKey: ["/api/replicas/questions"], staleTime: Infinity });
  const [text, setText] = useState("");
  const [talk, setTalk] = useState<Talk | null>(null);
  const [draw, setDraw] = useState(false);
  const [seed, setSeed] = useState<number | null>(null);
  /** Counts the beginnings: a plan of what was said before "Start again" is none of this. */
  const [round, setRound] = useState(0);
  /** The plan that the last wish was said about. */
  const [planBefore, setPlanBefore] = useState<Plan | null>(null);
  /** The digest that a yes was refused for, because the plan had become another. */
  const [changedFrom, setChangedFrom] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const understood = useRef<HTMLHeadingElement>(null);
  const planHead = useRef<HTMLHeadingElement>(null);
  const field = useId();

  const form = talk && formOf(talk, questions.data);
  const asks = talk ? unsettled(talk) : [];
  const { held, put } = useLatest<Planned>(
    form && asks.length === 0 ? JSON.stringify([form, draw, round]) : null,
    async () => {
      const open = touched(talk!) ? await openIn(form!).catch(() => null) : talk!.reading.open.length;
      return planOf(form!, seed, draw).then((plan) => ({ plan, open, round }), (refusal: unknown) => ({ refusal, open, round }));
    },
    150,
  );
  const current = form !== null && asks.length === 0 && held?.of === JSON.stringify([form, draw, round]);
  const planned = held?.data?.round === round ? held.data : undefined;
  useEffect(() => { if (planned?.plan) setSeed(planned.plan.seed); }, [planned]);

  const read = useMutation({
    mutationFn: async ({ text: said, before }: { text: string; before: FormDocument | null }) => ({ said, before, reading: await readWords(said, before) }),
    onSuccess: ({ said, before, reading }) => {
      setPlanBefore(before === null ? null : planned?.plan ?? null);
      setTalk((old) => talkOf({ text: said, before }, reading, before === null ? null : old));
      setDraw((on) => reading.draw || (before !== null && on));
      setChangedFrom(null);
      setText("");
      window.setTimeout(() => understood.current?.focus(), 0);
    },
  });
  const build = useMutation({
    mutationFn: async (shown: Plan): Promise<{ job: Job } | { now: Plan }> => {
      try {
        return { job: await sayYes(shown) };
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 409) throw cause;
        // No yes to the plan as it is now: that plan is read again, and nothing is agreed to here.
        const now = await planOf(form!, shown.seed, draw).catch(() => { throw cause; });
        if (now.digest === shown.digest) throw cause;
        return { now };
      }
    },
    onSuccess: (got, shown) => {
      if ("job" in got) { rememberBuild(got.job.id, keptOf(shown)); replicasChanged(); return go(`/replicas/${got.job.id}`); }
      put({ plan: got.now, open: planned?.open ?? null, round });
      setChangedFrom(shown.digest);
      window.setTimeout(() => planHead.current?.focus(), 0);
    },
  });

  /** What a saved test keeps of a plan: enough to make the same copy again. */
  const keptOf = (plan: Plan): Build => ({ form: plan.form, seed: plan.seed, weakness: plan.weakness?.id ?? null, blind: false, words: (talk?.said ?? []).join("\n").slice(0, MOST) });
  const change = (next: (talk: Talk) => Talk) => { setTalk((old) => old && next(old)); setChangedFrom(null); build.reset(); };
  const startAgain = () => {
    setText(talk?.said[0] ?? "");
    setTalk(null); setDraw(false); setSeed(null); setPlanBefore(null); setChangedFrom(null); setRound((n) => n + 1);
    read.reset(); build.reset();
    box.current?.focus();
  };
  const submit = () => { if (text.trim() !== "" && !read.isPending) read.mutate({ text: text.trim(), before: form }); };

  return (
    <div className="space-y-6" data-testid="say-what-to-build">
      <Panel title={talk ? "Say what to change" : "Say what to build"} testId="prompt-box"
        about={talk ? "The next words change what is below. Nothing is built before you say yes to the plan." : "In your own words. You see what was understood, then the plan. Nothing is built before you say yes to it."}>
        {talk && (
          <ol className="mb-3 space-y-1 text-sm" aria-label="Said so far" data-testid="said-so-far">
            {talk.said.map((one, at) => (
              <li key={at} className="flex gap-2 text-muted-foreground"><MessageSquareText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><q className="min-w-0 break-words text-foreground">{one}</q></li>
            ))}
          </ol>
        )}
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label htmlFor={field} className="sr-only">{talk ? "What to change" : "What to build"}</label>
          <textarea id={field} ref={box} rows={talk ? 2 : 3} maxLength={MOST} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}
            placeholder={talk ? "the same, but in JavaScript" : "a customer portal in Python for a chain of shops"} data-testid="input-prompt"
            className="w-full rounded-lg border border-input bg-background p-4 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          {!talk && (
            <div className="mt-3">
              <p className="text-xs text-muted-foreground" id={`${field}-examples`}>Or begin with one of these</p>
              <ul className="mt-1.5 grid gap-2 md:grid-cols-3" aria-labelledby={`${field}-examples`}>
                {EXAMPLES.map((one, at) => (
                  <li key={one}>
                    <button type="button" onClick={() => { setText(one); box.current?.focus(); }} data-testid={`example-${at}`}
                      className="flex h-full w-full items-start rounded-lg border border-border bg-background/60 px-3 py-2.5 text-left text-sm leading-snug text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {one}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" disabled={text.trim() === "" || read.isPending} data-testid="button-read">{read.isPending ? "Reading" : "Read this"}</Button>
            {talk && <Button type="button" size="lg" variant="outline" onClick={startAgain} data-testid="button-start-again"><RotateCcw aria-hidden="true" />Start again</Button>}
          </div>
        </form>
        {read.isError && (
          <div role="alert" className="mt-4 text-sm text-foreground" data-testid="not-read">
            {isOlder(read.error) ? errorMessage(read.error) : `The words could not be read: ${refusalWords(read.error)}`}
            {" "}<button type="button" onClick={onForm} className="text-primary underline underline-offset-4">Fill in the form instead</button>
          </div>
        )}
        <p role="status" className="sr-only">
          {read.isPending ? "Reading the words" : talk ? `${talk.reading.answers.length} answers understood, ${leftOver(talk).length} not understood.` : ""}
        </p>
      </Panel>

      {talk && form && (
        <>
          <WhatWasUnderstood key={`${round} ${talk.said.length}`} talk={talk} form={form} questions={questions.data} heading={understood} asks={asks} onTalk={change}
            planned={current ? planned : undefined} open={touched(talk) ? (current ? planned?.open : undefined) : talk.reading.open.length}
            draw={draw} onDraw={(on) => { setDraw(on); setChangedFrom(null); build.reset(); }} />
          <AiSeat key={JSON.stringify(talk.asked)} asked={talk.asked} onReading={(reading) => { change((old) => readAgain(old, reading)); setDraw((on) => on || reading.draw); }} />
          <PlanView planned={planned} current={current} waitsFor={asks.length} questions={questions.data} before={planBefore}
            heading={planHead} changed={changedFrom !== null} building={build.isPending} error={build.isError ? build.error : null} onYes={(plan) => { setChangedFrom(null); build.mutate(plan); }} />
          {current && planned?.plan && <SaveTest build={keptOf(planned.plan)} />}
        </>
      )}
    </div>
  );
}
