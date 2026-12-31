/**
 * From Achilles: the weak spots that Athena and Achilles hand each other about one deployment (athena-backend
 * assurance/handovers). The list, what Achilles got through and is not closed first; and one weak spot, from seen to
 * closed, with what a person may do with it.
 *
 * WHO SEES IT is Athena-Backend's to say: an administrator, the system's owner, and the people named for it. Everybody
 * else is told that there is no such system for them, and so is this page's reader. An older Athena-Backend has no
 * such routes, and the page says that in one sentence.
 *
 * WHAT IS NOT KNOWN stays so: whether the system is stopped, whether Achilles got through, when it was last read.
 *
 * SAFETY: no Stop is on this page and none waits for it. It asks one thing after another: the list and then what is
 * named beside the release decision; or one weak spot, then its draft in words, and one more thing that somebody
 * opens. So it keeps one connection to this server at a time, two while something is opened, and one for a step. It
 * asks nothing again by itself, and it opens no window over the page.
 */
import { useState, type ReactNode } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from "lucide-react";
import { Fact, Moment, Section, served } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import type { DecisionSupport } from "@/components/authority/types";
import { BUTTON, NOTE, WARN } from "@/components/records/parts";
import { isConfirmedNotServed, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { DEPLOYMENT_ID } from "@/lib/menu";
import { THEIRS, docs, gotThrough, hrefOf, isClosed, nextOf, said, sameSystem, standOf, strengthWords } from "@/lib/handovers";
import { repairHref } from "@/lib/repairPlan";
import { plainHttps } from "@shared/other-consoles";
import { SamplePanelLabel, isSampleMode } from "@/sample";
import { NextStep, ReadOf, StandChips, StillMissing, StopFirst, TwoViews, WhatCame, Words, sentence, useSteps, type Steps } from "./parts";
import { Story } from "./Story";
import { Answer, DraftForm, ReadThenYes, TakeBack, TakeOnOrNot, Tasks, offBecause } from "./Yes";

const icon = <ArrowLeftRight className="h-4 w-4 shrink-0 text-primary" />;

/** What stands in place of an answer that is not in hand; null where it is. */
function insteadOf(query: UseQueryResult<unknown>, what: string): ReactNode {
  const source = served(query);
  if (source.state === "loading") return <p className={NOTE} data-testid="read-loading">Reading {what}…</p>;
  if (source.state === "ready") return obj(source.data) === null ? <p className={WARN} data-testid="not-known">Not known: {what}. The answer could not be read.</p> : null;
  if (notKeptYet(query.error)) return <p className={NOTE} data-testid="older-backend">Not known: this Athena-Backend has no handovers yet. A newer version does.</p>;
  if (isConfirmedNotServed(query.error)) return <p className={NOTE} data-testid="no-such-system">{source.message.includes("no such system") ? "There is no such system for you. An administrator, the owner of the system and the people who are given it read this page." : "There is no such weak spot for you."}</p>;
  return <p className={WARN} data-testid="not-known">Not known: {what}. {sentence(source.message)}</p>;
}
const ReadAgain = ({ query, at }: { query: UseQueryResult<unknown>; at?: boolean }) => (
  <p className="flex flex-wrap items-center gap-3"><button type="button" className={BUTTON} disabled={query.isFetching} onClick={() => void query.refetch()} data-testid="button-read-again">{query.isFetching ? "Reading…" : "Read again"}</button>
    {at === true && query.dataUpdatedAt > 0 && <span className={NOTE}>Read on <Moment iso={new Date(query.dataUpdatedAt).toISOString()} />.</span>}</p>
);

// ---- the list ----

const WhatFor = () => (
  <p className={`${NOTE} max-w-3xl`} data-testid="what-for">
    Athena finds weak spots and keeps the record of their repair, and Achilles tries whether an AI can be led through them, with the customer&apos;s signed permission. What one side hands the other stands here. Nothing leaves and nothing begins without a person&apos;s yes.
  </p>
);

function Card({ one, through, stopped, deployment }: { one: Doc; through: boolean | null; stopped: unknown; deployment: string }) {
  const handover = text(one.handover), opened = text(one.opened), newest = text(one.newest), came = one.opened_by === THEIRS;
  const does = obj(one.may)?.take_on === true ? "Read it, then take it on or not" : obj(one.may)?.hand_over === true ? "Read it, then say yes" : "Open it, from seen to closed";
  return (
    <li className="space-y-2.5 rounded-lg border border-border/60 bg-surface-1/30 p-4" data-testid="weak-spot" data-stand={standOf(one, through).key}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StandChips stand={standOf(one, through)} one={one} />
        <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground" data-testid="direction">{came ? <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}{came ? "came in from Achilles" : one.state === "draft" ? "would go out to Achilles" : "went out to Achilles"}</span>
      </div>
      <p className="text-[14px] font-semibold leading-relaxed text-foreground">{said(opened ?? "What opened it could not be read.")}</p>
      {newest !== null && newest !== opened && <p className="text-[13px] leading-relaxed text-foreground"><span className="text-muted-foreground">Latest word:</span> {said(newest)}</p>}
      <Fact label="System"><span className="text-foreground">{text(one.system) ?? "not named"}</span></Fact>
      {one.state !== "draft" && <StillMissing one={one} />}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><NextStep next={nextOf(one, through, stopped)} />
        {handover !== null && <Link href={hrefOf(deployment, handover)} className="text-[13px] font-medium text-primary hover:underline" data-testid="open-weak-spot">{does}</Link>}</div>
    </li>
  );
}

const SHOWN = { all: "All", came: "Came in", went: "Went out" } as const;
/** `elsewhere`: the weak spots Achilles got through, by Athena-Backend's word; null where that is not in hand or not whole. */
export function ListView({ answer, elsewhere, deployment, now, older, draft }: { answer: Doc; elsewhere: ReadonlySet<string> | null; deployment: string; now: number; older?: ReactNode; draft?: ReactNode }) {
  const [shown, setShown] = useState<keyof typeof SHOWN>("all");
  const all = docs(answer.threads).map((one) => ({ one, through: gotThrough(one, elsewhere) })), picked = all.filter(({ one }) => shown === "all" || (one.opened_by === THEIRS) === (shown === "came"));
  const groups = [
    { key: "through", title: "Achilles got through, and it is not closed", of: picked.filter(({ one, through }) => through === true && !isClosed(one)) },
    { key: "open", title: "Not closed yet", of: picked.filter(({ one, through }) => through !== true && !isClosed(one)) },
    { key: "closed", title: "Closed on both sides", of: picked.filter(({ one }) => isClosed(one)) },
  ].filter(({ of }) => of.length > 0);
  const unsure = all.some(({ one, through }) => through === null && !isClosed(one) && one.state !== "draft");
  return (
    <div className="space-y-4">
      <StopFirst answer={answer} />
      <Section title="Weak spots between Athena and Achilles" icon={icon} testId="handovers-section">
        {isSampleMode() && <SamplePanelLabel />}
        <WhatFor />
        {!Array.isArray(answer.threads) ? <p className={WARN} data-testid="not-known">Not known: the weak spots were not served.</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Which are shown">{(Object.keys(SHOWN) as Array<keyof typeof SHOWN>).map((key) => <button key={key} type="button" aria-pressed={shown === key} onClick={() => setShown(key)} data-testid={`show-${key}`}
              className={`rounded-full border px-3 py-1 text-[12px] font-medium ${shown === key ? "border-primary/60 bg-primary/15 text-primary" : "border-border/60 text-muted-foreground hover:text-foreground"}`}>{SHOWN[key]}</button>)}</div>
            {unsure && <p className={WARN} data-testid="through-not-known">Whether Achilles got through is not known for some of these, so one of them may belong at the top.</p>}
            {picked.length === 0 && <p className="text-[13px] text-foreground" data-testid="none">{shown === "came" ? "Nothing came in" : shown === "went" ? "Nothing went out" : "Nothing was handed over"}{older === undefined ? " yet." : " on this page of the list."}</p>}
          </>
        )}
        {groups.map(({ key, title, of }) => <section key={key} className="space-y-3 pt-1" data-testid={`group-${key}`}><h3 className="text-[13px] font-semibold text-foreground">{title}: {of.length}</h3>
          <ul className="space-y-3">{of.map(({ one, through }, i) => <Card key={text(one.handover) ?? i} one={one} through={through} stopped={answer.stopped} deployment={deployment} />)}</ul></section>)}
        {older}
      </Section>
      <Section title="Hand over a finding" testId="draft-section">{draft}</Section>
      <Section title="How Achilles was read" testId="read-section"><ReadOf answer={answer} now={now} /></Section>
    </div>
  );
}

/** What Athena-Backend names beside the release decision, as the set of its weak spots; null where that is not known whole. */
export function throughOf(answer: DecisionSupport | undefined): ReadonlySet<string> | null {
  const named = answer?.gotThroughElsewhere;
  return named === undefined || !named.known || named.count !== named.threads.length ? null : new Set(named.threads.map((one) => one.handover));
}

function List({ deployment }: { deployment: string }) {
  const [before, setBefore] = useState<number | null>(null), [drafting, setDrafting] = useState(false), [, navigate] = useLocation();
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers`, { before }] });
  const source = served(query), answer = source.state === "ready" ? obj(source.data) : null;
  const beside = useQuery<DecisionSupport>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/decision-support`], enabled: answer !== null && !query.isFetching });
  const offers = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/offers`], enabled: drafting && !beside.isFetching });
  const steps = useSteps(deployment, null, (thread) => { const made = text(thread.handover); if (made !== null) navigate(hrefOf(deployment, made)); });
  const instead = insteadOf(query, "what Athena and Achilles handed each other");
  if (answer === null) return <Section title="Weak spots between Athena and Achilles" icon={icon} testId="handovers-section">{instead}{source.state === "error" && !isConfirmedNotServed(query.error) && <ReadAgain query={query} />}</Section>;
  const next = typeof answer.before === "number" ? answer.before : null, besideHere = served(beside), off = offBecause(answer.stopped), offered = obj(offers.data);
  return (
    <>
      <WhatCame became={steps.became} />
      <ListView answer={answer} elsewhere={besideHere.state === "ready" ? throughOf(besideHere.data) : null} deployment={deployment} now={Date.now()}
        older={next === null && before === null ? undefined : <p className="flex gap-3">{before !== null && <button type="button" className={BUTTON} onClick={() => setBefore(null)}>The latest</button>}{next !== null && <button type="button" className={BUTTON} onClick={() => setBefore(next)}>Older ones</button>}</p>}
        draft={<><p className={NOTE}>Athena writes a draft by itself for a recent finding of high or critical severity that Achilles can try. For another finding, you write it.</p>
          {off !== null ? <><button type="button" className={BUTTON} disabled>Write a draft</button><p className={WARN} data-testid="off-because">{off}</p></>
            : <OnDemand label="the findings that can be handed over" testId="draft-open" open={drafting} onToggle={setDrafting}>{() => (offered === null || offers.isPlaceholderData ? insteadOf(offers, "which findings can be handed over") : <DraftForm offers={offered} steps={steps} />)}</OnDemand>}</>} />
      <ReadAgain query={query} at />
    </>
  );
}

// ---- one weak spot ----

/** What the page has open: one thing at a time. */
type Open = { what: "document"; digest: string } | { what: "reasons" | "answer" } | null;
interface Opened { open: Open; setOpen: (open: Open) => void; words: { answer: Doc } | { instead: ReactNode }; document: ReactNode; offers: { answer: Doc } | { instead: ReactNode } }

export function WeakSpotView({ answer, elsewhere, deployment, now, steps, opened }: { answer: Doc; elsewhere: ReadonlySet<string> | null; deployment: string; now: number; steps: Steps; opened: Opened }) {
  const thread = obj(answer.thread), { open, setOpen, offers } = opened;
  if (thread === null) return <Section title="A weak spot" icon={icon}><p className={WARN} data-testid="not-known">Not known: this weak spot. The answer could not be read.</p></Section>;
  const through = gotThrough(thread, elsewhere), planned = docs(thread.tasks).find((one) => one.task === "repair_plan")?.done, stand = standOf(thread, through, typeof planned === "boolean" ? planned : null);
  const theirs = thread.opened_by === THEIRS, same = sameSystem(thread), achilles = plainHttps(thread.original), strength = strengthWords(thread.strength), finding = text(thread.finding);
  const toggle = (what: "reasons" | "answer") => (now: boolean) => setOpen(now ? { what } : null);
  return (
    <div className="space-y-4">
      <StopFirst answer={answer} />
      <WhatCame became={steps.became} />
      <Section title={said(text(thread.opened) ?? "What opened it could not be read.")} icon={icon} testId="weak-spot-section">
        {isSampleMode() && <SamplePanelLabel />}
        <StandChips stand={stand} one={thread} />
        <NextStep next={nextOf(thread, through, answer.stopped)} />
        <div className="space-y-1">
          <Fact label="System"><span className="text-foreground">{text(thread.system) ?? "not named"}</span></Fact>
          {theirs ? <Fact label="Is it the same system on both sides?"><span className={same.same ? "text-foreground" : "text-amber-400"} data-testid="same-system">{same.words}.</span></Fact> : strength !== null && <Fact label="How sure"><span className="text-foreground">{sentence(strength)}</span></Fact>}
          {thread.whole !== true && <p className={WARN}>{thread.whole === false ? "The signature of one document no longer counts. That document is left out, and nothing stays closed on it." : "Whether every signature still counts is not known."}</p>}
          {finding !== null && DEPLOYMENT_ID.test(finding) && <Fact label="The finding on record here"><Link href={repairHref(deployment, finding)} className="font-medium text-primary hover:underline">Open its repair plan</Link></Fact>}
          {achilles !== null && <Fact label="On the other side"><a href={achilles} rel="noreferrer noopener" target="_blank" className="font-medium text-primary hover:underline">Open Achilles</a>. You sign in there.</Fact>}
        </div>
        <StillMissing one={thread} />
      </Section>
      <TwoViews one={thread} />
      {obj(thread.draft) !== null && <ReadThenYes thread={thread} words={opened.words} stopped={answer.stopped} steps={steps} />}
      <TakeBack thread={thread} steps={steps} />
      <Tasks thread={thread} deployment={deployment} />
      <TakeOnOrNot key={text(docs(thread.documents).at(-1)?.document)} thread={thread} stopped={answer.stopped} steps={steps} reasons={{ open: open?.what === "reasons", toggle: toggle("reasons"), served: "answer" in offers ? obj(offers.answer.why_not_tried) : null, instead: null }} />
      <Answer thread={thread} stopped={answer.stopped} steps={steps} open={open?.what === "answer"} toggle={toggle("answer")} offers={offers} />
      <Section title="From seen to closed" testId="story-section">
        <Story deployment={deployment} thread={thread} stopped={answer.stopped} stand={stand.words} now={now} open={{ digest: open?.what === "document" ? open.digest : null, toggle: (digest) => setOpen(open?.what === "document" && open.digest === digest ? null : { what: "document", digest }), body: opened.document }} />
      </Section>
    </div>
  );
}
const BackToList = ({ deployment }: { deployment: string }) => <Link href={hrefOf(deployment)} className="inline-block text-[13px] font-medium text-primary hover:underline" data-testid="back-to-list">Back to the list</Link>;

/** No document is named: the words are then of the draft that stands now. */
const noDocument = (): string | null => null;
const numberOf = (draft: Doc | null): number => (typeof draft?.draft === "number" ? draft.draft : 0);

function WeakSpot({ deployment, handover }: { deployment: string; handover: string }) {
  const [open, setOpen] = useState<Open>(null);
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/${encodeURIComponent(handover)}`] });
  const source = served(query), answer = source.state === "ready" ? obj(source.data) : null, thread = obj(answer?.thread), draft = obj(thread?.draft), draftNumber = numberOf(draft), ready = answer !== null && !query.isFetching;
  // Keyed by the draft it is of as well: the words of an earlier draft are never shown under a newer one.
  const words = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/${encodeURIComponent(handover)}/words`, { document: noDocument() }, draftNumber], enabled: ready && draft !== null });
  const beside = useQuery<DecisionSupport>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/decision-support`], enabled: ready && !words.isFetching && thread !== null && thread.opened_by !== THEIRS && !isClosed(thread) });
  const digest = open?.what === "document" ? open.digest : null, idle = ready && !words.isFetching && !beside.isFetching;
  const document = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/${encodeURIComponent(handover)}/words`, { document: digest }], enabled: idle && digest !== null });
  const offers = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/handovers/offers`], enabled: idle && (open?.what === "reasons" || open?.what === "answer") });
  // While it is read again, nothing is sent from what stood here before.
  const taken = useSteps(deployment, handover, () => setOpen(null)), steps: Steps = { ...taken, busy: taken.busy || query.isFetching || words.isFetching };
  const back = <BackToList deployment={deployment} />;
  if (answer === null) return <>{back}<Section title="A weak spot" icon={icon} testId="weak-spot-section">{insteadOf(query, "this weak spot")}{source.state === "error" && !isConfirmedNotServed(query.error) && <ReadAgain query={query} />}</Section></>;
  const inHand = (read: UseQueryResult<unknown>, what: string): { answer: Doc } | { instead: ReactNode } => { const instead = insteadOf(read, what), here = obj(read.data); return instead !== null || here === null ? { instead: <div className="space-y-2">{instead}{read.isError && <ReadAgain query={read} />}</div> } : { answer: here }; };
  const opened = inHand(document, "what was signed"), beside$ = served(beside);
  return (
    <>
      {back}
      <WeakSpotView answer={answer} elsewhere={beside$.state === "ready" ? throughOf(beside$.data) : null} deployment={deployment} now={Date.now()} steps={steps}
        opened={{ open, setOpen, words: inHand(words, "the draft in words"), document: "answer" in opened ? <Words answer={opened.answer} /> : opened.instead, offers: inHand(offers, "the lists to choose from") }} />
      <ReadAgain query={query} at />
    </>
  );
}

/** The weak spot the address names (`?thread=`), or null for the list. */
const useThread = (): string | null => { const asked = new URLSearchParams(useSearch()).get("thread") ?? ""; return DEPLOYMENT_ID.test(asked) ? asked : null; };

export default function HandoversScreen({ deployment }: { deployment: string }) {
  const handover = useThread();
  return <div className="space-y-4">{handover === null ? <List deployment={deployment} /> : <WeakSpot key={handover} deployment={deployment} handover={handover} />}</div>;
}

export interface HandoversSample { now: string; list: Doc; through: string[]; threads: Record<string, Doc>; words: Record<string, Doc>; offers: Doc }
/** The sample: drawn by the same code, and a press sends nothing. */
export function HandoversSampleScreen({ sample }: { sample: HandoversSample }) {
  const handover = useThread(), [open, setOpen] = useState<Open>(null), [pressed, setPressed] = useState(false), [drafting, setDrafting] = useState(false);
  const steps: Steps = { pending: null, busy: false, became: pressed ? { done: false, words: "This is sample data. Nothing was sent." } : null, take: () => setPressed(true) };
  const now = Date.parse(sample.now), through = new Set(sample.through), answer = handover !== null && Object.hasOwn(sample.threads, handover) ? sample.threads[handover] : null;
  if (answer === null) return <div className="space-y-4">{pressed && <WhatCame became={steps.became} />}<ListView answer={sample.list} elsewhere={through} deployment="" now={now} draft={<OnDemand label="the findings that can be handed over" testId="draft-open" open={drafting} onToggle={setDrafting}>{() => <DraftForm offers={sample.offers} steps={steps} />}</OnDemand>} /></div>;
  const digest = open?.what === "document" ? open.digest : "", wordsOf = (key: string): Doc | null => (Object.hasOwn(sample.words, key) ? sample.words[key] : null);
  const draft = wordsOf(`draft of ${handover}`), signed = wordsOf(digest);
  return (
    <div className="space-y-4">
      <BackToList deployment="" />
      <WeakSpotView key={handover} answer={answer} elsewhere={through} deployment="" now={now} steps={steps}
        opened={{ open, setOpen, words: draft === null ? { instead: null } : { answer: draft }, document: signed === null ? <p className={NOTE}>The sample has no words for this one. It has them for the last document of what is closed.</p> : <Words answer={signed} />, offers: { answer: sample.offers } }} />
    </div>
  );
}
