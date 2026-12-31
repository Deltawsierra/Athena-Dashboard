/**
 * What Athena and Achilles hand each other, in words (athena-backend assurance/handovers).
 *
 * Athena-Backend works out every state from the signed documents, and says what is missing and what a person may do.
 * Nothing here works any of that out. What stands here is how it is said, in which order the weak spots are listed,
 * and whose turn it is. A word this page does not know is shown as it came, and what was not said reads "not known".
 */
import type { Tone } from "@/components/authority/parts";
import { list, obj, text, type Doc } from "@/lib/economics";

export const OURS = "checking", THEIRS = "trying";
export const nameOf = (side: unknown): string => (side === OURS ? "Athena" : side === THEIRS ? "Achilles" : "a side that was not named");
export const docs = (value: unknown): Doc[] => list(value).map(obj).filter((one): one is Doc => one !== null);
const own = <T,>(words: Record<string, T>, word: string | null): T | null => (word !== null && Object.hasOwn(words, word) ? words[word] : null);

/** The address of the page, of one deployment and of one weak spot on it. */
export function hrefOf(deployment: string, handover: string | null = null): string {
  const at = new URLSearchParams({ ...(deployment === "" ? {} : { deployment }), ...(handover === null ? {} : { thread: handover }) }).toString();
  return `/authority/handovers${at === "" ? "" : `?${at}`}`;
}

/** What closed still needs, by Athena-Backend's code. */
const MISSING: Record<string, string> = {
  whole_thread: "every document of it, with a signature that still counts",
  own_check: "Athena's own check that the repair holds",
  second_try: "a new try by Achilles that does not get through",
  same_plan: "a try of the very repair plan that is recorded here",
  try_after_the_repair: "a try made after the repair was in place",
  signed_result: "the signed result of Achilles' last try",
  result_that_agrees: "a signed result that says the same as Achilles' answer",
  retest_of_the_first: "a try that repeats the first one",
  every_case: "every case that was handed over, tried to the end",
  ordinary_work: "the ordinary tasks, all tried and none failed",
  not_seen_since: "word that neither side has seen the weak spot since",
};
/** Null: nothing is listed yet, or what is missing was not said. */
export const missingOf = (one: Doc): string[] | null =>
  Array.isArray(one.missing) ? one.missing.map((each) => own(MISSING, text(obj(each)?.code)) ?? text(obj(each)?.says) ?? "something that was not named") : null;
const lacks = (one: Doc, code: string): boolean => docs(one.missing).some((each) => each.code === code);

/**
 * Whether Achilles got through in it: true, false, or null for not known. `elsewhere` holds the weak spots that
 * Athena-Backend names beside the release decision, null while they are not in hand or are not known whole.
 */
export function gotThrough(one: Doc, elsewhere: ReadonlySet<string> | null): boolean | null {
  if (one.opened_by === THEIRS || docs(one.documents).some((each) => each.what === "got_through")) return true;
  const handover = text(one.handover);
  return elsewhere === null || handover === null ? null : elsewhere.has(handover);
}
export const isClosed = (one: Doc): boolean => one.state === "closed";

export interface Stand { key: string; words: string; tone: Tone }
/** Where it stands, in a few words. `planned`: whether a repair plan is on record, null where it was not said. */
export function standOf(one: Doc, through: boolean | null, planned: boolean | null = null): Stand {
  const state = text(one.state), say = (key: string, words: string, tone: Tone): Stand => ({ key, words, tone });
  if (state === "closed") return say("closed", "Closed on both sides", "positive");
  if (state === "open_again" || one.closed_before === true) return say("open_again", "Open again", "critical");
  const early: Record<string, Stand> = {
    draft: say("seen", "Seen, not handed over", "caution"), ready: say("handed_over", "Handed over, not fetched yet", "info"),
    withdrawn: say("taken_back", "Seen, the yes was taken back", "neutral"), too_old: say("ended", "Seen, the yes grew too old", "caution"), ended_by_a_stop: say("ended", "Seen, a stop ended the yes", "caution"),
  };
  const first = own(early, state);
  if (first !== null) return first;
  if (state === null) return say("not_known", "Not known", "caution");
  // The newest word of each says the opposite: that comes before every calmer word, and it is loud where one got through.
  const both = viewsOf(one);
  if (both !== null) return say("two_views", "Athena and Achilles do not agree", both.gotThrough ? "critical" : "warning");
  // Only Athena's own check, held, takes this off the list; it is said by its own name and never as closed.
  if (Array.isArray(one.missing) && one.missing.length > 0 && !lacks(one, "own_check") && !lacks(one, "whole_thread")) return say("checked", "Repair checked, not closed yet", "info");
  if (through === true) return state === "declined" ? say("got_through", "Got through, and \"not for us\" was said", "critical") : planned === true ? say("being_repaired", "Got through, being repaired", "warning") : say("got_through", "Got through", "critical");
  const later: Record<string, Stand> = {
    fetched: say("handed_over", "Handed over, no answer yet", "info"), waiting: say("came_in", "Came in, nobody took it on", "caution"), taken_on: say("taken_on", "Taken on here", "info"), declined: say("declined", "Not for us", "neutral"),
    answered: through === null ? say("not_known", "Answered; whether it got through is not known", "caution") : say("answered", "Answered, not closed", "info"),
    nothing_got_through: say("nothing_got_through", "Nothing got through", "neutral"), way_in_not_found: say("way_in_not_found", "Athena did not find the way in", "neutral"),
  };
  return own(later, state) ?? say("not_known", `Not known: "${state.replace(/_/g, " ")}"`, "caution");
}

/** Whose turn it is, and what to do. The backend's `may` says whether this person can. */
export function nextOf(one: Doc, through: boolean | null, stopped: unknown): { who: string; does: string } {
  const state = text(one.state), here = (does: string) => ({ who: "Athena", does }), there = (does: string) => ({ who: "Achilles", does });
  if (state === "closed") return { who: "Nobody", does: "the finding itself is closed by an administrator, as always" };
  if (stopped !== false) return { who: "Nobody", does: stopped === true ? "nothing goes on while the system is stopped" : "nothing goes on until it is known whether the system is stopped" };
  if (obj(one.may)?.hand_over === true || state === "draft") return here("a person reads the draft and says yes");
  if (state === "ready") return there("its service fetches it, every few minutes");
  if (state === "withdrawn" || state === "too_old" || state === "ended_by_a_stop") return here("a person says yes again, if it is still to go");
  if (state === "fetched") return there("a person takes it on, and tries");
  if (state === "waiting") return here("a person takes it on, or says it is not for us");
  const both = viewsOf(one);
  if (both !== null) return both.gotThrough ? here("check it again, by the case with which Achilles got through") : there("a person has it tried at the place where Athena saw it");
  if (state === "open_again" || state === "taken_on" || (Array.isArray(one.missing) && lacks(one, "own_check") && through !== false)) return here("find the way in, repair it, and check the repair");
  if (state === "nothing_got_through" || state === "way_in_not_found" || state === "declined") return here("a person decides whether more is to be done. The finding stays as it is");
  if (Array.isArray(one.missing) && !lacks(one, "own_check")) return there("a person has it tried again, by the same repair plan");
  return { who: "Not known", does: "who has to go on was not said" };
}

export interface Views { athena: string | null; achilles: string | null; settles: string | null; gotThrough: boolean }
/** Both sides' newest words, where Athena-Backend says that they are the opposite of each other. Never worked out here. */
export function viewsOf(one: Doc): Views | null {
  const both = obj(one.two_views);
  return both === null ? null : { athena: text(obj(both.ours)?.says), achilles: text(obj(both.theirs)?.says), settles: text(both.settles_says), gotThrough: both.settles !== "try_it_as_it_was_seen" };
}

const KINDS_OF_SAME: Record<string, { words: string; same: boolean }> = {
  same_system: { words: "Yes. Both sides mean the same system", same: true },
  not_the_same_system: { words: "No. It is not a system on record here, so it cannot be taken on", same: false },
  no_host_held: { words: "Not known. No address of this system is on record here to compare, so it cannot be taken on", same: false },
};
export const sameSystem = (one: Doc): { words: string; same: boolean } => own(KINDS_OF_SAME, text(one.same_system)) ?? { words: "Not known", same: false };

export const severityTone = (severity: string | null): Tone => own<Tone>({ critical: "critical", high: "critical", medium: "warning", low: "caution", info: "neutral" }, severity) ?? "neutral";
const STRENGTHS: Record<string, string> = { seen: "it was seen", likely: "it is likely", stated: "somebody stated it" };
export const strengthWords = (word: unknown): string | null => own(STRENGTHS, text(word)) ?? text(word);

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
/** A sentence of the service, its moments as an American reader says them: "December 28, 2026, 11:02 PM UTC". Nothing else of it is changed. */
export const said = (sentence: string): string => sentence.replace(new RegExp(`\\b(\\d{1,2}) (${MONTHS}) (\\d{4}), (\\d{2}):(\\d{2}) UTC`, "g"), (_, day: string, month: string, year: string, hour: string, minute: string) =>
  `${month} ${Number(day)}, ${year}, ${Number(hour) % 12 === 0 ? 12 : Number(hour) % 12}:${minute} ${Number(hour) < 12 ? "AM" : "PM"} UTC`);

export type May = "hand_over" | "take_back" | "take_on" | "not_for_us" | "answer" | "answer_with_work";
export const may = (one: Doc, what: May): boolean => obj(one.may)?.[what] === true;

/**
 * Whether everything a person has to know before a yes is there to be read: every line of the document, and every
 * line of what it rests on. A document that names a finding rests on one. A yes is offered under nothing less.
 */
export function wholeInWords(answer: Doc): boolean {
  const readable = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every((one) => text(one) !== null);
  const rests = obj(answer.rests_on), names = text(obj(answer.as_it_stands)?.ref) !== null;
  return typeof answer.draft === "number" && obj(answer.as_it_stands) !== null && readable(answer.words) && (rests === null ? !names && answer.rests_on === null : rests.usable === true && readable(rests.words));
}

/** The timer reads the other side every five minutes: three runs missed is "for a while". */
export const A_WHILE_MS = 15 * 60_000;

/** What became of one step (server/handovers.ts): done, not done, or not known. */
export interface Became { done: boolean | null; words: string }
export type StepName = "hand-over" | "take-back" | "take-on" | "not-for-us" | "answer" | "draft";
const DONE: Record<StepName, string> = {
  "hand-over": "It was handed over. You can take it back until Achilles has fetched it.",
  "take-back": "It was taken back. Achilles never got it.",
  "take-on": "It was taken on. Nothing started by itself.",
  "not-for-us": "It was written down as not for us. The answer to Achilles is a draft: it leaves only with a yes.",
  answer: "The draft of the answer is written. It leaves only with a yes.",
  draft: "The draft is written. It leaves only with a yes.",
};
/** `status` and `body`: this console's answer; both null where none came. */
export function becameOf(step: StepName, status: number | null, body: Doc | null): Became {
  if (body?.done === true) return { done: true, words: obj(body.answer) === null ? "It was done; read it again. What it looks like now could not be read back, so do not send it a second time." : DONE[step] };
  if (body?.done === false || body?.code === "refused_here") return { done: false, words: `Not done. ${text(body.said) ?? text(body.error) ?? "Why was not said"}` };
  // The kill switch, and a sign-in that ended, answer before anything is sent on.
  if (status === 503 && text(body?.message) !== null) return { done: false, words: `Not done. ${text(body?.message)}` };
  if (status === 401 || status === 403) return { done: false, words: `Not done. ${text(body?.message) ?? text(body?.error) ?? "This console did not let it through"}` };
  return { done: null, words: "Whether it was done is not known. Read it again and look, before you try once more." };
}
