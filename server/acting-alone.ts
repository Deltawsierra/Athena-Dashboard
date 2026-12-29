/**
 * The console's way to what the engine may do by itself (athena-engine engine/acting_alone.py):
 *
 *   GET  /api/engine/acting-alone                        what stands, for each of the three kinds of act
 *   GET  /api/engine/acting-alone/cases                  the cases to judge, oldest first, 50 to a page
 *   POST /api/engine/acting-alone/beside|take|leave      the ladder itself
 *   POST /api/engine/acting-alone/numbers|way-back|risk  what a step up rests on
 *   POST /api/engine/acting-alone/up|down                one kind, one step
 *   POST /api/engine/acting-alone/waiting/<n>            what a second person says
 *   POST /api/engine/acting-alone/cases/<n>/judge|do|take-back
 *
 * Everybody who is signed in reads; administrators and operators write (server/routes.ts). The name a write
 * carries is the signed-in account's, never one a page sent. The engine's answer is passed on, and a refusal
 * in its own words. A write whose answer did not come is "not known", and is not sent again.
 *
 * A step down needs the kind alone: nothing is read before it is sent.
 *
 * What it does not do: it works nothing out, keeps nothing and polls nothing. The engine sees this console's
 * one key, so a second person's yes to what was asked from this console is refused by the engine.
 *
 * SAFETY: none of these is a stop or on a stop's path. No file a stop goes through imports this one.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { actor, asyncHandler } from "./auth";
import * as engine from "./engine";
import { notRead } from "./engine-lists";
import { storage } from "./storage";
import { ACT_KINDS, ACT_WRITES, AGREED_MOST, CASE_WRITES, LAST_STEP, WAS, type ActWrite, type CaseWrite } from "@shared/acting-alone";
import { ENGINE_NOT_SERVED, ENGINE_NO_ANSWER, ENGINE_OUTCOME_UNKNOWN, ENGINE_REFUSED, ENGINE_REFUSED_KEY, ENGINE_UNREADABLE } from "@shared/engine-lists";

const ENGINE = "/api/acting-alone";
const say = (res: Response, status: number, code: string, error: string) => void res.status(status).json({ error, code });
const malformed = (res: Response, why: string) => void res.status(400).json({ error: `Nothing was sent: ${why}`, code: "refused_here" });

async function reading(res: Response, path: string, what: string, holds: (answer: Record<string, unknown>) => boolean): Promise<void> {
  let got: engine.OwnListAnswer;
  try {
    got = await engine.ownList(path, what);
  } catch (cause) {
    if (res.headersSent) return; // the read deadline has answered
    return notRead(res, cause, what);
  }
  if (res.headersSent) return;
  if (got.status === 401 || got.status === 403) return say(res, 502, ENGINE_REFUSED_KEY, `The engine refused this console's key for ${what}.`);
  if (got.status === 404) return say(res, 502, ENGINE_NOT_SERVED, "This engine has no ladder yet.");
  const detail = got.answer?.detail;
  if (got.status !== 200) return say(res, 502, ENGINE_UNREADABLE, typeof detail === "string" ? `The engine says: “${detail.slice(0, 2000)}”` : `The engine's answer of ${what} could not be read.`);
  if (got.answer === null || !holds(got.answer)) return say(res, 502, ENGINE_UNREADABLE, `The engine's answer of ${what} could not be read.`);
  res.setHeader("Cache-Control", "no-store");
  res.json({ answer: got.answer, readAt: new Date().toISOString() });
}

export const actingAloneHandler = asyncHandler(async (_req, res) => {
  await reading(res, ENGINE, "what Athena may do alone", (answer) => Array.isArray(answer.kinds) && typeof answer.state === "string");
});

const casesQuery = z.object({ kind: z.enum(ACT_KINDS).optional(), only_without_a_word: z.enum(["true", "false"]).optional(), after: z.string().regex(/^[0-9]{1,15}$/).optional() }).strict();
export const actingCasesHandler = asyncHandler(async (req, res) => {
  const read = casesQuery.safeParse(req.query);
  if (!read.success) return malformed(res, "cases are asked by a kind, whether only those without a word, and after which one.");
  const query = new URLSearchParams(Object.entries(read.data).filter((one): one is [string, string] => one[1] !== undefined)).toString();
  await reading(res, `${ENGINE}/cases${query === "" ? "" : `?${query}`}`, "the cases to judge", (answer) => Array.isArray(answer.cases));
});

/** Sent once. The engine's answer where it took it, its words where it refused, not known where no answer came. */
async function writing(req: Request, res: Response, path: string, body: object, done: string, details: Record<string, unknown>): Promise<void> {
  const unknown = (words = "Whether the engine recorded it is not known: read the page again before sending it again.") => say(res, 503, ENGINE_OUTCOME_UNKNOWN, words);
  let got: engine.OwnListAnswer;
  try {
    got = await engine.ownList(path, "this record", body);
  } catch (cause) {
    if (cause instanceof engine.EngineNotConfigured || cause instanceof engine.EngineConnectionRefused) return say(res, 503, ENGINE_NO_ANSWER, "Not sent: the engine could not be reached.");
    if (cause instanceof engine.EngineRefused) return say(res, 409, ENGINE_REFUSED, "Nothing was recorded: the engine's address sent this on to another one, where it was not sent.");
    if (cause instanceof engine.EngineUnavailable) return unknown();
    throw cause;
  }
  const { status, answer } = got, detail = typeof answer?.detail === "string" ? answer.detail.slice(0, 2000) : null;
  if (status === 200 || status === 201) {
    // It is recorded there whatever becomes of the line here, so that line is not waited for.
    storage.createActivityLog({ action: done, entityType: "engine", entityId: "engine", details, ...actor(req) })
      .catch((cause: unknown) => console.error(`[acting alone] ${done} was recorded by the engine, and the line of it here was not written: ${cause instanceof Error ? cause.message : String(cause)}`));
    return void res.status(201).json({ recorded: true, answer });
  }
  if (status === 401 || status === 403) return say(res, 502, ENGINE_REFUSED_KEY, "Nothing was recorded: the engine refused this console's key. It takes an operator key.");
  if (status >= 400 && status < 500) return say(res, 409, ENGINE_REFUSED, detail === null ? `Nothing was recorded: the engine refused it (it answered ${status}).` : `The engine refused it, in its own words: “${detail}”`);
  if (detail !== null) return unknown(`The engine says: “${detail}”`);
  unknown();
}

const kind = z.enum(ACT_KINDS);
const because = z.string().trim().min(1).max(500).regex(/^[^\x00-\x1f\x7f]*$/);
/** What a page may send of each write. The name is added here. */
const BODIES: Record<ActWrite, z.ZodType<Record<string, unknown>>> = {
  beside: z.object({ because }).strict(),
  take: z.object({ because }).strict(),
  leave: z.object({ to: z.enum(["beside", "nothing"]), because }).strict(),
  numbers: z.object({ kind, cases: z.number().int().min(1).max(AGREED_MOST), wrong_at_most_percent: z.string().regex(/^[0-9]{1,2}(\.[0-9]{1,2})?$/), because }).strict(),
  "way-back": z.object({ kind }).strict(),
  risk: z.object({ kind, step: z.number().int().min(1).max(LAST_STEP), remains: because, until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict(),
  up: z.object({ kind, because }).strict(),
  down: z.object({ kind }).strict(),
};

export const actingWriteHandler = (which: (typeof ACT_WRITES)[number]) => asyncHandler(async (req, res) => {
  const read = BODIES[which].safeParse(req.body ?? {}), by = req.currentUser?.username;
  if (!read.success || !by) return malformed(res, "a part of it is missing or not in the form the engine reads.");
  await writing(req, res, `${ENGINE}/${which}`, { ...read.data, by }, `acting_alone_${which.replace("-", "_")}`, read.data);
});

const NUMBER = /^[1-9][0-9]{0,15}$/;
export const actingSecondHandler = asyncHandler(async (req, res) => {
  const read = z.object({ agrees: z.boolean() }).strict().safeParse(req.body ?? {}), by = req.currentUser?.username;
  if (!NUMBER.test(req.params.change) || !read.success || !by) return malformed(res, "say yes or no to one change, by its number.");
  await writing(req, res, `${ENGINE}/waiting/${req.params.change}`, { ...read.data, by }, "acting_alone_answered", { change: req.params.change, ...read.data });
});

const CASE_BODIES: Record<CaseWrite, z.ZodType<Record<string, unknown>>> = {
  judge: z.object({ was: z.enum(WAS), record: because.optional(), because }).strict()
    .transform((one) => ({ ...one, said_by: one.record === undefined ? "a person" : "a record" })),
  do: z.object({}).strict(),
  "take-back": z.object({}).strict(),
};

export const actingCaseHandler = (which: (typeof CASE_WRITES)[number]) => asyncHandler(async (req, res) => {
  const read = CASE_BODIES[which].safeParse(req.body ?? {}), by = req.currentUser?.username;
  if (!NUMBER.test(req.params.case) || !read.success || !by) return malformed(res, "name one case by its number; a judgement is right, wrong or cannot tell, and why.");
  await writing(req, res, `${ENGINE}/cases/${req.params.case}/${which}`, { ...read.data, by }, `acting_alone_case_${which.replace("-", "_")}`, { case: req.params.case });
});
