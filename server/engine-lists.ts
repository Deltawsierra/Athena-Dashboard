/**
 * The dashboard's way to seven lists the engine keeps (athena-engine engine/kept.py, value_source.py,
 * defender/ai_watch.py, exposed_person.py, assistant_reach.py, alert_policy.py and defender/log_batches.py),
 * and to two questions it answers about records a person hands in (finding_reading.py):
 *
 *   GET  /api/engine/kept               what is kept of each kind of record, and until when
 *   GET  /api/engine/value-sources      where a payee or a call-back number came from, and whether a
 *                                       confirmation leads back to whoever asked
 *   GET  /api/engine/ai-routes          the AI routes somebody asked for, at four stages kept apart
 *   GET  /api/engine/exposed-persons    the notices that something found exposes a person
 *   GET  /api/engine/assistant-reach    what assistants on employees' computers may open and send to
 *   GET  /api/engine/alert-policy       what an alert may do by itself, who took the table, what waits
 *   GET  /api/engine/log-batches        what came in of a log that was handed in in parts
 *   POST /api/engine/alert-policy       one row, by an administrator; /take, /leave and /waiting/<n>
 *   POST /api/engine/ask/finding        how far a finding went and what could be done; it does none of it
 *   POST /api/engine/ask/repair         whether a change held, by a log from before it and one from after
 *   POST /api/engine/kept               the rule and the end of one kind, by an administrator
 *   POST /api/engine/exposed-persons/<n>/taken-up      a notice was taken up
 *   POST /api/engine/exposed-persons/owner             who the notices are for
 *
 * Each goes through this console's one engine client (server/engine.ts `ownList`), with its key, and
 * is passed on as the engine answered it, with when it was read. The engine sees the console's key and
 * no person: so who may read and write is asked here, of the account (server/routes.ts), and the name
 * a write carries is the signed-in account's, never one a page sent.
 *
 * A LIST THAT COULD NOT BE READ says why, by a code (shared/engine-lists.ts), and is never an empty
 * list. A write whose answer did not come is "not known", never "refused", and is not sent again.
 *
 * A SECOND PERSON AT THE ENGINE has another key as well as another name. This console holds one key, so a
 * change it asked for is agreed to elsewhere, and the engine refuses it from here in its own words.
 *
 * A QUESTION holds what a person handed in. It is sent on, answered and kept by nobody: no line of it is
 * written here, and none of it is logged.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. A read ends after its own time
 * (server/engine.ts OWN_LIST_MS), which is shorter than the read deadline laid on it, and no file a
 * stop goes through imports this one. Nothing here polls, retries or stores.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { actor, asyncHandler } from "./auth";
import * as engine from "./engine";
import { storage } from "./storage";
import {
  ENGINE_LATE, ENGINE_NOT_CONFIGURED, ENGINE_NOT_SERVED, ENGINE_NO_ANSWER, ENGINE_OUTCOME_UNKNOWN, ENGINE_REFUSED, ENGINE_REFUSED_KEY, ENGINE_UNREADABLE,
  ALERT_ACTIONS, ALERT_KINDS, ALERT_SECONDS_MOST, LOGS_MOST, KEPT_DAYS_LEAST, KEPT_DAYS_MOST, KEPT_KINDS, KEPT_RULES, type EngineList,
} from "@shared/engine-lists";

/** What each list is called where it could not be read, and the field an answer that is one has. */
const LISTS: Record<EngineList, { what: string; holds: string }> = {
  kept: { what: "what is kept", holds: "kinds" },
  "value-sources": { what: "where confirmations lead", holds: "requests" },
  "ai-routes": { what: "the AI routes", holds: "routes" },
  "exposed-persons": { what: "the notices that something exposes a person", holds: "notices" },
  "assistant-reach": { what: "what assistants may open", holds: "computers" },
  "alert-policy": { what: "what an alert may do by itself", holds: "table" },
  "log-batches": { what: "what came in of a log", holds: "batches" },
};

const say = (res: Response, status: number, code: string, error: string) => void res.status(status).json({ error, code });

/** Why nothing is in hand, in this file's own words: the engine's address and its key are never among them. */
export function notRead(res: Response, cause: unknown, what: string): void {
  if (cause instanceof engine.EngineNotConfigured) return say(res, 503, ENGINE_NOT_CONFIGURED, `No engine is set for this console, so ${what} cannot be read.`);
  if (cause instanceof engine.EngineTimedOut) return say(res, 504, ENGINE_LATE, `The engine did not answer ${what} in time.`);
  if (cause instanceof engine.EngineUnavailable) return say(res, 503, ENGINE_NO_ANSWER, `The engine could not be reached for ${what}, or stopped before the end of its answer.`);
  throw cause;
}

const reading = (list: EngineList) => asyncHandler(async (_req: Request, res: Response) => {
  const { what, holds } = LISTS[list];
  let got: engine.OwnListAnswer;
  try {
    got = await engine.ownList(`/api/${list}`, what);
  } catch (cause) {
    if (res.headersSent) return; // the read deadline has answered
    return notRead(res, cause, what);
  }
  if (res.headersSent) return;
  if (got.status === 401 || got.status === 403) return say(res, 502, ENGINE_REFUSED_KEY, `The engine refused this console's key for ${what}.`);
  if (got.status === 404) return say(res, 502, ENGINE_NOT_SERVED, `This engine does not keep ${what} yet.`);
  if (got.status !== 200 || got.answer === null || !Array.isArray(got.answer[holds])) return say(res, 502, ENGINE_UNREADABLE, `The engine's answer of ${what} could not be read.`);
  res.json({ answer: got.answer, readAt: new Date().toISOString() });
});

export const keptHandler = reading("kept");
export const valueSourcesHandler = reading("value-sources");
export const aiRoutesHandler = reading("ai-routes");
export const exposedPersonsHandler = reading("exposed-persons");
export const assistantReachHandler = reading("assistant-reach");
export const alertPolicyHandler = reading("alert-policy");
export const logBatchesHandler = reading("log-batches");

/** Sent once. Refused in the engine's words where it says no; not known where no answer came after it was sent. */
async function writing(req: Request, res: Response, path: string, body: object, done: { action: string; details: Record<string, unknown> }): Promise<void> {
  const unknown = () => say(res, 503, ENGINE_OUTCOME_UNKNOWN, "Whether the engine recorded it is not known: read the list again before sending it again.");
  let got: engine.OwnListAnswer;
  try {
    got = await engine.ownList(path, "this record", body);
  } catch (cause) {
    if (cause instanceof engine.EngineNotConfigured || cause instanceof engine.EngineConnectionRefused) return say(res, 503, ENGINE_NO_ANSWER, "Not sent: the engine could not be reached.");
    if (cause instanceof engine.EngineRefused) return say(res, 409, ENGINE_REFUSED, "Nothing was recorded: the engine's address sent this on to another one, where it was not sent.");
    if (cause instanceof engine.EngineUnavailable) return unknown();
    throw cause;
  }
  const { status } = got;
  if (status === 200 || status === 201) {
    // It is recorded there whatever becomes of the line here, so that line is not waited for.
    storage.createActivityLog({ action: done.action, entityType: "engine", entityId: "engine", details: done.details, ...actor(req) })
      .catch((cause: unknown) => console.error(`[engine lists] ${done.action} was recorded by the engine, and the line of it here was not written: ${cause instanceof Error ? cause.message : String(cause)}`));
    return void res.status(201).json({ recorded: true });
  }
  if (status === 401 || status === 403) return say(res, 502, ENGINE_REFUSED_KEY, "Nothing was recorded: the engine refused this console's key. It takes an operator key.");
  if (status >= 400 && status < 500) {
    const detail = got.answer?.detail;
    return say(res, 409, ENGINE_REFUSED, `Nothing was recorded: ${typeof detail === "string" ? `the engine refused it, in its own words: “${detail.slice(0, 500)}”` : `the engine refused it (it answered ${status})`}`);
  }
  unknown();
}

const malformed = (res: Response, why: string) => void res.status(400).json({ error: `Nothing was sent: ${why}`, code: "refused_here" });
/** The account a write is said by, as its guard read it just now. */
const nameOf = (req: Request): string | null => req.currentUser?.username ?? null;

const keptBody = z.object({ kind: z.enum(KEPT_KINDS), rule: z.enum(KEPT_RULES), days: z.number().int().min(KEPT_DAYS_LEAST).max(KEPT_DAYS_MOST) }).strict();
export const chooseKeptHandler = asyncHandler(async (req, res) => {
  const read = keptBody.safeParse(req.body ?? {}), by = nameOf(req);
  if (!read.success || by === null) return malformed(res, `a choice is one kind, one rule and ${KEPT_DAYS_LEAST} to ${KEPT_DAYS_MOST} days.`);
  await writing(req, res, "/api/kept", { ...read.data, by }, { action: "kept_rule_chosen", details: read.data });
});

export const takeUpNoticeHandler = asyncHandler(async (req, res) => {
  const by = nameOf(req);
  if (!/^[1-9][0-9]{0,15}$/.test(req.params.notice) || by === null) return malformed(res, "a notice is named by its number.");
  await writing(req, res, `/api/exposed-persons/${req.params.notice}/taken-up`, { by }, { action: "exposed_person_notice_taken_up", details: { notice: req.params.notice } });
});

const ownerBody = z.object({ owner: z.string().trim().min(1).max(100) }).strict();
export const protectionOwnerHandler = asyncHandler(async (req, res) => {
  const read = ownerBody.safeParse(req.body ?? {}), stated_by = nameOf(req);
  if (!read.success || stated_by === null) return malformed(res, "name one person, in at most 100 characters.");
  await writing(req, res, "/api/exposed-persons/owner", { owner: read.data.owner, stated_by }, { action: "protection_owner_named", details: {} });
});

const because = z.string().trim().min(1).max(500);
const policyBody = z.object({ kind: z.enum(ALERT_KINDS), may: z.array(z.enum(ALERT_ACTIONS)).min(1).max(3), seconds: z.number().int().min(0).max(ALERT_SECONDS_MOST), because }).strict();
export const changePolicyHandler = asyncHandler(async (req, res) => {
  const read = policyBody.safeParse(req.body ?? {}), by = nameOf(req);
  if (!read.success || by === null) return malformed(res, "a change is one row, what it may do, for how many seconds at most, and why.");
  await writing(req, res, "/api/alert-policy", { ...read.data, by }, { action: "alert_policy_changed", details: read.data });
});
const wholeTable = (at: "take" | "leave", action: string) => asyncHandler(async (req, res) => {
  const read = z.object({ because }).strict().safeParse(req.body ?? {}), by = nameOf(req);
  if (!read.success || by === null) return malformed(res, "say why, in at most 500 characters.");
  await writing(req, res, `/api/alert-policy/${at}`, { ...read.data, by }, { action, details: read.data });
});
export const takePolicyHandler = wholeTable("take", "alert_policy_taken");
export const leavePolicyHandler = wholeTable("leave", "alert_policy_leaving_asked");
export const agreePolicyHandler = asyncHandler(async (req, res) => {
  const read = z.object({ agrees: z.boolean() }).strict().safeParse(req.body ?? {}), by = nameOf(req);
  if (!/^[1-9][0-9]{0,15}$/.test(req.params.change) || !read.success || by === null) return malformed(res, "say yes or no to one change, by its number.");
  await writing(req, res, `/api/alert-policy/waiting/${req.params.change}`, { ...read.data, by }, { action: "alert_policy_answered", details: { change: req.params.change, ...read.data } });
});

/** One question about what a person handed in. The engine says whether it can be read, and refuses in its own words. */
const asking = (question: "finding" | "repair", what: string, reads: (body: unknown) => object | null, wants: string) => asyncHandler(async (req: Request, res: Response) => {
  const body = reads(req.body);
  if (body === null) return malformed(res, wants);
  let got: engine.OwnListAnswer;
  try {
    got = await engine.ownList(`/api/ask/${question}`, what, body);
  } catch (cause) {
    return notRead(res, cause, what);
  }
  const { status, answer } = got;
  if (status === 401 || status === 403) return say(res, 502, ENGINE_REFUSED_KEY, `The engine refused this console's key for ${what}.`);
  if (status === 404) return say(res, 502, ENGINE_NOT_SERVED, `This engine does not answer ${what} yet.`);
  if (status >= 400 && status < 500) return say(res, 409, ENGINE_REFUSED, `The engine did not take it${typeof answer?.detail === "string" ? `, in its own words: “${answer.detail.slice(0, 500)}”` : ": a part of it is not in the form it reads"}.`);
  // `answer.answer` is null where it was not worked out, and the page says why in the engine's words.
  if (status !== 200 || answer === null || !("answer" in answer)) return say(res, 502, ENGINE_UNREADABLE, `The engine's answer of ${what} could not be read.`);
  res.setHeader("Cache-Control", "no-store");
  res.json({ answer, readAt: new Date().toISOString() });
});
const isObject = (body: unknown): body is Record<string, unknown> => body !== null && typeof body === "object" && !Array.isArray(body);
export const askFindingHandler = asking("finding", "how far a finding went", (body) => (isObject(body) && Array.isArray(body.records) ? body : null), "a finding is one record with its list of records.");
const logs = z.object({ change: z.object({ name: z.string().trim().min(1).max(200), at: z.string().datetime() }).strict(), path: z.string().min(1).max(300), marked_by: z.string().min(2).max(200).optional(), before: z.string().min(1), after: z.string().min(1) }).strict();
export const askRepairHandler = asking("repair", "whether a repair was any good", (body) => {
  const read = logs.safeParse(body ?? {});
  return read.success && Buffer.byteLength(read.data.before) + Buffer.byteLength(read.data.after) <= LOGS_MOST ? read.data : null;
}, `name the change, when it was made and the path, with both logs: at most ${LOGS_MOST.toLocaleString("en-US")} bytes together.`);
