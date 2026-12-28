/**
 * The prompt box's reading of what the replica service answers (server/replicas.ts): a person's words
 * as answers of the form, the plan made of them, and the seat for a model. The service decides what
 * the words mean and what a plan holds; what is kept here is which answers a person put right by hand.
 * A plan's digest is sent back as it came and is never made here.
 */
import { apiRequest } from "@/lib/queryClient";
import { applies, kept, withFollowUps, type Answer, type Checked, type FormDocument, type Job, type QuestionForm } from "@/lib/replicas";

export interface ReadAnswer { question: string; text: string; value: Answer; label: string; words: string; read_by: string }
export interface WishChange { question: string; text: string; before: string | null; after: string | null }
export interface Asked { questions: string[]; why: string; words: string[] }
export interface Reading {
  answers: ReadAnswer[];
  not_understood: Array<{ words: string; why: string }>;
  asks: Asked[];
  open: Array<{ question: string; text: string }>;
  draw: boolean;
  changed: WishChange[];
  form: FormDocument;
}

interface Why { question: string; why: string }
export interface Plan {
  digest: string; form: FormDocument; seed: number;
  what: string; needs: string; parts: string[]; files: number;
  /** Absent where the service names none to this console. */
  weakness?: { id: string; name: string } | null;
  other_weaknesses_of_that_kind: Array<{ id: string; name: string }>;
  changes: Why[]; not_said: Why[];
  not_built: Array<Why & { did: string }>;
  drawn: Array<{ question: string; label: string; did: string }>;
  seconds: { from: number; to: number; usual: number; measured_by: string; without: string };
  cost_usd: string; cost_why: string;
}

export interface WouldSend {
  to: string; request: { model: string; system: string; messages: Array<{ content: string }> } & Record<string, unknown>;
  digest: string; copy: string; most_usd: string;
  spent_usd: { copy: string; month?: string }; limits_usd: { copy: string; month: string };
}
export type Seat = { seat: "empty"; why: string } | { seat: "ready"; would_send: WouldSend };
export interface AskedJob extends Omit<Job, "result"> { result: { reading?: Reading } | null }

/** One answer on the screen. `by` is `rules`, `model` or `hand`; one that is `out` is taken out, and can be put back. */
export interface Row { question: string; text: string; value: Answer; label: string; words: string; by: string; out: boolean }

/** What was said so far, and what became of it. */
export interface Talk {
  said: string[];
  asked: { text: string; before: FormDocument | null };
  /** The answers from before the last wish. */
  earlier: Row[];
  rows: Row[];
  /** What was not understood of the words before the last ones. */
  leftBefore: Reading["not_understood"];
  reading: Reading;
  /** What was asked back and is right as it stands, by its place. */
  settled: number[];
}

const post = async <T>(path: string, body: unknown): Promise<T> => (await apiRequest("POST", `/api/replicas${path}`, body)).json();

export const readWords = async (text: string, before: FormDocument | null): Promise<Reading> =>
  (await post<{ reading: Reading }>("/prompt/read", before === null ? { text } : { text, before })).reading;
export const planOf = async (form: FormDocument, seed: number | null, draw: boolean): Promise<Plan> =>
  (await post<{ plan: Plan }>("/prompt/plan", { form, ...(seed === null ? {} : { seed }), ...(draw ? { draw } : {}) })).plan;
export const openIn = async (form: FormDocument): Promise<number> => (await post<Checked>("/form/check", { form })).open.length;
/** The yes: the digest of the plan that is on the screen, with the form and the seed that plan names. */
export const sayYes = (plan: Plan): Promise<Job> => post<Job>("/prompt/build", { form: plan.form, seed: plan.seed, yes: plan.digest });

const forSeat = ({ text, before }: Talk["asked"], copy: string | null) =>
  ({ text, ai: "read", ...(before === null ? {} : { before }), ...(copy === null ? {} : { copy }) });
/** What would go out to a model. Nothing goes out by this. */
export const seatFor = async (asked: Talk["asked"], copy: string | null): Promise<Seat> => (await post<{ ai: Seat }>("/prompt/read", forSeat(asked, copy))).ai;
/** The second yes: exactly what was shown goes out. */
export const sendToSeat = (asked: Talk["asked"], shown: WouldSend): Promise<AskedJob> =>
  post<AskedJob>("/prompt/read", { ...forSeat(asked, shown.copy), send: shown.digest });

const rowOf = ({ question, text, value, label, words, read_by }: ReadAnswer): Row => ({ question, text, value, label, words, by: read_by, out: false });

function together(earlier: Row[], reading: Reading): Row[] {
  const now = new Map(reading.answers.map((one) => [one.question, rowOf(one)]));
  const left = earlier.filter((one) => !one.out && one.question in reading.form.answers).map((one) => now.get(one.question) ?? one);
  const there = new Set(left.map((one) => one.question));
  return [...left, ...Array.from(now.values()).filter((one) => !there.has(one.question))];
}

/** Everything that was said and not understood, of every text. */
export const leftOver = (talk: Talk): Reading["not_understood"] => [...talk.leftBefore, ...talk.reading.not_understood];

export function talkOf(asked: Talk["asked"], reading: Reading, before: Talk | null): Talk {
  const earlier = before?.rows ?? [];
  return { said: [...(before?.said ?? []), asked.text], asked, earlier, rows: together(earlier, reading), leftBefore: before === null ? [] : leftOver(before), reading, settled: [] };
}

/** The same words read by a model as well. What was put right by hand stays as the hand left it. */
export function readAgain(talk: Talk, reading: Reading): Talk {
  const byHand = new Map(talk.rows.filter((one) => one.out || one.by === "hand").map((one) => [one.question, one]));
  const rows = together(talk.earlier, reading).map((one) => byHand.get(one.question) ?? one);
  const there = new Set(rows.map((one) => one.question));
  return { ...talk, reading, rows: [...rows, ...Array.from(byHand.values()).filter((one) => !there.has(one.question))], settled: [] };
}

export const touched = (talk: Talk): boolean => talk.rows.some((one) => one.out || one.by === "hand");

/** The form as it stands with what was put right by hand. */
export function formOf(talk: Talk, questions: QuestionForm | undefined): FormDocument {
  const { form } = talk.reading;
  if (!touched(talk)) return form;
  const answers = { ...form.answers };
  for (const one of talk.rows) {
    if (one.out) delete answers[one.question];
    else if (one.by === "hand") answers[one.question] = one.value;
  }
  return { ...form, answers: questions === undefined ? answers : kept(questions, answers, []).answers };
}

/** What was asked back and is not settled: nobody touched an answer it names, and nobody said it is right. */
export const unsettled = (talk: Talk): Array<Asked & { at: number }> =>
  talk.reading.asks.map((one, at) => ({ ...one, at })).filter(({ questions, at }) =>
    !talk.settled.includes(at) && !talk.rows.some((row) => questions.includes(row.question) && (row.out || row.by === "hand")));

/** Whether a question of the form can be put right here: it applies to the answers as they stand. */
export function askable(questions: QuestionForm | undefined, name: string, form: FormDocument) {
  const found = questions && withFollowUps(questions.questions).find((one) => one.id === name);
  return found && applies(found, form.answers) ? found : undefined;
}

/** The name of a program for a person. One that is put together from its parts is named by a long line of them. */
export function programName(sample: string | null): string | null {
  const read = /^form:type=([a-z0-9-]+),in=([a-z0-9-]+)/.exec(sample ?? "");
  if (read === null) return sample;
  const type = read[1].replace(/-/g, " ");
  const language = read[2] === "node" ? "JavaScript" : read[2].charAt(0).toUpperCase() + read[2].slice(1);
  return `${type.charAt(0).toUpperCase()}${type.slice(1)} in ${language}`;
}
