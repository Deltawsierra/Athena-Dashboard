/**
 * One weak spot, from seen to closed: what each side did, on one line of time, whose word each thing is, and what was
 * signed. A yes that a stop or its age ended is shown where it stood. The sentence of each document is the service's
 * own; the whole document is read only when somebody opens it, one at a time.
 *
 * Athena-Backend serves no time for a stop that has passed, only what it ended. So a stop stands on the line without
 * a time, and the page says that it has none.
 */
import type { ReactNode } from "react";
import { Chip, Moment } from "@/components/authority/parts";
import { NOTE, WARN } from "@/components/records/parts";
import { obj, text, type Doc } from "@/lib/economics";
import { OURS, docs, nameOf, said } from "@/lib/handovers";
import { cn } from "@/lib/utils";
import { sentence } from "./parts";
import ContractOf from "./ContractOf";

const LONGEST_MS = 30 * 24 * 60 * 60_000;
const WHY_NOT: Record<string, string> = {
  no_receipt: "the customer's side signed no testing permission", outside_the_receipt: "the testing permission does not cover it", no_case_for_it: "there is no test case for it",
  not_the_same_system: "it is not the same system", repair_not_in_place: "the repair is not in place yet", seen_already: "it was handed over before", decided_against: "a person decided against it",
};
export const whyNotWords = (why: string | null): string => (why === null ? "why was not said" : Object.hasOwn(WHY_NOT, why) ? WHY_NOT[why] : why.replace(/_/g, " "));

/** One point on the line: when, on which side, and what. */
function Point({ at, side, title, children, testId, loud = false }: { at?: string | null; side: string | null; title: string; children?: ReactNode; testId: string; loud?: boolean }) {
  return (
    <li className="group grid grid-cols-[1rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[10.5rem_1rem_minmax(0,1fr)]" data-testid={testId}>
      <div className="col-start-2 text-[12px] leading-5 text-muted-foreground sm:col-start-1 sm:text-right">{at === undefined ? "" : at === null ? "time not known" : <Moment iso={at} />}</div>
      <div className="col-start-1 row-span-2 row-start-1 flex flex-col items-center sm:col-start-2" aria-hidden="true">
        <span className={cn("mt-1 h-2.5 w-2.5 shrink-0 rounded-full border-2", loud ? "border-amber-400 bg-amber-400" : side === "Achilles" ? "border-orange-400 bg-background" : side === "Athena" ? "border-sky-400 bg-sky-400" : "border-muted-foreground bg-background")} />
        <span className="w-px grow bg-border/70 group-last:hidden" />
      </div>
      <div className="col-start-2 min-w-0 space-y-1 pb-5 sm:col-start-3 sm:row-start-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-foreground">{side !== null && <Chip tone={side === "Achilles" ? "warning" : side === "Athena" ? "info" : "neutral"}>{side}</Chip>}{title}</p>
        {children}
      </div>
    </li>
  );
}
const LINE = "text-[13px] leading-relaxed text-foreground";

const role = (word: string | null): string => (word === "administrator" ? "an administrator" : word === "analyst" ? "an analyst" : "somebody whose role was not said");
/** Whose yes it was. Only the side that sent a document can turn its number into a name. */
function whoseYes(one: Doc): string {
  const yes = obj(one.yes), name = text(yes?.name), number = typeof yes?.by === "number" ? ` (person ${yes.by} there)` : "";
  return yes === null ? "The yes to it could not be read" : one.from === OURS ? `${name ?? "Somebody whose name is not kept"}, ${role(text(yes.role))}, said yes to it` : `${sentence(role(text(yes.role))).slice(0, -1)} at ${nameOf(one.from)} said yes to it${number}`;
}

const TITLES: Record<string, [first: string, again: string]> = {
  weak_spot: ["saw a weak spot, and handed it over", ""], got_through: ["got through, and handed it over", ""], tried: ["answered from its try", "tried again, and answered"], checked: ["looked, and answered", "looked again, and answered"],
};
function titleOf(one: Doc, again: boolean): string {
  const what = text(one.what) ?? "";
  return Object.hasOwn(TITLES, what) ? (again && TITLES[what][1]) || TITLES[what][0] : "wrote a document of a kind this page does not know";
}
const sameText = (before: Doc | undefined, one: Doc): boolean => before !== undefined && ["from", "round", "what", "sentence"].every((field) => before[field] === one[field]);

export interface OpenDocument { digest: string | null; toggle: (digest: string) => void; body: ReactNode }

function DocumentPoints({ one, before, next, thread, newest, tried, now, open, deployment }: { deployment: string; one: Doc; before: Doc | undefined; next: Doc | undefined; thread: Doc; newest: boolean; tried: boolean; now: number; open: OpenDocument }) {
  const ours = one.from === OURS, side = nameOf(one.from), other = ours ? "Achilles" : "Athena", digest = text(one.document), anew = sameText(before, one);
  const fetched = obj(one.fetched), back = obj(one.taken_back), on = obj(one.taken_on), no = obj(one.not_for_us), result = obj(one.result), plan = obj(one.plan_here), signedAt = text(obj(one.yes)?.at) ?? text(one.written_at);
  const waits = ours && fetched === null && back === null;
  // Its age is what it was when the next document stood there, or what it is now. A date that cannot be read tells neither.
  const age = (next === undefined ? now : Date.parse(text(next.written_at) ?? "")) - Date.parse(text(one.written_at) ?? ""), byAStop = thread.state === "ended_by_a_stop" && newest;
  const why = byAStop || age <= LONGEST_MS ? "stop" : age > LONGEST_MS ? "age" : "not known";
  const after: Array<{ at: string | null; point: JSX.Element }> = [
    ...(back === null ? [] : [{ at: text(back.at), point: <Point key="back" at={text(back.at)} side="Athena" title="took it back" testId="point-taken-back"><p className={NOTE}>{text(back.by) ?? "Somebody whose name is not kept"} took the yes back. Achilles never got it.</p></Point> }]),
    ...(on === null ? [] : [{ at: text(on.at), point: <Point key="on" at={text(on.at)} side="Athena" title="took it on" testId="point-taken-on"><p className={NOTE}>{text(on.by) ?? "Somebody whose name is not kept"} took it on. Nothing started by itself.</p></Point> }]),
    ...(no === null ? [] : [{ at: text(no.at), point: <Point key="no" at={text(no.at)} side="Athena" title="said: not for us" testId="point-not-for-us"><p className={NOTE}>{text(no.by) ?? "Somebody whose name is not kept"}: {whyNotWords(text(no.why))}.</p></Point> }]),
  ];
  after.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const endedYes = waits && thread.state !== "ready", endedTake = newest && on !== null && (thread.state === "waiting" || thread.state === "too_old");
  return (
    <>
      <Point at={signedAt} side={side} title={anew ? "said yes again, to the same words" : titleOf(one, tried)} testId="point-document">
        {!anew && <p className={LINE}>{said(text(one.sentence) ?? "What it says could not be read.")}</p>}
        <p className={NOTE}>{side === "Achilles" ? "Achilles'" : `${side}'s`} word, {one.signature === "holds" ? "signed; the signature holds" : "and whether its signature holds is not known"}. {whoseYes(one)}.</p>
        {result !== null && <p className={result.kept_here === true ? NOTE : WARN}>It names the signed result of scan {text(result.scan) ?? "without a name"}{result.kept_here === true ? ", which is kept here, and its signature holds." : result.kept_here === false ? ". That result is not kept here, or its signature no longer counts." : ". Whether that is kept here was not said."}</p>}
        {deployment !== "" && text(result?.digest) !== null && <ContractOf deployment={deployment} digest={text(result?.digest)!} />}
        {plan !== null && (plan.same === true ? <p className={NOTE}>Compared here: it tried the repair plan that is on record.</p> : <p className={WARN} data-testid="another-plan">{plan.same === false ? `It did not try the repair plan that is on record here${text(plan.why) === null ? "" : `: ${text(plan.why)}`}. So it closes nothing here, although Achilles' own page may read closed.` : "Whether it tried the repair plan on record here is not known."}</p>)}
        <p className={NOTE}>{ours ? fetched !== null ? <>Achilles fetched it on <Moment iso={text(fetched.at)} />.</> : waits && !endedYes ? "Achilles has not fetched it yet." : null : <>It came here on <Moment iso={text(one.came_at)} />.</>}</p>
        {digest !== null && <div className="space-y-2"><button type="button" className="text-left text-[12px] font-medium text-primary hover:underline" aria-expanded={open.digest === digest} onClick={() => open.toggle(digest)} data-testid="open-document">{open.digest === digest ? "Hide what was signed" : "Show what was signed, every line"}</button>{open.digest === digest && open.body}</div>}
      </Point>
      {after.map(({ point }) => point)}
      {endedYes && <Point side={null} loud title={why === "age" ? "The yes grew too old" : why === "stop" ? "A stop came in between" : "The yes ended"} testId="point-ended"><p className={LINE}>{why === "age" ? `A yes counts for 30 days, and ${other} did not fetch it in that time. It has ended.` : why === "stop" ? "It ended this yes before Achilles fetched the document. Achilles never got it, and it takes a new yes." : "Whether a stop ended it or its age is not known. Achilles never got the document."}</p>{why === "stop" && <p className={NOTE}>Athena-Backend does not say when the stop came.</p>}</Point>}
      {endedTake && <Point side={null} loud title="A stop came in between" testId="point-ended"><p className={LINE}>It ended the taking on. Somebody has to take it on again.</p><p className={NOTE}>Athena-Backend does not say when the stop came.</p></Point>}
    </>
  );
}

/** Both records that closed rests on, by name, and what closed does not do. */
function Closed({ thread }: { thread: Doc }) {
  const newestOf = (what: string) => docs(thread.documents).reverse().find((one) => one.what === what);
  return (
    <div className="space-y-1" data-testid="closed-rests-on">
      <p className={LINE}>It takes one record of each side:</p>
      <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-foreground">
        {(["checked", "tried"] as const).map((what) => <li key={what}>{said(text(newestOf(what)?.sentence) ?? `The record of ${what === "checked" ? "Athena" : "Achilles"} could not be read.`)}</li>)}
      </ul>
      <p className={NOTE} data-testid="closes-no-finding">{sentence(text(thread.closes) ?? "Closed here closes no finding: an administrator does that, as always")} It says nothing of any other weak spot.</p>
    </div>
  );
}

export function Story({ thread, stopped, stand, now, open, deployment = "" }: { deployment?: string; thread: Doc; stopped: unknown; stand: string; now: number; open: OpenDocument }) {
  const documents = docs(thread.documents), draft = obj(thread.draft);
  if (!Array.isArray(thread.documents)) return <p className={WARN}>Not known: the steps of this weak spot were not served.</p>;
  return (
    <ol data-testid="story">
      {documents.map((one, i) => <DocumentPoints key={text(one.document) ?? i} one={one} before={documents[i - 1]} next={documents[i + 1]} thread={thread} newest={i === documents.length - 1} tried={documents.slice(0, i).some((earlier) => (earlier.what === one.what || (one.what === "tried" && earlier.what === "got_through")) && !sameText(earlier, one))} now={now} open={open} deployment={deployment} />)}
      {draft !== null && (
        <Point at={text(draft.made_at)} side="Athena" title={text(draft.made_by) === null ? "wrote a draft by itself" : `has a draft, written by ${text(draft.made_by)}`} testId="point-draft">
          <p className={LINE}>{said(text(draft.sentence) ?? "What it says could not be read.")}</p><p className={NOTE}>It has not left. That takes a person&apos;s yes.</p>
        </Point>
      )}
      {stopped !== false && <Point side={null} loud title={stopped === true ? "The system is stopped now" : "Whether the system is stopped is not known now"} testId="point-stopped"><p className={NOTE}>Nothing goes out and nothing comes in.</p></Point>}
      <Point side={null} title={`Now: ${stand}`} testId="point-now">
        {thread.state === "closed" ? <Closed thread={thread} /> : thread.closed_before === true ? <p className={LINE}>It was closed on both sides once, and is not any more.</p> : null}
        {thread.state === "nothing_got_through" && <p className={NOTE}>That Achilles did not get through does not show that the weak spot is gone. The finding stays as it is.</p>}
      </Point>
    </ol>
  );
}
