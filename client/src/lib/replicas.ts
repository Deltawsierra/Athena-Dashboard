/**
 * The replica pages' reading of what the replica service serves (server/replicas.ts):
 * its question form, a filled form as it is kept in this browser, and the number of a draw.
 * The service decides what a form may hold and which answers go together; nothing here does.
 */
import { apiRequest } from "@/lib/queryClient";
import type { Day } from "@/lib/replicasAround";

export type Answer = string | number | boolean | string[] | number[];
export type Answers = Record<string, Answer>;

export interface Question {
  id: string;
  number: number;
  text: string;
  kind: "choice" | "choices" | "number" | "range" | "yes_no" | "text";
  any?: boolean;
  not_applicable?: boolean;
  values?: Array<{ id: string; label: string }>;
  exclusive?: string[];
  min?: number;
  max?: number;
  max_length?: number;
  unit?: string;
  only_if?: { question: string; in: Array<string | boolean> };
  answered_by?: string;
  follow_ups?: Question[];
}
export interface QuestionForm { questions: Question[]; how_much: string[] }

export interface Sample {
  name: string; what: string; language: string; needs: string;
  weaknesses: Array<{ id: string; name: string }> | null;
}

/** A filled form, as the service takes one. */
export interface FormDocument { schema: string; answers: Answers; locked: string[]; special_instructions: string }
export interface Changed { question: string; before: Answer | null; after: Answer | null }
export interface Draw { number: string; form: FormDocument; changed: Changed[] }
export interface Conflict { rule: string; questions: string[]; why: string }
export interface Checked { does_not_go_together: Conflict[]; unlikely_together: Conflict[]; open: string[] }

export interface JobRow {
  id: string; kind: string; replica: string; sample: string | null; blind: boolean | null; state: string; why: string | null;
  by: string | null; pressed_by?: string | null; asked_at: string | null; began_at: string | null; ended_at: string | null; built_on?: string | null;
  /** What it does now, and how far a day is: only while it runs, and never from an older service. */
  step?: string | null; how_far?: { seconds: number; passed: number; runs: number; runs_begun: number } | null;
}
export interface RepairProof {
  word: string; why: string; said_of: string;
  changed: Array<{ path: string; lines_added: number; lines_removed: number }>;
  ordinary: Array<{ task: string; repaired: string }>;
}
export interface Job extends JobRow { waits_behind: number | null; result: RepairProof | null }

export interface Likeness {
  software: { name: string; what: string };
  changed: string;
  form: string[];
  transfer: string[];
  parts: Record<string, { words: Record<string, string>; reasons: Record<string, string>; tasks: string[] }>;
}
export interface Papers {
  allowed: unknown;
  signature: unknown;
  parts: Array<{ part: string; count?: number; version?: string; origin: string; licence: { says: string; file: string | null } }>;
  recipe: { held_by_the_referee?: string };
  what: { copy: string };
}
export interface Replica extends JobRow {
  key_opened: boolean | null;
  likeness: Likeness | null;
  accounts: Array<{ login: string; phrase: string }>;
  papers: Papers | null;
  repairs: RepairProof[];
  /** The newest days that ran on it; absent from an older service, which runs none. */
  days?: Day[];
  /** The day last asked for through this console, by its own records. */
  last_day?: string | null;
  last_sheet: { looked_at?: string; copy?: string; why?: string; kept?: Array<{ what: string; seen: string }> } | null;
}
export interface Hit {
  advisory: string; withdrawn: string | null; word: string; rests_on: string;
  places: Array<{ word: string; package: string; version: string | null; why: string; file: string | null; repaired_in: string | string[] | null }>;
  places_in_all: number;
  not_read: Array<{ path: string; why: string }>;
  not_read_in_all: number;
}
export interface Value { question: string; value: string }
export interface TestedMap {
  tests: number; results: Record<string, number>; values: Record<string, Record<string, number>>;
  pairs_tested: number; pairs_never_tested: number; thinnest: Array<Value & { times: number }>; never_together: Value[][]; lines_not_read: number;
}

export const ANY = "any";
export const NOT_APPLICABLE = "not_applicable";
const SCHEMA = "minotaur.replica-profile/1";

/** One screen of the form each. A question of the service that stands in none of them comes on the last. */
const SCREENS: Array<[string, string, string[]]> = [
  ["program", "The program", ["software_type", "languages", "architecture", "file_count", "minimum_pages", "last_updated", "grown_together"]],
  ["makers", "Who made it", ["team_level", "separate_teams", "code_origin", "margin_of_error", "vibe_platform", "release_process"]],
  ["connections", "Data and connections", ["database", "cloud", "apis", "endpoint_count", "communication", "outside_services", "open_source_parts"]],
  ["client", "The client and its users", ["client_size", "industry", "sensitive_data", "users", "shared_by_customers", "money_or_uploads"]],
  ["place", "Where it runs", ["exposure", "hosting", "physical_hardware", "authentication", "protections", "detection"]],
  ["ai", "Artificial intelligence", ["ai_integration", "ai_autonomy"]],
  ["test", "The test", ["attacker", "weakness_kinds", "purpose", "special_instructions"]],
];
export interface Screen { id: string; title: string; questions: Question[] }

export const withFollowUps = (questions: Question[]): Question[] => questions.flatMap((one) => [one, ...(one.follow_ups ?? [])]);

export function screensOf(form: QuestionForm): Screen[] {
  const placed = new Set(SCREENS.flatMap(([, , ids]) => ids));
  return SCREENS.map(([id, title, ids], at) => ({
    id, title,
    questions: withFollowUps([
      ...ids.flatMap((name) => form.questions.filter((one) => one.id === name)),
      ...(at === SCREENS.length - 1 ? form.questions.filter((one) => !placed.has(one.id)) : []),
    ]),
  })).filter((screen) => screen.questions.length > 0);
}

/** Whether a question applies, or may: the answer it depends on is one of its own, or "any". */
export function applies(question: Question, answers: Answers): boolean {
  if (question.only_if === undefined) return true;
  const parent = answers[question.only_if.question];
  if (parent === undefined) return false;
  if (parent === ANY) return true;
  const given: unknown[] = Array.isArray(parent) ? parent : [parent];
  return question.only_if.in.some((one) => given.includes(one));
}

/** The answers and locks left when what applies no more is taken out. */
export function kept(form: QuestionForm, answers: Answers, locked: string[]): { answers: Answers; locked: string[] } {
  const left: Answers = { ...answers };
  for (const question of withFollowUps(form.questions)) if (!applies(question, left)) delete left[question.id];
  return { answers: left, locked: locked.filter((name) => name in left) };
}

/** An answer in the words of its question. */
export function answerWords(question: Question | undefined, value: Answer | null | undefined): string {
  if (value === null || value === undefined) return "no answer";
  if (value === ANY) return "Any";
  if (value === NOT_APPLICABLE) return "Does not apply";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    return question?.kind === "range" ? value.join(" to ") : value.map((one) => answerWords(question, one)).join(", ");
  }
  if (typeof value === "number") return `${value.toLocaleString("en-US")}`;
  return question?.values?.find((one) => one.id === value)?.label ?? value;
}

/** A value of the map: a label of its question, a band of numbers, or yes, no and none. */
export function valueWords(questions: Question[], { question, value }: Value): string {
  if (question === "database" && value === "none") return "No database";
  const asked = question === "database" ? "database_size" : question;
  return questions.find((one) => one.id === asked)?.values?.find((one) => one.id === value)?.label ?? value;
}

// ---- the form as it is kept in this browser ----

export interface Saved {
  answers: Answers; locked: string[]; special: string;
  sample: string; weakness: string; blind: boolean;
  /** The last draw, and the form it was drawn from. */
  drawn: { number: string; changed: Changed[]; target: string; from: FormDocument } | null;
  /** The numbers drawn in this browser, each with its starting form: a number alone does not hold one. */
  numbers: Array<{ number: string; from: FormDocument }>;
}
export const EMPTY: Saved = { answers: {}, locked: [], special: "", sample: "", weakness: "", blind: false, drawn: null, numbers: [] };

export const documentOf = (form: Pick<Saved, "answers" | "locked" | "special">): FormDocument =>
  ({ schema: SCHEMA, answers: form.answers, locked: form.locked, special_instructions: form.special });

/** A form's text, the same for the same answers in any order. */
export const sameText = (form: FormDocument): string =>
  JSON.stringify([Object.entries(form.answers).sort(([a], [b]) => (a < b ? -1 : 1)), [...form.locked].sort(), form.special_instructions]);

const place = (person: string) => `athena.replica-form.v1.${person}`;

export function savedForm(person: string): Saved {
  try {
    const held = JSON.parse(window.localStorage.getItem(place(person)) ?? "null") as Partial<Saved> | null;
    return held !== null && typeof held === "object" && typeof held.answers === "object" ? { ...EMPTY, ...held } : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Keep the form in this browser. False when the browser did not take it. */
export function keepForm(person: string, form: Saved): boolean {
  try {
    window.localStorage.setItem(place(person), JSON.stringify(form));
    return true;
  } catch {
    return false;
  }
}

/** The answers a link names (`?with=client_size:chain,languages:php`): one pair of the map, to begin a form with. */
export function answersFrom(link: string | null): Answers {
  const answers: Answers = {};
  for (const pair of (link ?? "").split(",").filter(Boolean)) {
    const [question, value] = pair.split(":");
    if (!question || !value) continue;
    if (question === "database") Object.assign(answers, value === "none" ? { database: false } : { database: true, database_size: value });
    else answers[question] = question === "languages" ? [value] : value;
  }
  return answers;
}

// ---- the draws ----

export const drawFrom = async (form: FormDocument, howMuch: string, more: { seed?: number; use_map?: boolean } = {}): Promise<Draw> =>
  (await apiRequest("POST", "/api/replicas/form/scramble", { form, how_much: howMuch, ...more })).json();

const DIGITS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // pragma: allowlist secret
const HOW: Record<string, string> = { S: "a little", L: "a lot", E: "everything" };

/** How much and the seed that a number holds, and whether its draw used the map; null when it is none. */
export function readNumber(text: string): { number: string; howMuch: string; seed: number; usedMap: boolean } | null {
  const number = text.trim().toUpperCase();
  const read = /^R1([SLE])-([0-9A-Z]{1,13})-[0-9A-Z]{6}-[0-9A-Z]{6}(-[0-9A-Z]{1,7}-[0-9A-Z]{6})?-[0-9A-Z]$/.exec(number);
  if (read === null) return null;
  const seed = Array.from(read[2]).reduce((sum, one) => sum * 32 + DIGITS.indexOf(one), 0);
  if (!Number.isSafeInteger(seed) || Array.from(read[2]).some((one) => !DIGITS.includes(one))) return null;
  return { number, howMuch: HOW[read[1]], seed, usedMap: read[3] !== undefined };
}

/**
 * The target of a number. A number holds the draw and a digest of the form it started from, not
 * that form: so it is drawn again from the forms at hand, and taken only when the same number comes out.
 */
export async function targetOf(text: string, forms: FormDocument[]): Promise<{ draw: Draw; from: FormDocument } | string> {
  const read = readNumber(text);
  if (read === null) return "This is not a number of a draw. One looks like R1L-7-4F2K9Q-0M3XTB-C.";
  for (const from of forms) {
    const draw = await drawFrom(from, read.howMuch, { seed: read.seed, ...(read.usedMap ? { use_map: true } : {}) }).catch(() => null);
    if (draw?.number === read.number) return { draw, from };
  }
  return "This number did not come out again, so nothing was changed. It was drawn from another starting form" +
    `${read.usedMap ? ", from another state of the map" : ""} or from another list of questions, or it is mistyped.`;
}
