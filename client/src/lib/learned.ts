/**
 * What Athena learned from the weak spots that were handed over and answered (athena-backend
 * assurance/handovers/learned.py): how it is said, and how near a share may be drawn.
 *
 * Every number of a lesson is a step ("at least") or a share in fifths, and is said with those words. The service
 * works out the lessons, what is held and every order; nothing here does. What it did not say reads "not known", and
 * an empty list is never a count of nothing: it says why.
 */
import { obj, text, type Doc } from "@/lib/economics";
import { becameOf, docs, type Became } from "@/lib/handovers";

export const OLDER = "This Athena-Backend does not say yet what was learned. A newer version does.";

/** A share as the service tells it, and where on five the true one may lie: it rounds to the nearest fifth, and says 1 and 4 for all that is beyond them. */
export interface Share { words: string; sure: number; upTo: number; told: number }
const SHARES: Record<number, Share> = {
  1: { words: "about 1 of 5 or fewer", sure: 0, upTo: 1.5, told: 1 }, 2: { words: "about 2 of 5", sure: 1.5, upTo: 2.5, told: 2 },
  3: { words: "about 3 of 5", sure: 2.5, upTo: 3.5, told: 3 }, 4: { words: "about 4 of 5 or more", sure: 3.5, upTo: 5, told: 4 },
};
/** Null for what the service never says, 0 and 5 of 5 among it. */
export const shareOf = (fifths: unknown): Share | null => (typeof fifths === "number" && Object.hasOwn(SHARES, fifths) ? SHARES[fifths] : null);

const atLeast = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null);
export const triesWords = (value: unknown): string => { const least = atLeast(value); return least === null ? "how many tries is not known" : `at least ${least} tries`; };
export const customersWords = (value: unknown): string => { const least = atLeast(value); return least === null ? "at how many customers is not known" : `${least} or more customers`; };

/** The lessons in the order of their rank, the highest first; null where the list was not served. One without a rank goes last. */
export function lessonsOf(answer: Doc): Doc[] | null {
  if (!Array.isArray(answer.lessons)) return null;
  const rank = (one: Doc) => (typeof one.rank === "number" ? one.rank : -1);
  return docs(answer.lessons).sort((a, b) => rank(b) - rank(a));
}

/** Why there is no lesson to show, in one sentence. The service's own reason goes before every other. */
export function whyNone(answer: Doc): string {
  const why = text(answer.why_nothing_learned);
  if (why !== null) return why;
  if (answer.all_held === true) return "every lesson is set aside, so none counts and every order is the shipped one";
  return `${docs(answer.held).length > 0 ? "besides what is set aside, " : ""}too few customers have allowed it so far, or too few tries came back. A lesson needs both`;
}

const CHECKS: Record<string, string> = { scanner: "a scanner", permission: "a check of permissions", route: "a check of routes" };
/** The words of the service's lists: they come with what can be handed over, and are not kept here. */
export interface Lists { kinds: Doc | null; places: Doc | null; repairs: Doc | null }
export const NO_LISTS: Lists = { kinds: null, places: null, repairs: null };
export const listsOf = (offers: unknown): Lists => { const all = obj(offers); return { kinds: obj(all?.kinds), places: obj(all?.places), repairs: obj(all?.repair_classes) }; };
const own = (words: Doc | null, word: string): string | null => (words !== null && Object.hasOwn(words, word) ? text(words[word]) : null);
/** A word the lists do not hold is shown as it came. */
const said = (words: Doc | null, word: unknown): string => { const one = text(word); return one === null ? "not named" : own(words, one) ?? one.replace(/_/g, " "); };
export const kindWords = (lists: Lists, word: unknown): string => said(lists.kinds, word);
export const placeWords = (lists: Lists, word: unknown): string => said(lists.places, word);
export const nameWords = (lists: Lists, word: unknown): string => said({ ...lists.repairs, ...CHECKS }, word);
/** One lesson by its three words, as the service takes them; null where one is missing. */
export function namedIn(one: Doc): { kind: string; place: string; name: string } | null {
  const kind = text(one.kind), place = text(one.place), name = text(one.name);
  return kind === null || place === null || name === null ? null : { kind, place, name };
}

/** One name of the proposed order. `from`: its place in the shipped one. `lesson` null: it moved because another did. */
export interface Placed { name: string; from: number; moved: boolean; lesson: Doc | null }
/** The proposed order and the shipped one. Null where they do not hold the same names once each: then neither is shown as an order. */
export function orderOf(value: unknown): { proposed: Placed[]; shipped: string[]; moved: boolean } | null {
  const of = obj(value);
  if (of === null || !Array.isArray(of.shipped) || !Array.isArray(of.proposed)) return null;
  const shipped = of.shipped.map(text), names = docs(of.proposed).map((one) => text(one.name));
  if (shipped.length === 0 || shipped.length !== names.length || shipped.some((name) => name === null || !names.includes(name)) || new Set(names).size !== names.length) return null;
  const proposed = docs(of.proposed).map((one, at) => { const from = shipped.indexOf(text(one.name)) + 1; return { name: text(one.name)!, from, moved: from !== at + 1, lesson: obj(one.lesson) }; });
  return { proposed, shipped: shipped as string[], moved: proposed.some((one) => one.moved) };
}

export type LearnedStep = "set-aside" | "count-again" | "allow" | "take-back";
const DONE: Record<LearnedStep, string> = {
  "set-aside": "It is set aside. It counts for no order from now on.",
  "count-again": "It may count again from now on.",
  allow: "The yes is written down, for every system of this customer.",
  "take-back": "The yes was taken back, for every system of this customer. Nothing is learned for any customer until the month ends.",
};
/** What became of one step (server/handovers.ts `take`): done, not done, or not known. */
export function cameOf(step: LearnedStep, status: number | null, body: Doc | null): Became {
  if (body?.done === true) return { done: true, words: obj(body.answer) === null ? "It was done; read it again. What it looks like now could not be read back, so do not send it a second time." : DONE[step] };
  if (body?.done === false && body.backendStatus === 404 && text(body.said) === null) return { done: false, words: `Not done. ${OLDER}` };
  return becameOf("answer", status, body);
}
