/**
 * Guards of Athena's own that somebody turned off, lowered or paused. Each change is in force already; it stays on this
 * list, and counts its days, until somebody else has said that they saw it or has put the guard back. Whoever made the
 * change has no button for it. Nobody is sent a message, and the page says so.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ShieldOff } from "lucide-react";

import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import PageStrip from "@/components/PageStrip";
import { Button } from "@/components/ui/button";
import { placesFor } from "@/lib/menu";
import { errorMessage, loaded, notInHand } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { momentWords } from "@/lib/timeWords";
import { SampleModeBanner, isSampleMode, weakenedSample } from "@/sample";
import type { WeakenedAnswer, WeakenedGuard } from "@shared/weakened-guards";

export const daysWords = (days: number): string => (days === 0 ? "since today" : days === 1 ? "for 1 day" : `for ${days} days`);
const people = (names: string[]): string => names.join(" and ");

function One({ one, busy, onSeen }: { one: WeakenedGuard; busy: boolean; onSeen: () => void }) {
  // Only a page of this console, by its own list: the answer's text is never an address.
  const guardPage = placesFor(true).find(({ tab }) => tab.path === one.page)?.tab.path;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 py-4" data-testid={`weakened-${one.id}`}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-[15px] font-medium">{one.said}</p>
        {one.detail && <p className="text-[13px] [overflow-wrap:anywhere]">{one.detail}</p>}
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          {one.by.length > 0 ? people(one.by) : one.by_said}{one.by.length > 0 && ", "}{momentWords(one.at)}{one.why && one.why !== one.detail && `: ${one.why}`}
        </p>
        <p className="mt-0.5 text-[12px]">
          <span className="font-medium">Waiting {daysWords(one.days)}.</span>
          {one.seen.length > 0 && ` Seen by ${people(one.seen.map((each) => each.by))}. One more person has to look.`}
          {guardPage !== undefined && <> <Link href={guardPage} className="underline">Open its page</Link></>}
        </p>
      </div>
      {one.yours ? <p className="max-w-56 text-[12px] text-muted-foreground" data-testid={`yours-${one.id}`}>You made this change, or it is about you. Somebody else has to look at it.</p>
        : one.seen_by_you ? <p className="text-[12px] text-muted-foreground">You have seen this.</p>
          : <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onSeen} data-testid={`seen-${one.id}`}>I have seen this</Button>}
    </li>
  );
}

function TheList({ list, busy, refused, onSeen }: { list: Extract<WeakenedAnswer, { served: true }>; busy: boolean; refused: string | null; onSeen: (id: string) => void }) {
  return (
    <div className="space-y-6">
      <p className="max-w-[72ch] text-[13px]" data-testid="weakened-intro">
        Every change here is in force already. It stays on the list until a second person has looked at it or has put the guard back. Seeing it approves nothing.{" "}
        <span className="font-medium">Nobody is sent a message about it yet, so somebody has to look here.</span>
      </p>
      {refused !== null && <p role="alert" className="text-[13px] text-bad">{refused}</p>}
      {list.not_told.length > 0 && (
        <GlassCard hover={false} bodyClassName="px-5 py-4">
          <h2 className="text-lg font-semibold">Not on the list yet</h2>
          <p className="text-[13px] text-muted-foreground">Done in this console, and Athena-Backend has not taken it. It is sent again when the person who did it opens this page signed in to Athena-Backend.</p>
          <ul className="mt-2 space-y-1 text-[13px]" data-testid="weakened-not-told">
            {list.not_told.map((one) => <li key={`${one.at}-${one.said}`}>{one.said}{one.detail && `: ${one.detail}`}. {one.by && `${one.by}, `}{momentWords(one.at)}</li>)}
          </ul>
        </GlassCard>
      )}
      <GlassCard hover={false} bodyClassName="p-0">
        <section aria-label="Waiting for a second person">
          <h2 className="px-5 pb-1 pt-4 text-lg font-semibold">Waiting for a second person</h2>
          {list.waiting.length === 0 ? <p className="px-5 pb-4 text-[13px] text-muted-foreground" data-testid="weakened-none">Nothing waits. Changes since {momentWords(list.began)} are looked at.</p> : (
            <ul className="divide-y divide-border">{list.waiting.map((one) => <One key={one.id} one={one} busy={busy} onSeen={() => onSeen(one.id)} />)}</ul>
          )}
        </section>
      </GlassCard>
      {list.over.length > 0 && (
        <GlassCard hover={false} bodyClassName="px-5 py-4">
          <h2 className="text-lg font-semibold">Looked at</h2>
          <ul className="mt-1 divide-y divide-border text-[13px]" data-testid="weakened-over">
            {list.over.map((one) => (
              <li key={one.id} className="py-2">
                {one.said}{one.detail && `: ${one.detail}`}. <span className="text-muted-foreground">
                  {people(one.by)}{one.by.length > 0 && ", "}{momentWords(one.at)}. {one.put_back !== null ? `Put back by ${people(one.put_back.by)}.` : `Seen by ${people(one.seen.map((each) => each.by))}.`}
                </span>
              </li>
            ))}
          </ul>
          {list.over_in_all > list.over.length && <p className="pt-2 text-[12px] text-muted-foreground">The last {list.over.length} of {list.over_in_all}.</p>}
        </GlassCard>
      )}
    </div>
  );
}

function Served() {
  const list$ = loaded(useQuery<WeakenedAnswer>({ queryKey: ["/api/assurance/weakened-guards"] }));
  const seen = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/assurance/weakened-guards/seen", { id })).json() as Promise<WeakenedAnswer>,
    onSuccess: (list) => queryClient.setQueryData(["/api/assurance/weakened-guards"], list),
    onError: () => void queryClient.invalidateQueries({ queryKey: ["/api/assurance/weakened-guards"] }),
  });
  if (list$.state !== "ready") return <p className="text-[13px] text-muted-foreground" data-testid="weakened-not-in-hand">{notInHand(list$, "the weakened guards")} This is no all-clear.</p>;
  if (!list$.data.served) return <GlassCard hover={false}><p className="text-[13px]" data-testid="weakened-not-served">Athena-Backend does not keep this list yet. It comes with a newer version. Until then the audit log has each change.</p></GlassCard>;
  return <TheList list={list$.data} busy={seen.isPending} refused={seen.isError ? errorMessage(seen.error) : null} onSeen={(id) => seen.mutate(id)} />;
}

/** On the first page: how many wait, and since when. Nothing where none waits; not read is said. */
export function WeakenedOnTheFirstPage() {
  const list$ = loaded(useQuery<WeakenedAnswer>({ queryKey: ["/api/assurance/weakened-guards"] }));
  if (list$.state === "loading") return null;
  if (list$.state !== "ready") return <p className="mt-3 text-[12px] text-muted-foreground" data-testid="overview-weakened-unread">Whether a guard was weakened could not be read.</p>;
  if (!list$.data.served) return null;
  return <WeakenedNote waiting={list$.data.waiting} notTold={list$.data.not_told.length} />;
}

export function WeakenedNote({ waiting, notTold }: { waiting: WeakenedGuard[]; notTold: number }) {
  const count = waiting.length + notTold;
  if (count === 0) return null;
  const oldest = waiting[0];
  return (
    <div role="status" className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-4 py-3 text-[13px]" data-testid="overview-weakened">
      <ShieldOff className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 basis-60">
        <span className="font-medium">{count === 1 ? "1 weakened guard waits" : `${count} weakened guards wait`} for a second person.</span>
        {oldest && ` ${oldest.said}, ${daysWords(oldest.days)}.`}
      </span>
      <Link href="/permissions/weakened" className="font-medium underline">Look at {count === 1 ? "it" : "them"}</Link>
    </div>
  );
}

export default function WeakenedGuards() {
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8">
      <PageHeader title="Weakened guards" description="Athena's own guards that somebody turned off, lowered or paused, until a second person has looked." />
      <PageStrip at="/permissions/weakened" label="Permissions" />
      {isSampleMode() ? <><SampleModeBanner /><TheList list={weakenedSample()} busy refused={null} onSeen={() => undefined} /></> : <Served />}
    </div>
  );
}
