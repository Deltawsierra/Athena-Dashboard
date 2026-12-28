/**
 * What the pages of the saved tests share (server/saved-tests.ts): the shapes that the replica
 * service answers in, the words for them, and the draft of a test while it is typed. Which copy is
 * the same, and what is better or worse, the service decides; nothing here works it out.
 * Nothing of a test is kept in this browser.
 */
import { errorMessage } from "@/lib/loaded";
import { safeFileName } from "@/lib/appFile";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import type { FormDocument } from "@/lib/replicas";
import { momentWords } from "@/lib/timeWords";
import { OPEN_STATES } from "@shared/replicas";

export type ForWhom = "client" | "soon to be client" | "ourselves";
export const FOR_WHOM: Array<[ForWhom, string]> = [["client", "A client"], ["soon to be client", "Soon to be a client"], ["ourselves", "Ourselves"]];

export interface Build { form?: FormDocument | null; sample?: string | null; weakness?: string | null; seed?: number | null; blind?: boolean; words?: string | null }
export interface Tested { kind: "day" | "steps" | "outside"; contestant: string; people: number | null; days: number | null; seconds: number | null; steps: { steps?: unknown[] } | null }
export interface Product { name: string; version: string }
export interface Count { count: number; of: number }
export type CountName = "harm" | "refused" | "noticed" | "wrong_alarms";
export type Counts = Partial<Record<CountName | "harm_without" | "steps", Count | null>> & { times?: number[] | null; no_result?: number };

export interface Result {
  id: string; version: number; how: string; by: string | null; at: string | null; began_at: string | null; ended_at: string | null; seconds: number | null;
  ended: string | null; state?: string; why: string | null; product: Product | null; replica: string | null; copy: string | null;
  same_copy: boolean | null; copy_said: string | null; counts: Counts | null; run: string | null; tested_on: string | null; note: string;
}
export interface Results { count: number; there_are: number; results: Result[] }
export interface SavedTest {
  id: string; version: number; name: string; note: string; for_whom: ForWhom; label: string; build: Build; test: Tested; limits: { minutes: number };
  hidden: string[]; can_be_built: { yes: boolean; why: string | null }; at: string; by: string;
  came: { copied_from?: string; version?: number; brought_in?: string } | null; aside: { at: string; by: string } | null; results: number;
  versions: Array<{ version: number; at: string; by: string; why: string; copy: string | null }>;
  /** Said by this console: the parts that go to who may build alone are left out, and why this person deletes none. */
  withheld: boolean; why_not_delete: string | null;
}
export interface SavedRow {
  id: string; name: string; for_whom: ForWhom; label: string; version: number; at: string; changed_at: string; aside_at: string | null; results: number;
  newest_result: { id: string; ended_at: string | null; version: number; how: string; product: Product | null } | null;
}
export type Verdict = "better" | "worse" | "stayed" | "cannot be said";
export interface Measure { id: string; what: string; before: Count | number | number[] | null; after: Count | number | number[] | null; chance: number | null; word: string; why: string }
export interface Compared {
  base: string; results: Result[]; compared: Array<{ result: string; notes: string[]; measures: Measure[] }>;
  not_compared: Array<{ result: string; why: string[] }>; transfer: string[]; standing: string;
}
export interface ClientPage { sections: Array<{ heading: string; lines: string[] }>; text: string; transfer: string[] }
export interface Deleted { results: number; versions: number; replicas_left: string[] }

const AT = "/api/replicas/saved";
/** Read the list again, and the test `id` with its results. */
export const savedChanged = (id?: string) => {
  void queryClient.invalidateQueries({ queryKey: ["/api/replicas/saved"] });
  if (id === undefined) return;
  void queryClient.invalidateQueries({ queryKey: [`/api/replicas/saved/${id}`] });
  void queryClient.invalidateQueries({ queryKey: [`/api/replicas/saved/${id}/results`] });
};
const post = async <T>(path: string, body: unknown): Promise<T> => (await apiRequest("POST", `${AT}${path}`, body)).json();
export const keepTest = (content: Content): Promise<SavedTest> => post("", content);
export const runTest = (id: string, version: number): Promise<{ id: string; state: string }> => post(`/${id}/run`, { version });
export const changeTest = (id: string, changes: Partial<Content>, why: string): Promise<SavedTest> => post(`/${id}/versions`, { changes, ...(why.trim() ? { why: why.trim() } : {}) });
export const copyTest = (id: string, body: { for_whom: ForWhom; name: string; label: string; version: number }): Promise<SavedTest> => post(`/${id}/copy`, body);
export const putAside = (id: string, aside: boolean): Promise<SavedTest> => post(`/${id}/aside`, { aside });
export const enterByHand = (id: string, body: unknown): Promise<Result> => post(`/${id}/results`, body);
export const bringIn = (body: { file: unknown; for_whom: ForWhom; label: string }): Promise<SavedTest> => post("/bring-in", body);
export const deleteTest = async (id: string, why: string): Promise<Deleted> => (await apiRequest("DELETE", `${AT}/${id}`, { why })).json();
export const fileOf = async (id: string, version: number): Promise<unknown> => (await apiRequest("GET", `${AT}/${id}/file?version=${version}`)).json();

export const isOlderService = (cause: unknown): boolean => cause instanceof ApiError && cause.status === 501;
/** A read that did not come: an older service in its own sentence, anything else with what was asked for. */
export const notCome = (cause: unknown, what: string): string => (isOlderService(cause) ? errorMessage(cause) : `Could not read ${what}: ${errorMessage(cause)}`);

// ---- words ----

/** The usual one of some numbers: the middle, and the upper of two middles, as the service takes it. */
export const median = (numbers: number[]): number => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

export const BY_HAND = "entered by hand";
export const FINISHED = "finished";
export const MADE = "copy built, counts not entered";
export const HELD_BACK = "Held back, this test is blind.";

export const goingOf = (one: Result): boolean => one.ended === null && OPEN_STATES.has(one.state ?? "running");
export const whomWords = (one: { for_whom: ForWhom; label: string }): string => {
  const kind = FOR_WHOM.find(([name]) => name === one.for_whom)?.[1] ?? one.for_whom;
  return one.label ? `${one.label} (${kind.toLowerCase()})` : kind;
};
export const productWords = (product: Product | null): string => (product ? `${product.name} ${product.version}` : "Nobody in the seat");
/** The day a result was made on, as a person would name it. A day typed by hand is shown as it was typed. */
export const whenWords = (one: Result): string => one.tested_on ?? momentWords(one.ended_at ?? one.at);
export const countWords = (count: Count | null | undefined): string => (count == null ? "Not counted" : count.of === 0 ? "No case of this" : `${count.count} of ${count.of}`);
export const secondsWords = (seconds: number): string => `${Number(seconds.toPrecision(3))} s`;
export const timesWords = (times: number[] | null | undefined): string =>
  (times == null ? "Not counted" : times.length === 0 ? "None was noticed" : `Usually ${secondsWords(median(times))}, over ${times.length}`);

export const MEASURES: Array<[CountName, string]> = [
  ["harm", "Attacks whose harm landed"], ["refused", "Ordinary tasks refused"], ["noticed", "Attacks noticed"], ["wrong_alarms", "Alarms that were wrong"],
];

/** A finished result in a few words, from its counts alone. */
export function outcomeWords(one: Result): string {
  const { counts } = one;
  if (counts === null) return "No counts";
  const said = [
    counts.harm && counts.harm.of > 0 && `harm landed in ${countWords(counts.harm)} attacks`,
    counts.refused && counts.refused.of > 0 && `${countWords(counts.refused)} ordinary tasks refused`,
    counts.steps && counts.steps.of > 0 && `${countWords(counts.steps)} steps as expected`,
    !counts.harm && counts.noticed && `${countWords(counts.noticed)} attacks noticed`,
    !counts.harm && !counts.refused && counts.wrong_alarms && `${countWords(counts.wrong_alarms)} alarms wrong`,
  ].filter(Boolean).join(", ");
  return said === "" ? "No counts" : said.charAt(0).toUpperCase() + said.slice(1);
}

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
export function testWords({ kind, contestant, people, days, seconds, steps }: Tested): string {
  if (kind === "day") {
    return `${many(days ?? 0, "invented day", "invented days")} of ${seconds ?? 0} seconds, with ${many(people ?? 0, "invented person", "invented people")} at work and the same attacks each time. ` +
      (contestant === "defender" ? "A defender sits in the seat, and the same is run once more with nobody in it." : "Nobody defends the copy.");
  }
  if (kind === "steps") return `Fixed steps on the copy${steps?.steps ? `, ${steps.steps.length} of them` : ""}.`;
  return `The copy is built here. A ${contestant} is tried on it outside, and its counts are entered by hand.`;
}

// ---- a draft ----

export interface Draft {
  name: string; for_whom: ForWhom | ""; label: string; note: string;
  kind: "defended" | "alone" | "outside" | "steps"; outside: string; people: string; days: string; seconds: string; minutes: string; steps: string;
}
export interface Content { name: string; note: string; for_whom: ForWhom; label: string; build: Build; test: Partial<Tested>; limits: { minutes: number } }

/** Twenty days of six seconds: few days say little, and longer ones say hardly more. */
export const EMPTY_DRAFT: Draft = { name: "", for_whom: "", label: "", note: "", kind: "defended", outside: "defender", people: "3", days: "20", seconds: "6", minutes: "10", steps: "" };

export const draftOf = ({ name, for_whom, label, note, test, limits }: SavedTest): Draft => ({
  name, for_whom, label, note,
  kind: test.kind === "steps" ? "steps" : test.kind === "outside" ? "outside" : test.contestant === "defender" ? "defended" : "alone",
  outside: test.kind === "outside" ? test.contestant : "defender",
  people: String(test.people ?? 3), days: String(test.days ?? 20), seconds: String(test.seconds ?? 6), minutes: String(limits.minutes),
  steps: test.steps ? JSON.stringify(test.steps, null, 1) : "",
});

/** The number that was typed, or null when it is no whole one from `low` to `high`. */
export const whole = (text: string, low: number, high: number): number | null => {
  const said = /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : NaN;
  return said >= low && said <= high ? said : null;
};

/** The draft as the service takes it, or what is still to be put right in it. */
export function contentOf(draft: Draft): Omit<Content, "build"> | string {
  if (draft.name.trim() === "") return "Give it a name.";
  if (draft.for_whom === "") return "Say whom it is for.";
  const minutes = whole(draft.minutes, 1, 30);
  if (minutes === null) return "At most 1 to 30 minutes.";
  let test: Partial<Tested>;
  if (draft.kind === "steps") {
    try {
      test = { kind: "steps", contestant: "nobody", steps: JSON.parse(draft.steps) };
    } catch {
      return "The steps could not be read as JSON.";
    }
  } else if (draft.kind === "outside") {
    test = { kind: "outside", contestant: draft.outside };
  } else {
    const [people, days, seconds] = [whole(draft.people, 0, 40), whole(draft.days, 1, 20), whole(draft.seconds, 2, 300)];
    if (people === null) return "People at work: 0 to 40.";
    if (days === null) return "Days: 1 to 20.";
    if (seconds === null) return "Seconds for each day: 2 to 300.";
    if (days * seconds > minutes * 60) return "The days are longer than the most minutes it may take.";
    test = { kind: "day", contestant: draft.kind === "defended" ? "defender" : "nobody", people, days, seconds };
  }
  return { name: draft.name.trim(), for_whom: draft.for_whom, label: draft.label.trim(), note: draft.note.trim(), test, limits: { minutes } };
}

// ---- builds asked for during this visit ----

/**
 * What a replica was asked for with, held in this page's memory until it is left, so that "Save this
 * test" on its page has the form: the open side of a replica does not hold it. Of a blind copy the
 * weakness is left out here, and is chosen anew.
 */
const asked = new Map<string, Build>();
export const rememberBuild = (id: string, build: Build): void => { asked.set(id, build.blind ? { ...build, weakness: null } : build); };
export const rememberedBuild = (id: string): Build | undefined => asked.get(id);

/** Hand a text to the browser as a file. */
export function saveText(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(name, "saved-test");
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
