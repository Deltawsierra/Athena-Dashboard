/**
 * A bank's own words, for administrators, read from Athena-Backend as the signed-in person.
 *
 *   GET /api/assurance/sector-words/          (athena-backend assurance/words_api.py)
 *
 * This is the ONE file that knows the path and its field names; everything leaves here in
 * the console's shape (shared/bank-words.ts).
 *
 * THE LIST IS SHOWN WHOLE OR NOT AT ALL: one field that cannot be read makes the whole
 * answer unavailable. An older backend, a backend whose core holds no words and a file the
 * backend refuses are each answered as one plain sentence.
 *
 * Reads only, under the read deadline every assurance read is under. No stop, pause,
 * stand-down, terminate or revoke goes through this file or waits on it.
 */
import type { Request, Response } from "express";

import { asyncHandler } from "./auth";
import { body, call, ControlPlaneRefused, ControlPlaneSignInRequired, ControlPlaneUnavailable, jsonOf } from "./control-plane";
import type { BankWord, BankWords, Publication, Source, WordFile } from "@shared/bank-words";

// Written out whole, so a reader (and tests/the-service-token-rides-on-every-stop-and-on-nothing-else.test.ts) sees the path as sent.
const WORDS_PATH = "/api/assurance/sector-words/";

export const NOT_SERVED = "Athena-Backend does not serve a bank's words yet. They come with a newer version.";

type Fields = Record<string, unknown>;

const unread = (field: string) =>
  new ControlPlaneUnavailable(`the Athena control plane answered a list of words whose ${field} could not be read, so none of it is shown`);

function object(value: unknown, field: string): Fields {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw unread(field);
  return value as Fields;
}
function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw unread(field);
  return value;
}
const textOrNull = (value: unknown, field: string) => (value === null ? null : text(value, field));
function list<T>(value: unknown, field: string, each: (one: unknown, field: string) => T): T[] {
  if (!Array.isArray(value)) throw unread(field);
  return value.map((one, index) => each(one, `${field}[${index}]`));
}

/** An address is drawn as a link, so only https is taken. */
function address(value: unknown, field: string): string {
  const said = text(value, field);
  if (!said.startsWith("https://")) throw unread(field);
  return said;
}

function source(value: unknown, field: string): Source {
  const one = object(value, field);
  return {
    title: text(one.title, `${field}.title`), publisher: text(one.publisher, `${field}.publisher`),
    published: textOrNull(one.published, `${field}.published`), address: address(one.address, `${field}.address`),
    place: text(one.place, `${field}.place`),
  };
}

/** A backend on the older core says neither whose words a meaning is in nor where it was read: they are ours. */
function word(value: unknown, field: string): BankWord {
  const one = object(value, field);
  const wordsAre = one.words_are === undefined ? "ours" : one.words_are;
  if (wordsAre !== "ours" && wordsAre !== "quoted") throw unread(`${field}.words_are`);
  return {
    term: text(one.term, `${field}.term`), short: textOrNull(one.short, `${field}.short`),
    meaning: textOrNull(one.meaning, `${field}.meaning`), says: text(one.says, `${field}.says`),
    wordsAre, sources: one.sources === undefined ? [] : list(one.sources, `${field}.sources`, source),
  };
}

function publication(value: unknown, field: string): Publication {
  const one = object(value, field);
  // A way of reading this console does not know is not shown as opened.
  if (one.read_as !== "page" && one.read_as !== "named_in_our_paper") throw unread(`${field}.read_as`);
  return {
    id: text(one.id, `${field}.id`), title: text(one.title, `${field}.title`),
    publisher: text(one.publisher, `${field}.publisher`), published: text(one.published, `${field}.published`),
    addresses: list(one.addresses, `${field}.addresses`, address),
    opened: one.read_as === "page",
    readOn: one.read === undefined || one.read === null ? null : text(object(one.read, `${field}.read`).on, `${field}.read.on`),
    edition: one.edition === undefined ? null : textOrNull(one.edition, `${field}.edition`),
    publisherSays: one.publisher_says === undefined ? null : textOrNull(one.publisher_says, `${field}.publisher_says`),
    notHeld: list(one.not_held, `${field}.not_held`, text),
  };
}

function file(value: unknown, field: string): WordFile {
  const one = object(value, field);
  if (typeof one.version !== "number") throw unread(`${field}.version`);
  return {
    file: text(one.file, `${field}.file`), sha256: text(one.sha256, `${field}.sha256`),
    sector: text(one.sector, `${field}.sector`), version: one.version, madeOn: text(one.made_on, `${field}.made_on`),
    words: list(one.words, `${field}.words`, word),
    publications: list(one.publications, `${field}.publications`, publication),
  };
}

/** The backend's answer in the console's shape. One that cannot be read whole throws. */
export function bankWordsOf(raw: unknown): BankWords {
  const read = object(raw, "answer");
  return {
    state: "on",
    whatThisIs: text(read.what_this_is, "what_this_is"),
    files: list(read.files, "files", file),
  };
}

/** The backend's sentence in a JSON refusal, or nothing for an answer that is not its JSON. */
function refusal(said: string): { code: unknown; detail: unknown } {
  try {
    const parsed = object(JSON.parse(said), "refusal");
    return { code: parsed.code, detail: parsed.detail };
  } catch {
    return { code: undefined, detail: undefined };
  }
}

export async function bankWords(): Promise<BankWords> {
  const response = await call(WORDS_PATH);
  if (response.ok) return bankWordsOf(await jsonOf(response, "a bank's words"));
  const said = await body(response);
  const { code, detail } = refusal(said);
  if ((code === "no_words" || code === "words_not_read") && typeof detail === "string") return { state: "not_shown", detail };
  // A path the backend does not route answers no JSON refusal of its own: an older one.
  if (response.status === 404 && detail === undefined) return { state: "not_shown", detail: NOT_SERVED };
  const message = `the Athena control plane answered ${response.status}: ${typeof detail === "string" ? detail : said}`;
  if (response.status === 403) throw new ControlPlaneRefused(message, 403);
  if (response.status === 401) {
    throw new ControlPlaneSignInRequired(`${message} (Athena-Backend no longer takes your sign-in: sign in to it again)`);
  }
  throw new ControlPlaneUnavailable(message);
}

/** This console's read of the words (registered in server/routes.ts, administrators only). */
export function bankWordsHandler(assuranceUnavailable: (res: Response, cause: unknown) => boolean) {
  return asyncHandler(async (_req: Request, res: Response) => {
    try {
      res.json(await bankWords());
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  });
}
