/**
 * What this console reads of the action gate (Achilles): the approvals a stop cancelled, for
 * their approvers to sign again, and the records of the stop exercises it keeps.
 *
 *   GET <gate>/action-gate/reapprovals   (achilles/reapprovals.py)
 *   GET <gate>/stop-exercises            (achilles/stop_exercise.py)
 *   GET <gate>/stop-exercises/<id>
 *
 * Straight from the gate, not through Athena-Backend: the backend never calls the gate,
 * and its views would hold a thread a pause may need while a slow gate answered. Here a
 * hung gate holds one socket, for five seconds.
 *
 * NEVER ON A STOP'S PATH. No file a stop goes through imports this one, and nothing a
 * stop waits for is shared with it: it has a connection of its own and never more than
 * one, it is cut at DEADLINE_MS in all, and a press made while the same read is open is
 * given that read's answer. The gate's name is looked up through server/dns-cache.ts `prime`,
 * which runs one lookup of a name at a time, so a resolver that hangs holds one thread
 * of the pool however often the list is asked for. Nothing here polls, retries, queues,
 * stores or writes.
 *
 * THE KEY. ATHENA_ACTION_GATE_REVIEW_KEY is a key of the gate's `reviewer` role, which
 * reaches these, what else an approver reads, and a stop exercise's own writes: this console
 * sends none of those. A key with no role reaches the gate's decide and dispatch too: the
 * console is not to be given one. Read once at start with the gate's address, it is
 * never logged, never put in an answer and never sent to a browser; a redirect is not
 * followed, so it is presented to the configured gate and nowhere else.
 */
import http from "node:http";
import https from "node:https";
import type { Request, Response } from "express";

import { bodyOfMessage } from "./answer-body";
import { asyncHandler } from "./auth";
import * as dnsCache from "./dns-cache";
import { withoutTrailingSlashes } from "@shared/trim";
import { rowsOf, withUnreadable, type UnreadableRows } from "@shared/unreadable-rows";
import {
  GATE_NOT_CONFIGURED, GATE_NOT_SERVED, GATE_LATE, GATE_NO_ANSWER, GATE_REFUSED_KEY, GATE_TOO_LONG, GATE_UNREADABLE, type Reapproval, type Reapprovals,
} from "@shared/reapprovals";
import { EXERCISE_ID, GATE_NO_SUCH_EXERCISE } from "@shared/stop-exercises";

export const GATE_URL_ENV = "ATHENA_ACTION_GATE_URL";
export const GATE_KEY_ENV = "ATHENA_ACTION_GATE_REVIEW_KEY";

/** The whole read: the name, the connection, the headers and the body. */
export const DEADLINE_MS = 5_000;
/** The longest answer read. */
export const LONGEST_ANSWER = 1_048_576;

/** What an HTTP header value can carry: printable ASCII. */
const HEADER_SAFE = /^[\x21-\x7e]+$/;

interface Gate { at: (path: string) => URL; key: string }
let loaded = false;
let gate: Gate | null = null;

/** Read the gate's address and key from the environment, once, at start. Says what is wrong with one that cannot be used, never what the key is. */
export function loadActionGate(): void {
  loaded = true;
  gate = null;
  const address = (process.env[GATE_URL_ENV] ?? "").trim();
  const key = (process.env[GATE_KEY_ENV] ?? "").trim();
  if (address === "" && key === "") return;
  const unused = (why: string) => console.warn(`[action gate] ${why}, so neither the approvals a stop cancelled nor its exercises are read.`);
  if (address === "") return unused(`${GATE_KEY_ENV} is set and ${GATE_URL_ENV} is not`);
  if (key === "") return unused(`${GATE_URL_ENV} is set and ${GATE_KEY_ENV} is not`);
  if (!HEADER_SAFE.test(key)) return unused(`${GATE_KEY_ENV} holds a character an HTTP header cannot carry`);
  let base: URL;
  try {
    base = new URL(address);
  } catch {
    return unused(`${GATE_URL_ENV} is not an address`);
  }
  if ((base.protocol !== "http:" && base.protocol !== "https:") || base.username !== "" || base.password !== "") {
    return unused(`${GATE_URL_ENV} is not a plain http or https address`);
  }
  gate = { at: (path) => new URL(`${withoutTrailingSlashes(base.pathname)}${path}`, base.origin), key };
}

/** Why the list is not in hand: this console's code for it, the status it answers, and its words. */
class GateListNotRead extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message); }
}

const agents = {
  "http:": new http.Agent({ keepAlive: false, maxSockets: 1 }),
  "https:": new https.Agent({ keepAlive: false, maxSockets: 1 }),
};

/** The lookup of the gate's name under way: `prime` answers a second caller at once, so the one lookup is waited on here. */
let naming: Promise<void> | null = null;

/** The gate's answer, whole, within the deadline and the bound: its status and its body. */
async function answerOf(list: URL, key: string): Promise<{ status: number; body: string }> {
  const noAnswer = (why: string) => new GateListNotRead(GATE_NO_ANSWER, 504, why);
  const cut = AbortSignal.timeout(DEADLINE_MS);
  const late = new Promise<never>((_, reject) => {
    cut.addEventListener("abort", () => reject(new GateListNotRead(GATE_LATE, 504, `The gate did not answer in ${DEADLINE_MS / 1000} s: read it again.`)), { once: true });
  });
  // One of the two is always left unread.
  late.catch(() => {});
  const read = async () => {
    naming ??= dnsCache.prime(list.hostname.replace(/^\[|\]$/g, "")).finally(() => { naming = null; });
    await naming;
    if (cut.aborted) return late;
    return new Promise<{ status: number; body: string }>((resolve, reject) => {
      const client = list.protocol === "https:" ? https : http;
      const request = client.request(list, {
        method: "GET", headers: { Accept: "application/json", "X-API-Key": key }, agent: agents[list.protocol as "http:" | "https:"], lookup: dnsCache.lookup, signal: cut,
      }, (response) => {
        bodyOfMessage(response, () => { request.destroy(); }, LONGEST_ANSWER).then(
          (got) => (got.cut ? reject(new GateListNotRead(GATE_TOO_LONG, 502, "The gate's answer is longer than this console reads."))
            : resolve({ status: response.statusCode ?? 0, body: got.text })),
          (cause) => reject(noAnswer(`The gate's answer stopped before its end: ${dnsCache.whyNotConnected(cause)}`)),
        );
      });
      request.on("error", (cause) => reject(noAnswer(`The gate could not be reached: ${dnsCache.whyNotConnected(cause)}`)));
      request.end();
    });
  };
  const reading = read();
  reading.catch(() => {});
  return Promise.race([reading, late]);
}

// ---- reading the wire ----

const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const flag = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
/** The gate's instants are seconds since 1970; ISO text here, or null for one that is not an instant. */
function instant(v: unknown): string | null {
  const at = typeof v === "number" ? new Date(v * 1000) : null;
  return at === null || Number.isNaN(at.getTime()) ? null : at.toISOString();
}

function entryOf(row: Record<string, unknown>): Reapproval {
  const unread: string[] = [];
  /** A field read by `as`; one served as something else is named, and null: not said to be absent. */
  const field = <T>(name: string, value: unknown, as: (v: unknown) => T | null): T | null => {
    const read = as(value);
    if (read === null && value !== null && value !== undefined && value !== "") unread.push(name);
    return read;
  };
  const granted = object(row.granted_for);
  const tool = field("tool", row.tool, object);
  if (granted === null && row.granted_for !== null && row.granted_for !== undefined) unread.push("grantedFor");
  const entry: Reapproval = {
    approval: field("approval", row.approval, text),
    step: field("step", row.step, text),
    approver: field("approver", row.approver, text),
    tool: tool === null ? null : { kind: field("tool.kind", tool.kind, text), identifier: field("tool.identifier", tool.identifier, text) },
    effectClass: field("effectClass", row.effect_class, text),
    grantedFor: {
      action: field("grantedFor.action", granted?.action, text),
      resource: field("grantedFor.resource", granted?.resource, text),
      destination: field("grantedFor.destination", granted?.destination, text),
    },
    issuedAt: field("issuedAt", row.issued_at, instant),
    expiresAt: field("expiresAt", row.expires_at, instant),
    singleUse: field("singleUse", row.single_use, flag),
    status: field("status", row.status, text),
  };
  return unread.length > 0 ? { ...entry, unreadableFields: unread } : entry;
}

/** The gate's list in the console's shape. An answer that is not one is unreadable, never an empty list. */
export function reapprovalsOf(raw: unknown, readAt: string): Reapprovals {
  const said = object(raw);
  if (said === null || said.entries === undefined || said.entries === null) {
    throw new GateListNotRead(GATE_UNREADABLE, 502, "The gate's answer could not be read as its list.");
  }
  const unreadable: UnreadableRows = {};
  const entries = rowsOf(said.entries, unreadable, "entries").map(entryOf);
  const rows = said.rows_unreadable;
  return {
    entries,
    total: count(said.total),
    returned: count(said.returned),
    truncated: flag(said.truncated),
    notKnown: count(said.not_known),
    rowsKept: text(said.rows_kept),
    // Anything there but null says the rows were not read, even where its words cannot be.
    rowsUnreadable: rows === null || rows === undefined ? null : text(rows) ?? "the gate did not say why in words that can be read",
    readAt,
    ...withUnreadable(unreadable),
  };
}

/** The gate's JSON at `path`. `absent`: what a 404 says of it. */
async function readJson(from: Gate, path: string, absent: () => GateListNotRead): Promise<unknown> {
  const { status, body } = await answerOf(from.at(path), from.key);
  if (status === 401 || status === 403) throw new GateListNotRead(GATE_REFUSED_KEY, 502, "The gate refused this console's key.");
  if (status === 404) throw absent();
  if (status !== 200) throw new GateListNotRead(GATE_UNREADABLE, 502, `The gate answered ${status}, which is not its list.`);
  try {
    // A gate that sends the key back, in whatever field, does not have it passed on.
    return JSON.parse(body.split(from.key).join("[this console's key]"));
  } catch {
    throw new GateListNotRead(GATE_UNREADABLE, 502, "The gate's answer could not be read as its list.");
  }
}

/** The reads under way, each given to every press for the same one made while it is. */
const open = new Map<string, Promise<unknown>>();

function shared<T>(path: string, read: (from: Gate) => Promise<T>): Promise<T> {
  if (!loaded) loadActionGate();
  const from = gate;
  if (from === null) return Promise.reject(new GateListNotRead(GATE_NOT_CONFIGURED, 503, "No action gate is set for this console, so this list cannot be read."));
  const under = open.get(path);
  if (under !== undefined) return under as Promise<T>;
  const reading: Promise<T> = read(from).finally(() => { if (open.get(path) === reading) open.delete(path); });
  open.set(path, reading);
  return reading;
}

const notServed = () => new GateListNotRead(GATE_NOT_SERVED, 502, "This gate does not serve the list.");

export function reapprovals(): Promise<Reapprovals> {
  const path = "/action-gate/reapprovals";
  return shared(path, async (from) => reapprovalsOf(await readJson(from, path, notServed), new Date().toISOString()));
}

/** The records of the stop exercises, as the gate lists them, and when they were read. */
export interface GateRead { answer: Record<string, unknown>; readAt: string }
async function objectAt(from: Gate, path: string, holds: string, absent: () => GateListNotRead): Promise<GateRead> {
  const answer = object(await readJson(from, path, absent));
  if (answer === null || answer[holds] === undefined || answer[holds] === null) throw new GateListNotRead(GATE_UNREADABLE, 502, "The gate's answer could not be read as its list.");
  return { answer, readAt: new Date().toISOString() };
}
export function stopExercises(): Promise<GateRead> {
  const path = "/stop-exercises";
  return shared(path, (from) => objectAt(from, path, "exercises", notServed));
}
/** One record, whole, by an id in the gate's form. */
export function stopExercise(id: string): Promise<GateRead> {
  const path = `/stop-exercises/${id}`;
  return shared(path, (from) => objectAt(from, path, "exercise", () => new GateListNotRead(GATE_NO_SUCH_EXERCISE, 404, "The gate has no such exercise.")));
}

async function answerWith(res: Response, read: () => Promise<unknown>): Promise<void> {
  try {
    res.json(await read());
  } catch (cause) {
    if (!(cause instanceof GateListNotRead)) throw cause;
    // The reason is this file's own words, never the gate's body: it may hold what was sent to it.
    res.status(cause.status).json({ error: cause.message, code: cause.code });
  }
}

/** GET /api/action-gate/reapprovals, for an administrator (server/routes.ts requireAdmin). */
export const reapprovalsHandler = asyncHandler((_req: Request, res: Response) => answerWith(res, reapprovals));
/** GET /api/action-gate/stop-exercises and one of them, for an administrator too. */
export const stopExercisesHandler = asyncHandler((_req: Request, res: Response) => answerWith(res, stopExercises));
export const stopExerciseHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!EXERCISE_ID.test(req.params.exercise)) return void res.status(400).json({ error: "An exercise is named by its id: 32 of 0-9 and a-f.", code: "refused_here" });
  await answerWith(res, () => stopExercise(req.params.exercise));
});

/** Test seam: read the environment again. */
export function _resetForTests(): void {
  loaded = false;
  gate = null;
  open.clear();
  naming = null;
}
