/**
 * The words and the few rules of a first answer (components/economics/exposure: Places, First,
 * Practice). A figure is the text that was typed: it is checked for its form and for its order, in
 * whole numbers, and nothing here adds, rounds or proposes one. Athena-Backend decides again.
 *
 * WHAT WAS TYPED AND NOT SENT stays in this browser, for this person, for one question: so a page
 * that was left is found again as it was. It goes once the answer is recorded, and no figure of it
 * is ever read as an answer.
 */
import { list, obj, text, type Doc } from "@/lib/economics";
import { grouped, viewHref, type At } from "@/lib/exposure";

export type Way = "range" | "records" | "unknown";
export interface Typed { way: Way | ""; low: string; high: string; likeliest: string; outside: "" | "yes" | "no"; exact: string; stands_in: string; unknown: "" | "starting_value" | "leave_open" }
export const NOTHING_TYPED: Typed = { way: "", low: "", high: "", likeliest: "", outside: "", exact: "", stands_in: "", unknown: "" };

const FIGURE = /^[0-9]{1,18}(\.[0-9]{1,12})?$/, PLACES = 12;
/** A typed figure in whole parts, for its order alone; null: it is not one written in digits. */
export function order(figure: string): bigint | null {
  const said = figure.trim();
  if (!FIGURE.test(said)) return null;
  const [whole, part = ""] = said.split(".");
  return BigInt(whole + part.padEnd(PLACES, "0"));
}
export const IN_DIGITS = "Write it in digits alone, as 200000 or 0.5, without commas and without a sign.";

/** The body an answer is sent as, or what is missing of it, in words. */
export function answerOf(question: Doc, typed: Typed): { body: Record<string, unknown> } | { problem: string } {
  const named = { question: text(question.question) }, start = obj(question.starting_value);
  if (typed.way === "") return { problem: "Choose how you answer first: with a range, from your records, or that you do not know." };
  if (typed.way === "unknown") {
    if (start !== null && typed.unknown === "") return { problem: "Choose whether the assumption is taken, or the question stays open." };
    return { body: { ...named, not_known: start === null ? "leave_open" : typed.unknown } };
  }
  if (typed.way === "records") {
    if (order(typed.exact) === null) return { problem: `Say the figure that stands in your records. ${IN_DIGITS}` };
    if (typed.stands_in.trim() === "") return { problem: "Say where it stands, so that somebody else can find it." };
    return { body: { ...named, exact: typed.exact.trim(), stands_in: typed.stands_in.trim() } };
  }
  const low = order(typed.low), high = order(typed.high), likeliest = order(typed.likeliest);
  if (low === null) return { problem: `Say the low end. ${IN_DIGITS}` };
  if (high === null) return { problem: `Say the high end. ${IN_DIGITS}` };
  if (high <= low) return { problem: "The high end has to be above the low end." };
  if (likeliest === null) return { problem: `Say the likeliest. ${IN_DIGITS}` };
  if (likeliest < low || likeliest > high) return { problem: "The likeliest lies between the low end and the high end." };
  if (typed.outside === "") return { problem: "Say whether you would be surprised to see the truth outside your range." };
  if (typed.outside === "no") return { problem: "Then the range is too narrow. Make the low end lower or the high end higher, until you would be surprised. Nothing was sent, and both ends are still here." };
  return { body: { ...named, low: typed.low.trim(), high: typed.high.trim(), likeliest: typed.likeliest.trim(), surprised_outside: true } };
}

/** An answer on record as the fields it was typed in, to change it. */
export function typedOf(answer: Doc | null): Typed {
  const said = (value: unknown) => text(value) ?? "";
  if (answer === null) return NOTHING_TYPED;
  if (answer.how === "estimate") return { ...NOTHING_TYPED, way: "range", low: said(answer.low), high: said(answer.high), likeliest: said(answer.likeliest) };
  if (answer.how === "from_records") return { ...NOTHING_TYPED, way: "records", exact: said(answer.likeliest), stands_in: said(answer.stands_in) };
  return { ...NOTHING_TYPED, way: answer.how === "assumption" || answer.how === "open" ? "unknown" : "", unknown: answer.how === "assumption" ? "starting_value" : answer.how === "open" ? "leave_open" : "" };
}

/** What an answer counts as, in one or two words. Anything else is said to be not known. */
export const COUNTS_AS: Record<string, string> = { estimate: "a person's estimate", from_records: "from your records", assumption: "an assumption, estimated by nobody", open: "open: not a nought" };

/** "0.1 to 2, most likely 0.5", with commas between thousands and the digits as served. */
export function rangeWords(of: Doc | null): string | null {
  const [low, likeliest, high] = [of?.low, of?.likeliest, of?.high].map(text);
  if (low === null || likeliest === null || high === null) return null;
  return low === high ? grouped(low) : `${grouped(low)} to ${grouped(high)}, most likely ${grouped(likeliest)}`;
}

/** What an input of a run is called on the page: the question it was asked with, or the service's own name. */
export function askedAs(name: unknown, questions: Doc[]): string | null {
  const said = text(name);
  if (said === null) return null;
  const plain = said.replace(/^(?:event\.|pack_input:|variable:|parameter:)/, "").replace(/^frequency\b.*/, "frequency");
  return text(questions.find((one) => one.question === plain)?.asks) ?? plain.replace(/_/g, " ");
}

/** What a grade says of the figure, in plain words. */
export const GRADE: Record<string, string> = {
  A: "it rests mostly on your own records and on what was measured", B: "it rests on your own figures, with some published ones among them",
  C: "it rests mostly on published figures about others", D: "it rests mostly on estimates and assumptions",
  Unknown: "a part of the loss is not known, so it is not for decisions about money",
};

export function firstHref(at: At, more: Record<string, string>): string {
  return `${viewHref("first", { ...at, scenario: null, simulation: null })}&${new URLSearchParams(more).toString()}`;
}

const place = (person: string) => `athena.first-answer.v1.${person}`;
interface Kept { round: string; question: string; typed: Typed }
/** What this person typed for this question and did not send; null: nothing of it is here. */
export function typedBefore(person: string | null, round: string, question: string): Typed | null {
  if (person === null) return null;
  try {
    const held = JSON.parse(window.localStorage.getItem(place(person)) ?? "null") as Partial<Kept> | null, typed = obj(held?.typed);
    if (held?.round !== round || held.question !== question || typed === null) return null;
    return Object.fromEntries(Object.keys(NOTHING_TYPED).map((key) => [key, text(typed[key]) ?? ""])) as unknown as Typed;
  } catch {
    return null;
  }
}
/** Keep it in this browser. False where the browser did not take it. */
export function keepTyped(person: string | null, kept: Kept | null): boolean {
  if (person === null) return false;
  try {
    if (kept === null) window.localStorage.removeItem(place(person)); else window.localStorage.setItem(place(person), JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}

/** The ready scenarios by what they are about, in the order they were served. */
export function byField(scenarios: unknown): Array<[string, Doc[]]> {
  const groups = new Map<string, Doc[]>();
  for (const one of list(scenarios).map(obj)) if (one !== null) groups.set(text(one.of) ?? "not said", [...(groups.get(text(one.of) ?? "not said") ?? []), one]);
  return Array.from(groups);
}
