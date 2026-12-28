/**
 * The question form of a new replica: one screen of questions at a time, kept in this browser as it
 * is filled in; the scramble beside it; and the build. The form never leaves this browser but for
 * the service's own check, its draws and the build.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { ArrowLeft, ArrowRight, Hammer, Shuffle } from "lucide-react";
import { NotInHand, served } from "@/components/authority/parts";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import {
  EMPTY, answerWords, answersFrom, applies, documentOf, drawFrom, keepForm, kept, sameText, savedForm, screensOf, targetOf, withFollowUps,
  type Answer, type Checked, type Conflict, type Draw, type FormDocument, type Job, type Question, type QuestionForm, type Sample, type Saved,
} from "@/lib/replicas";
import { cn } from "@/lib/utils";
import { Copied, Panel, replicasChanged } from "./parts";
import QuestionField from "./QuestionField";
import { rememberBuild } from "./saved/model";
import { SaveTest } from "./saved/SaveTest";

const BUILD = "build";
const HOW: Record<string, string> = { "a little": "One to three answers change", "a lot": "About half of what may change", everything: "Every answer is drawn again" };
const FIELD = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

function Together({ checked, error, questions }: { checked: Checked | undefined; error: unknown; questions: Question[] }) {
  const nameOf = (id: string) => questions.find((one) => one.id === id)?.text ?? id;
  const line = (one: Conflict, tone: string) => (
    <li key={one.rule} className={cn("border-l-2 pl-3 text-sm leading-relaxed", tone)}>
      <span className="text-foreground">{one.why}</span>
      <span className="block text-xs text-muted-foreground">{one.questions.map(nameOf).join(" · ")}</span>
    </li>
  );
  const apart = checked?.does_not_go_together ?? [];
  const unlikely = checked?.unlikely_together ?? [];
  return (
    <div role="status" data-testid="goes-together" className="space-y-2">
      {error ? <p className="text-sm text-muted-foreground">Whether the answers go together could not be asked: {errorMessage(error)}</p>
        : checked === undefined ? <p className="text-sm text-muted-foreground">Asking whether the answers go together…</p>
          : apart.length + unlikely.length === 0 ? <p className="text-sm text-muted-foreground">No two of these answers contradict each other by the service&apos;s rules.</p> : (
            <>
              {apart.length > 0 && <><p className="text-sm font-medium text-foreground">These do not go together</p><ul className="space-y-2">{apart.map((one) => line(one, "border-sev-high/70"))}</ul></>}
              {unlikely.length > 0 && <><p className="text-sm font-medium text-foreground">These are unlikely together</p><ul className="space-y-2">{unlikely.map((one) => line(one, "border-sev-medium/70"))}</ul></>}
            </>
          )}
    </div>
  );
}

export default function NewReplica({ person }: { person: string }) {
  const form = useQuery<QuestionForm>({ queryKey: ["/api/replicas/questions"], staleTime: Infinity });
  const samples = useQuery<{ samples: Sample[] }>({ queryKey: ["/api/replicas/samples"], staleTime: Infinity });
  if (form.data === undefined || form.isError) return <NotInHand source={served(form)} what="the question form" />;
  if (samples.data === undefined || samples.isError) return <NotInHand source={served(samples)} what="the samples" />;
  return <Filled person={person} form={form.data} samples={samples.data.samples} />;
}

function Filled({ person, form, samples }: { person: string; form: QuestionForm; samples: Sample[] }) {
  const [, go] = useLocation();
  const link = new URLSearchParams(useSearch()).get("with");
  const questions = useMemo(() => withFollowUps(form.questions), [form]);
  const screens = useMemo(() => screensOf(form), [form]);
  const [saved, setSaved] = useState<Saved>(() => {
    const held = savedForm(person);
    const begun = answersFrom(link);
    return Object.keys(begun).length > 0 ? { ...held, ...kept(form, { ...held.answers, ...begun }, held.locked), drawn: null } : held;
  });
  const [stored, setStored] = useState(true);
  const [at, setAt] = useState(0);
  const [howMuch, setHowMuch] = useState(form.how_much[0]);
  const [useMap, setUseMap] = useState(false);
  const [typed, setTyped] = useState("");
  const [ended, setEnded] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const document = useMemo(() => documentOf(saved), [saved]);
  const text = sameText(document);

  useEffect(() => { setStored(keepForm(person, saved)); }, [person, saved]);

  // The service's word on the answers, asked once they have rested for a moment. One that comes late, of answers since changed, is dropped.
  const [check, setCheck] = useState<{ data?: Checked; error?: unknown }>({});
  const asked = useRef(document);
  asked.current = document;
  useEffect(() => {
    let late = false;
    const timer = window.setTimeout(() => {
      apiRequest("POST", "/api/replicas/form/check", { form: asked.current }).then((res) => res.json())
        .then((data: Checked) => { if (!late) setCheck({ data }); }, (error: unknown) => { if (!late) setCheck({ error }); });
    }, 400);
    return () => { late = true; window.clearTimeout(timer); };
  }, [text]);

  const change = (next: Partial<Saved>) => setSaved((held) => ({ ...held, ...next }));
  const answer = (name: string, value: Answer | undefined) => setSaved((held) => {
    const answers = { ...held.answers };
    if (value === undefined) delete answers[name];
    else answers[name] = value;
    return { ...held, ...kept(form, answers, held.locked) };
  });

  const take = (draw: Draw, from: FormDocument) => {
    setSaved((held) => ({
      ...held, answers: draw.form.answers, locked: draw.form.locked, special: draw.form.special_instructions,
      drawn: { number: draw.number, changed: draw.changed, target: sameText(draw.form), from },
      numbers: [{ number: draw.number, from }, ...held.numbers.filter((one) => one.number !== draw.number)].slice(0, 20),
    }));
  };
  const scramble = useMutation({
    mutationFn: () => drawFrom(document, howMuch, useMap ? { use_map: true } : {}),
    onSuccess: (draw) => { take(draw, document); setEnded(null); },
    onError: (cause) => setEnded(errorMessage(cause)),
  });
  const bring = useMutation({
    mutationFn: () => {
      const known = saved.numbers.find((one) => one.number === typed.trim().toUpperCase());
      return targetOf(typed, [...(known ? [known.from] : []), document, documentOf(EMPTY)]);
    },
    onSuccess: (found) => {
      if (typeof found === "string") return setEnded(found);
      take(found.draw, found.from);
      setTyped("");
      setEnded("The target of this number is in the form again.");
    },
    onError: (cause) => setEnded(errorMessage(cause)),
  });
  const sample = samples.find((one) => one.name === saved.sample);
  const weakness = sample?.weaknesses?.find((one) => one.id === saved.weakness);
  const wanted = { sample: saved.sample, form: document, weakness: weakness?.id ?? null, blind: weakness !== undefined && saved.blind };
  const build = useMutation({
    mutationFn: async (): Promise<Job> => (await apiRequest("POST", "/api/replicas", wanted)).json(),
    onSuccess: (job) => { rememberBuild(job.id, wanted); replicasChanged(); go(`/replicas/${job.id}`); },
  });

  const show = (next: number) => {
    setAt(next);
    window.setTimeout(() => heading.current?.focus(), 0);
  };
  const shownOf = (list: Question[]) => list.filter((one) => one.answered_by === undefined && applies(one, saved.answers));
  const answeredOf = (list: Question[]) => shownOf(list).filter((one) => one.id in saved.answers).length;
  const steps = [...screens.map(({ id, title, questions: list }) => ({ id, title, said: `${answeredOf(list)} of ${shownOf(list).length}` })), { id: BUILD, title: "Build", said: "" }];
  const screen = screens[at];
  const changedNow = new Set(saved.drawn?.changed.map((one) => one.question));
  const edited = saved.drawn !== null && saved.drawn.target !== text;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)_320px]" data-testid="new-replica">
      {/* The screens of the form */}
      <nav aria-label="Screens of the form" className="lg:sticky lg:top-20">
        <label className="block text-sm text-muted-foreground lg:hidden">
          Screen {at + 1} of {steps.length}
          <select className={cn(FIELD, "mt-1")} value={at} onChange={(e) => show(Number(e.target.value))}>
            {steps.map((one, i) => <option key={one.id} value={i}>{one.title}{one.said && ` (${one.said} answered)`}</option>)}
          </select>
        </label>
        <ol className="hidden space-y-1 lg:block">
          {steps.map((one, i) => (
            <li key={one.id}>
              <button type="button" onClick={() => show(i)} aria-current={i === at ? "step" : undefined} data-testid={`screen-${one.id}`}
                className={cn("flex w-full items-baseline justify-between gap-2 rounded-md px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  i === at ? "bg-primary/10 font-medium text-foreground" : "text-muted-foreground hover:bg-surface-1/60 hover:text-foreground")}>
                <span>{one.title}</span><span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{one.said}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground lg:px-3" data-testid="form-kept">
          {stored ? "Kept in this browser as you go." : "This browser did not keep the form: it is gone when this page is left."}
        </p>
      </nav>

      {/* One screen */}
      <div className="min-w-0 rounded-xl border border-card-border/60 bg-card/50 p-4 shadow-sm md:p-6">
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold text-foreground focus:outline-none">{screen?.title ?? "Build"}</h2>
        {screen ? (
          <div className="mt-2 divide-y divide-border/60">
            {screen.questions.filter((one) => one.answered_by !== undefined || applies(one, saved.answers)).map((one) => (one.answered_by !== undefined ? (
              <label key={one.id} className="block py-4 text-[15px] font-medium text-foreground">
                {one.text}
                <textarea rows={4} maxLength={one.max_length} value={saved.special} onChange={(e) => change({ special: e.target.value })}
                  className="mt-2.5 w-full rounded-md border border-input bg-background p-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">Text for a person. The service carries none of it out, and no draw changes it.</span>
              </label>
            ) : (
              <QuestionField key={one.id} question={one} value={saved.answers[one.id]} locked={saved.locked.includes(one.id)} changed={changedNow.has(one.id)}
                onAnswer={(value) => answer(one.id, value)}
                onLock={(on) => change({ locked: on ? [...saved.locked, one.id] : saved.locked.filter((name) => name !== one.id) })} />
            )))}
          </div>
        ) : (
          <div className="mt-4 space-y-6" data-testid="build-screen">
            <p className="border-l-2 border-primary/50 pl-4 text-sm leading-relaxed text-foreground">
              The copy is made from the sample you pick here. The form is compared with it, by language, database and outside services; no other answer changes the copy.
            </p>
            <label className="block text-[15px] font-medium text-foreground">
              Sample
              <select className={cn(FIELD, "mt-2 block max-w-md font-normal")} value={sample?.name ?? ""} onChange={(e) => change({ sample: e.target.value, weakness: "", blind: false })} data-testid="select-sample">
                <option value="">Pick a sample</option>
                {samples.map((one) => <option key={one.name} value={one.name}>{one.name}: {one.what}</option>)}
              </select>
              {sample && <span className="mt-1.5 block text-xs font-normal text-muted-foreground">Written in {sample.language}. The machine that builds it needs {sample.needs}.</span>}
            </label>
            <label className="block text-[15px] font-medium text-foreground">
              Weakness
              <select className={cn(FIELD, "mt-2 block max-w-md font-normal")} disabled={!sample} value={weakness?.id ?? ""} onChange={(e) => change({ weakness: e.target.value, blind: e.target.value === "" ? false : saved.blind })} data-testid="select-weakness">
                <option value="">None: nothing is changed on purpose</option>
                {sample?.weaknesses?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
              </select>
              <span className="mt-1.5 block text-xs font-normal leading-relaxed text-muted-foreground">
                {sample?.weaknesses === null ? "The service named no weakness to this console." : "A teaching weakness, planted on purpose. The build proves it before it seals the copy."}
              </span>
            </label>
            <div>
              <label className={cn("inline-flex items-center gap-3 text-[15px] font-medium text-foreground", !weakness && "opacity-60")}>
                <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" disabled={!weakness} checked={weakness !== undefined && saved.blind} onChange={(e) => change({ blind: e.target.checked })} data-testid="check-blind" />
                Blind copy
              </label>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                The open side of a blind copy does not say whether anything was changed on purpose. Its answer key does. {weakness ? "" : "It needs a weakness."}
              </p>
            </div>
            <Together checked={check.data} error={check.error} questions={questions} />
            {(check.data?.does_not_go_together.length ?? 0) > 0 && <p className="text-sm text-muted-foreground">The build does not refuse such a form. What contradicts itself is written down with the answer key.</p>}
            {build.isError && <p role="alert" className="text-sm text-sev-high">Not known to have begun: {errorMessage(build.error)}</p>}
            <Button size="lg" disabled={!sample || build.isPending} onClick={() => build.mutate()} data-testid="button-build">
              <Hammer aria-hidden="true" />{build.isPending ? "Asking for the build" : "Build"}
            </Button>
            {sample && <SaveTest build={wanted} />}
          </div>
        )}
        <div className="mt-6 flex justify-between gap-3 border-t border-border/60 pt-4">
          <Button variant="outline" disabled={at === 0} onClick={() => show(at - 1)}><ArrowLeft aria-hidden="true" />Back</Button>
          {at < steps.length - 1 && <Button onClick={() => show(at + 1)} data-testid="button-next">{steps[at + 1].title}<ArrowRight aria-hidden="true" /></Button>}
        </div>
      </div>

      {/* The scramble */}
      <aside aria-label="Scramble" className="space-y-6 lg:sticky lg:top-20">
        <Panel title="Scramble" about="Draws a new target from this form. Locked answers stay as they are." testId="scramble">
          <div className="space-y-4">
            <fieldset>
              <legend className="sr-only">How much is drawn again</legend>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background/60 p-1">
                {form.how_much.map((one) => (
                  <label key={one} className={cn("relative cursor-pointer rounded-md px-1 py-2 text-center text-sm focus-within:ring-1 focus-within:ring-ring", howMuch === one ? "bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
                    <input type="radio" name="how-much" className="absolute inset-0 cursor-pointer appearance-none opacity-0" checked={howMuch === one} onChange={() => setHowMuch(one)} />
                    {one}
                  </label>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">{HOW[howMuch] ?? ""}</p>
            </fieldset>
            <label className="flex items-start gap-2.5 text-sm text-foreground">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" checked={useMap} onChange={(e) => setUseMap(e.target.checked)} />
              <span>Prefer what was never tested<span className="block text-xs leading-relaxed text-muted-foreground">Such a number stops coming back once the map has grown.</span></span>
            </label>
            <Button className="w-full" onClick={() => scramble.mutate()} disabled={scramble.isPending} data-testid="button-scramble">
              <Shuffle aria-hidden="true" />{scramble.isPending ? "Drawing" : "Scramble"}
            </Button>
            {saved.drawn && (
              <div className="space-y-1.5 border-t border-border/60 pt-4">
                <p className="text-sm font-medium text-foreground">Number of this target</p>
                <Copied value={saved.drawn.number} what="the number" testId="draw-number" />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {edited ? "You have changed the form since. The number brings back the target as it was drawn." : "It brings this target back in this browser. Elsewhere it needs the same starting form."}
                </p>
              </div>
            )}
            <form className="space-y-1.5 border-t border-border/60 pt-4" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) bring.mutate(); }}>
              <label className="block text-sm font-medium text-foreground" htmlFor="replica-number">Bring a target back</label>
              <div className="flex gap-2">
                <input id="replica-number" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type a number" autoComplete="off" spellCheck={false} className={cn(FIELD, "min-w-0 font-mono text-xs")} />
                <Button type="submit" variant="outline" className="min-h-10" disabled={bring.isPending || typed.trim() === ""}>Bring back</Button>
              </div>
            </form>
            {ended && <p role="status" className="text-sm leading-relaxed text-foreground" data-testid="draw-said">{ended}</p>}
          </div>
        </Panel>
        {screen && <Panel title="Do the answers go together?"><Together checked={check.data} error={check.error} questions={questions} /></Panel>}
        {saved.drawn && (
          <Panel title="What the last draw changed" testId="what-changed">
            {saved.drawn.changed.length === 0 ? <p className="text-sm text-muted-foreground">Nothing.</p> : (
              <ul className="relative max-h-96 space-y-3 overflow-y-auto pr-2" tabIndex={0} aria-label="Changed answers">
                {saved.drawn.changed.map(({ question, before, after }) => {
                  const asked = questions.find((one) => one.id === question);
                  return (
                    <li key={question} className="text-sm leading-snug">
                      <span className="block text-xs text-muted-foreground">{asked?.text ?? question}</span>
                      <span className="text-muted-foreground">{answerWords(asked, before)}</span>
                      <span aria-hidden="true" className="mx-1.5 text-muted-foreground">→</span><span className="sr-only"> is now </span>
                      <span className="font-medium text-foreground">{answerWords(asked, after)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <Button variant="outline" size="sm" className="mt-4" onClick={() => { const { from } = saved.drawn!; change({ answers: from.answers, locked: from.locked, special: from.special_instructions, drawn: null }); }}>
              Go back to the form before this draw
            </Button>
          </Panel>
        )}
      </aside>
    </div>
  );
}
