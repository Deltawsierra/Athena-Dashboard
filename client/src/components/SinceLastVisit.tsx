/**
 * "Since your last visit": what is new since the reader was last here, under the first line of the start page
 * (server/since-last-visit.ts counts it). Each count leads to exactly the rows it counts.
 *
 * IT SHOWS NOTHING on a first visit, within a day of the last one, while it is being read and when it could not be
 * read. "Read" puts it away until the next return, in this browser for this person.
 *
 * IT STANDS IN THE PAGE'S OWN FLOW and covers nothing. It asks only once what is stopped has answered, and no Stop
 * waits for it. With a stop in force, a critical finding open, or either not known, its words are plain.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";

import { WORDS, wordsOf } from "@shared/athena-words";
import { findingNewsQuery, scanNewsQuery, type FindingNews, type SinceLastVisit as Answer } from "@shared/since-last-visit";
import { useVoice } from "@/lib/athenaVoice";
import { loaded } from "@/lib/loaded";

const place = (person: string) => `athena.since.v1.${person}`;
/** Put away since this page was loaded: it holds also where the browser keeps nothing. */
const putAway = new Map<string, string>();
function isPutAway(person: string, since: string): boolean {
  if (putAway.get(person) === since) return true;
  try {
    return window.localStorage.getItem(place(person)) === since;
  } catch {
    return false;
  }
}
function putItAway(person: string, since: string): void {
  putAway.set(person, since);
  try {
    window.localStorage.setItem(place(person), since);
  } catch {
    // It stays away until the page is loaded anew.
  }
}

export const visitTime = (at: string | Date): string => new Date(at).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const LINK = "text-primary underline-offset-4 hover:underline";

/** A finding's title, in one line. It is the scanned target's own text, and drawn as text. */
const LONGEST = 90;
const inOneLine = (title: string): string => {
  const letters = Array.from(title.replace(/\s+/g, " "));
  return letters.length <= LONGEST ? letters.join("") : `${letters.slice(0, LONGEST - 1).join("").trimEnd()}…`;
};

type Shown = Extract<Answer, { show: true }>;
/** The lines, as they are said in every position. */
function linesOf(news: Shown): Array<{ key: string; said: ReactNode }> {
  const { since, findings, scans } = news;
  const { critical, high, unrated } = news.newBySeverity;
  const rated = [critical > 0 && `${critical} critical`, high > 0 && `${high} high`, unrated > 0 && `${unrated} with no severity recorded`].filter(Boolean).join(", ");
  const ofFindings = (which: FindingNews, says: (total: number) => string) => {
    const total = findings[which].reduce((sum, one) => sum + one.count, 0);
    return total === 0 ? [] : [{ key: which, said: (
      <>
        {says(total)}{" "}
        {findings[which].map((one, i) => (
          <span key={one.clientId}>{i > 0 && ", "}<Link href={`/findings?${findingNewsQuery(which, one.clientId, since)}`} className={LINK}>{one.clientName} {one.count}</Link></span>
        ))}
      </>
    ) }];
  };
  return [
    ...ofFindings("new", (n) => `${count(n, "new finding")}${rated === "" ? "" : `, ${rated}`}:`),
    ...ofFindings("confirmed", (n) => `${count(n, "repair")} confirmed by a later check:`),
    ...ofFindings("back", (n) => `${count(n, "finding")} came back:`),
    ...(scans.ended === 0 ? [] : [{ key: "ended", said: (
      <>
        <Link href={`/tests?${scanNewsQuery("ended", since)}`} className={LINK}>{count(scans.ended, "scan")} ended</Link>
        {scans.amiss > 0 && <>, <Link href={`/tests?${scanNewsQuery("amiss", since)}`} className={LINK}>{scans.amiss} of them not as {scans.amiss === 1 ? "it" : "they"} should</Link></>}.
      </>
    ) }]),
    ...(scans.unknown === 0 ? [] : [{ key: "unknown", said: (
      <>
        <Link href={`/tests?${scanNewsQuery("unknown", since)}`} className={LINK}>{count(scans.unknown, "scan")}</Link> {scans.unknown === 1 ? "is" : "are"} not known to the engine, so how {scans.unknown === 1 ? "it" : "they"} ended is not known.
      </>
    ) }]),
    ...(scans.notDated === 0 ? [] : [{ key: "not-dated", said: `When ${count(scans.notDated, "earlier scan")} ended is not recorded.` }]),
  ];
}

export default function SinceLastVisit({ ask, plain }: { ask: boolean; plain: boolean }) {
  const { person, speaks } = useVoice();
  const news = loaded(useQuery<Answer>({ queryKey: ["/api/since-last-visit"], enabled: ask && person !== null }));
  const [, drawAgain] = useState(0);
  if (person === null || news.state !== "ready" || news.data?.show !== true || isPutAway(person, news.data.since)) return null;
  const { since, hands } = news.data, lines = linesOf(news.data), voice = plain ? "plain" : speaks;
  return (
    <section aria-labelledby="since-last-visit" className="mt-5 flex flex-wrap items-start gap-x-4 gap-y-2 rounded-md border border-border bg-card px-4 py-3 text-[13px]" data-testid="since-last-visit">
      <div className="min-w-0 flex-1 basis-60">
        <h2 id="since-last-visit" className="text-[14px] font-medium" data-testid="since-last-visit-head">{wordsOf(voice, WORDS.sinceLastVisit, visitTime(since))}</h2>
        {lines.length === 0 ? <p className="mt-1 text-muted-foreground">Nothing new since then.</p> : (
          <ul className="mt-1.5 space-y-1 leading-[21px]" data-testid="since-last-visit-lines">
            {lines.map((one) => <li key={one.key} className="break-words" data-testid={`since-${one.key}`}>{one.said}</li>)}
          </ul>
        )}
        {hands && <p className="mt-2 break-words leading-[21px]" title={hands.title} data-testid="since-hands">{wordsOf(voice, WORDS.inWhoseHands, { ...hands, title: inOneLine(hands.title) })}</p>}
      </div>
      <button type="button" className="inline-flex h-9 items-center rounded-lg border border-input px-3.5 text-sm font-medium hover:bg-surface-2 max-[899px]:h-11"
        onClick={() => { putItAway(person, since); drawAgain((n) => n + 1); }} data-testid="button-since-read">Read</button>
    </section>
  );
}

/** Over a list that an address narrowed to what is new: what it shows, and the way back to all of it. */
export function NewsShown({ says, since, onAll }: { says: string; since: Date; onAll: () => void }) {
  return (
    <p role="status" className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-4 py-3 text-[13px]" data-testid="news-shown">
      <span className="min-w-0 flex-1 basis-60">Shown here: {says} since {visitTime(since)}.</span>
      <button type="button" className="font-medium underline underline-offset-4" onClick={onAll}>Show all</button>
    </p>
  );
}
