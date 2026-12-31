/**
 * What Athena says on her own pages, in up to three wordings for each place: `plain`, and `trace` and
 * `withCharacter` where it has them. A wording is a text, or a function of the numbers the page has in hand. Which of them a page draws is picked in one
 * place (client/src/lib/athenaVoice.ts).
 *
 * PLAIN IS THE ANSWER whenever there is no other wording, a number is missing or is no count, or the other wording
 * cannot be made: a place is never empty and never half said.
 *
 * WHAT IS NOT HERE, and stays plain in every position: a stop, the failsafe, an emergency, a notice of a stop, of a
 * delete or of something revoked, a receipt, a report, a finding, a page for an auditor, and whatever could not be read.
 */

import type { InWhoseHands } from "./since-last-visit";

/** One place on a page. */
export interface Place<A extends unknown[]> {
  plain: string | ((...of: A) => string);
  /** A trace of character: short, and no joke. */
  trace?: string | ((...of: A) => string | null);
  withCharacter?: string | ((...of: A) => string | null);
}

/** A count as a page has it; null or undefined: the page does not know it. */
type Count = number | null | undefined;
/** A count that is known. Anything else ends the wording it stands in, and the plain one is said. */
function known(count: Count): number {
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) throw new Error("a number of this wording is not known");
  return count;
}
/** How many stand on record, where at least one does. */
const onRecord = (total: Count): string | null => (known(total) === 0 ? null : total === 1 ? "1 is on record." : `${total} are on record.`);

/** How a console speaks to one person: `full` character, `trace` of it, or `plain`. The facts are the same in all three. */
export const VOICES = ["full", "trace", "plain"] as const;
export type Voice = (typeof VOICES)[number];
/** One of the three words as somebody sent it. Any other word, and none, is plain. */
export const voiceSent = (sent: unknown): Voice => VOICES.find((one) => one === sent) ?? "plain";

/** The words of `place`: as this voice has them, where that can be said, and the next plainer ones otherwise. */
export function wordsOf<A extends unknown[]>(voice: Voice, place: Place<A>, ...of: A): string {
  for (const wording of voice === "full" ? [place.withCharacter, place.trace] : voice === "trace" ? [place.trace] : []) {
    if (wording === undefined) continue;
    try {
      const said = typeof wording === "string" ? wording : wording(...of);
      if (typeof said === "string" && said.trim() !== "") return said;
    } catch {
      // A number is missing: plainer.
    }
  }
  return typeof place.plain === "string" ? place.plain : place.plain(...of);
}

/** What the start page knows as it greets. */
export interface AtTheStart {
  /** The hour on the reader's own clock, 0 to 23. */
  hour: number;
  /** Deployments listed; null: not known. */
  systems: Count;
  /** How many of them wait for a person; null: not known, or not for each of them. */
  needPerson: Count;
  /** Deployments that could not be read. */
  unread: Count;
  /** Clients with no completed scan. */
  unchecked: Count;
  /** Whether it is known that no stop is in force, and that no critical finding is open. */
  nothingStopped: boolean;
  noneCritical: boolean;
}

function greeting(at: AtTheStart, startThere = " I would start there."): string | null {
  if (at.nothingStopped !== true || at.noneCritical !== true) return null;
  const systems = known(at.systems), need = known(at.needPerson), unread = known(at.unread), unchecked = known(at.unchecked), hour = known(at.hour);
  if (systems === 0) return null;
  return [
    hour >= 5 && hour < 12 ? "Good morning." : hour >= 12 && hour < 18 ? "Good afternoon." : "Good evening.",
    systems === 1 ? "1 deployment on record." : `${systems} deployments on record.`,
    need === 0 ? (systems === 1 ? "It is not waiting for a person." : "None of them is waiting for a person.")
      : need === 1 ? `One needs a person.${startThere}` : `${need} need a person.${startThere}`,
    ...(unread === 0 ? [] : [unread === 1 ? "One could not be read." : `${unread} could not be read.`]),
    ...(unchecked === 0 ? [] : [unchecked === 1 ? "One client has no completed check yet." : `${unchecked} clients have no completed check yet.`]),
  ].join(" ");
}

/** A list narrowed to nothing: its head and the line under it. `total`: how many stand in the list as a whole. */
const nothingFits = (plainHead: string, head: string) => ({
  head: { plain: plainHead, trace: (total: Count) => (onRecord(total) === null ? null : head) } satisfies Place<[Count]>,
  line: { plain: "Try adjusting your filters", trace: onRecord } satisfies Place<[Count]>,
});

/** Whole days, and hours below two days. */
const openFor = (hours: number): string => hours >= 48 ? `${Math.floor(hours / 24)} days` : hours < 1 ? "less than an hour" : hours === 1 ? "1 hour" : `${hours} hours`;
const hands = ({ title, name, openHours }: InWhoseHands): string => `"${title}" was in ${name}'s hands. Open for ${openFor(known(openHours))}.`;

export const WORDS = {
  /** The sentence under the title of the start page. */
  greeting: {
    plain: ({ systems }) => `Your AI assurance program at a glance${typeof systems === "number" && systems > 0 ? `: ${systems} ${systems === 1 ? "deployment" : "deployments"}, the last 24 hours.` : "."}`,
    trace: (at: AtTheStart) => greeting(at, ""),
    withCharacter: (at: AtTheStart) => greeting(at),
  } satisfies Place<[AtTheStart]>,

  /** Nothing on record yet: the sentence under the head, which stays. */
  /** The head of what is new since the reader was last here: never how long that was. */
  sinceLastVisit: {
    plain: (date) => `Since your last visit, ${date}`,
    trace: (date) => `While you were away, since ${date}`,
  } satisfies Place<[string]> as Place<[string]>,
  /** In whose hands a repaired finding was. */
  inWhoseHands: { plain: hands, withCharacter: (of) => `${hands(of)} You may want to say thank you.` } satisfies Place<[InWhoseHands]>,
  noSystemYet: { plain: "Add a client and run a scan to populate this list.", withCharacter: "Add the first system, and I know where to look." } satisfies Place<[]>,
  noEngagementYet: {
    plain: "An engagement starts with one client: which of its systems may be tested and until when, so every later result has a place to stand.",
    withCharacter: "It begins with what we are allowed to look at.",
  } satisfies Place<[]>,
  noTestYet: { plain: "Every scan stands here with what it found, the ones started here and the ones written down by hand.", withCharacter: "The first test fills this page." } satisfies Place<[]>,
  noDocumentYet: { plain: "A report, a contract or a security paper of a client is kept here with who it is about and when it came.", withCharacter: "The first one starts the shelf." } satisfies Place<[]>,
  /** `answers`: whether an assistant is connected. Nobody is told to ask where nothing answers. */
  noMessageYet: {
    plain: "No messages yet. Start a conversation with Athena AI",
    withCharacter: (answers: boolean) => (answers ? "No messages yet. Ask about a finding, a system, or a word you have been nodding at." : null),
  } satisfies Place<[boolean]>,
  noActivityYet: { plain: "Activity will appear here as actions are performed", withCharacter: "It begins with the first thing somebody does here. That may be you." } satisfies Place<[]>,

  /** Nothing matches. `total`: the rows of the table, where they were narrowed by what was typed and by nothing else. */
  noRowFits: {
    plain: "No row fits.",
    trace: (total: Count) => (known(total) === 0 ? null : total === 1 ? "No row fits. 1 is here." : `No row fits. ${total} are here.`),
    withCharacter: (total: Count) => (known(total) === 0 ? null : total === 1 ? "No row fits. 1 is here, and it does not say that." : `No row fits. ${total} are here, and none of them says that.`),
  } satisfies Place<[Count]>,
  noTestFits: nothingFits("No Tests Found", "No test fits."),
  noDocumentFits: nothingFits("No Documents Found", "No document fits."),
  noEntryFits: nothingFits("No Activity Logs Found", "No entry fits."),

  /** Done. What was deleted or revoked is said on its page, plain. */
  testCreated: { plain: "Test created successfully", trace: "On record." } satisfies Place<[]>,
  testChanged: { plain: "Test updated successfully", trace: "Changed, and on record." } satisfies Place<[]>,
  documentCreated: { plain: "Document created successfully", trace: "Filed." } satisfies Place<[]>,
  documentChanged: { plain: "Document updated successfully", trace: "Filed again, with the change." } satisfies Place<[]>,
  copied: { plain: "Copied to clipboard", trace: "Copied." } satisfies Place<[]>,
  memberAdded: { plain: "Member added", trace: "Added.", withCharacter: "Added. One more pair of eyes." } satisfies Place<[]>,
};

/** Whether anybody here may be greeted with character, as this server says it (server/athena-voice.ts). */
export interface VoiceAnswer {
  /** False: an administrator set plain for everybody, or how it stands could not be read. */
  allowed: boolean;
  /** Why it is off, or null. */
  because: string | null;
  /** The last change, with who made it; null: nobody changed it, or it could not be read. */
  changed: { by: string; at: string; why: string | null } | null;
}
