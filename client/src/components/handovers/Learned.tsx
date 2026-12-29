/**
 * What we learned: which check and which repair held up, over the weak spots that Athena and Achilles handed each other
 * (athena-backend assurance/handovers/learned.py). The lessons are of several customers and name none. Below them
 * stands what is of the chosen system alone, and the order that is proposed for a weak spot, beside the shipped one.
 *
 * WHO SEES IT is Athena-Backend's to say: an administrator or an analyst the lessons and the orders, and whoever is
 * given a system its own counts. Only an administrator writes. Its refusals stand here in its own words.
 *
 * SAFETY: nothing here starts, stops or repairs anything, and no stop waits for it. One read at a time.
 */
import { useState, type ReactNode } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Sprout } from "lucide-react";
import { Section, served } from "@/components/authority/parts";
import { RECORD_WRITE } from "@/components/authority/recordWrite";
import { BUTTON, NOTE, WARN, useAdmin } from "@/components/records/parts";
import { obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import type { Became } from "@/lib/handovers";
import { OLDER, cameOf, lessonsOf, listsOf, namedIn, type LearnedStep, type Lists } from "@/lib/learned";
import { apiFetch, throwIfResNotOk } from "@/lib/queryClient";
import { SamplePanelLabel, isSampleMode } from "@/sample";
import { Held, Helped, Lessons, OfThisSystem, Orders, type Chosen, type LearnedSteps } from "./learnedParts";
import { WhatCame, sentence } from "./parts";

const icon = <Sprout className="h-4 w-4 shrink-0 text-primary" />;

/** What stands in place of an answer that is not in hand; null where it is. A backend without the route is said as that, and never as nothing learned. */
function insteadOf(query: UseQueryResult<unknown>, what: string): ReactNode {
  const source = served(query);
  if (source.state === "loading") return <p className={NOTE} data-testid="read-loading">Reading {what}…</p>;
  if (source.state === "ready") return obj(source.data) === null ? <p className={WARN} data-testid="not-known">Not known: {what}. The answer could not be read.</p> : null;
  if (notKeptYet(query.error)) return <p className="text-[13px] text-foreground" data-testid="older-backend">Not on this backend yet. {OLDER}</p>;
  return <div className="space-y-2"><p className={WARN} data-testid="not-known">Not known: {what}. {sentence(source.message)}</p><button type="button" className={BUTTON} disabled={query.isFetching} onClick={() => void query.refetch()}>Read again</button></div>;
}

/** The steps of the page, or of one system on it. At most one is out in the whole console, and this server ends it in 20 seconds. */
function useLearnedSteps(at: string): LearnedSteps {
  const client = useQueryClient(), [became, setBecame] = useState<Became | null>(null), [pending, setPending] = useState<LearnedStep | null>(null);
  const inFlight = useIsMutating({ mutationKey: RECORD_WRITE });
  const step = useMutation({
    mutationKey: RECORD_WRITE,
    mutationFn: async ({ name, body }: { name: LearnedStep; body: Doc }) => {
      const res = await apiFetch("POST", `${at}/${name}`, body);
      if (res.status === 401 || res.status === 403) await throwIfResNotOk(res.clone()).catch(() => undefined);
      return { status: res.status, body: obj(await res.json().catch(() => null)) };
    },
    onMutate: ({ name }) => { setBecame(null); setPending(name); },
    onSettled: (came, _error, { name }) => {
      const answer = obj(came?.body?.answer);
      if (answer !== null) client.setQueryData([at], answer);
      // What it changes elsewhere is read again, and so is this where it did not come back.
      void client.invalidateQueries({ predicate: ({ queryKey: [one] }) => typeof one === "string" && (one.endsWith("/handovers/proposed") || (one === at ? answer === null : one === "/api/assurance/learned")) });
      setBecame(cameOf(name, came?.status ?? null, came?.body ?? null));
      setPending(null);
    },
  });
  return { pending, busy: inFlight > 0, became, take: (name, body) => { if (inFlight === 0) step.mutate({ name, body }); } };
}

function AboutLessons({ answer, admin, lists, steps }: { answer: Doc; admin: boolean; lists: Lists; steps: LearnedSteps }) {
  return (
    <>
      <WhatCame became={steps.became} />
      <Section title="Which check and which repair held up" icon={icon} testId="lessons-section">
        {isSampleMode() && <SamplePanelLabel />}
        <Lessons answer={answer} admin={admin} steps={steps} />
      </Section>
      <Section title="Did it help?" testId="helped-section"><Helped value={answer.helped} /></Section>
      <Section title="What is set aside" testId="held-section"><Held answer={answer} admin={admin} lists={lists} steps={steps} /></Section>
    </>
  );
}

/** The weak spot of the first lesson, where there is one: there an order moved. */
function firstOf(answer: Doc | null): Chosen {
  const named = answer === null ? null : (lessonsOf(answer) ?? []).map(namedIn).find((one) => one !== null);
  return { kind: named?.kind ?? "not_known", place: named?.place ?? "not_known" };
}

export default function LearnedScreen({ deployment }: { deployment: string }) {
  const admin = useAdmin(), here = deployment !== "", [chosen, setChosen] = useState<Chosen | null>(null);
  const lessons = useQuery<unknown>({ queryKey: ["/api/assurance/learned"] }), source = served(lessons), answer = source.state === "ready" ? obj(source.data) : null;
  const system = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/learned`], enabled: here && !lessons.isPending });
  const { kind, place } = chosen ?? firstOf(answer), ofIt = here && answer !== null && !system.isPending;
  const proposed = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/proposed`, { kind, place }], enabled: ofIt });
  // Only for the words of its lists; without them the page shows each word as it came.
  const offers = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/offers`], enabled: ofIt && !proposed.isPending });
  const lists = listsOf(offers.isPlaceholderData ? null : offers.data);
  const steps = useLearnedSteps("/api/assurance/learned"), yes = useLearnedSteps(`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/learned`);
  const instead = insteadOf(system, "what this system's own tries came to"), own = obj(system.data);
  return (
    <div className="space-y-4">
      {answer === null ? <Section title="Which check and which repair held up" icon={icon} testId="lessons-section">{insteadOf(lessons, "what was learned")}</Section> : <AboutLessons answer={answer} admin={admin} lists={lists} steps={steps} />}
      {!here ? <p className="text-[13px] text-muted-foreground" data-testid="choose-for-more">Choose a deployment above for its own tries, its customer&apos;s yes and the order proposed for it.</p> : (
        <>
          <WhatCame became={yes.became} />
          {instead !== null || own === null ? !notKeptYet(lessons.error) && <Section title="This system's own tries" testId="own-section">{instead}</Section> : <OfThisSystem answer={own} admin={admin} lists={lists} steps={yes} />}
          {answer !== null && <Orders answer={insteadOf(proposed, "") === null ? obj(proposed.data) : null} instead={insteadOf(proposed, "the proposed order")} chosen={{ kind, place }} choose={setChosen} lists={lists} />}
        </>
      )}
    </div>
  );
}

export interface LearnedSample { lessons: Doc; system: Doc; proposed: Doc; offers: Doc }
/** The sample: drawn by the same code, and a press sends nothing. */
export function LearnedSampleScreen({ sample }: { sample: LearnedSample }) {
  const [pressed, setPressed] = useState(false), lists = listsOf(sample.offers), chosen = { kind: text(sample.proposed.kind)!, place: text(sample.proposed.place)! };
  const quiet: LearnedSteps = { pending: null, busy: false, became: null, take: () => setPressed(true) }, steps = { ...quiet, became: pressed ? { done: false, words: "This is sample data. Nothing was sent." } : null };
  return (
    <div className="space-y-4">
      <AboutLessons answer={sample.lessons} admin lists={lists} steps={steps} />
      <OfThisSystem answer={sample.system} admin lists={lists} steps={quiet} />
      <Orders answer={sample.proposed} instead={null} chosen={chosen} choose={() => setPressed(true)} lists={{ ...lists, kinds: null, places: null }} />
    </div>
  );
}
