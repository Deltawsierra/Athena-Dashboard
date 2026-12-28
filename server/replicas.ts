/**
 * The dashboard's relay to the replica service (minotaur-backend
 * minotaur_backend/replicas/routes.py): sealed, running copies of sample
 * programs, built to try security products on.
 *
 * What it relays, each to the service's route of the same name:
 *
 *   POST /api/replicas/<id>/stop                                the stop of one copy
 *   GET  /api/replicas, /<id>, /jobs/<id>, /questions, /samples, /map
 *   POST /api/replicas, /form/check, /form/scramble, /<id>/repairs, /<id>/hit
 *   POST /api/replicas/prompt/read, /prompt/plan, /prompt/build, /outside
 *   DELETE /api/replicas/<id>                                   take a copy away
 *   /api/replicas/saved and what is under it                    the saved tests (server/saved-tests.ts)
 *   GET, POST /api/replicas/companies, GET /companies/<id>, POST /companies/<id>/walk
 *   POST /api/replicas/<id>/days, GET /<id>/days/<day>, /<id>/days/<day>/log
 *   GET  /api/replicas/<id>/papers, /<id>/papers/<name>, /yardsticks
 *   POST /api/replicas/<id>/key, /companies/<id>/key            the answer keys
 *
 * and GET /api/replicas/about, answered here: whether a service is set, and what
 * the person who asks may do.
 *
 * THE STOPS go first. Each is authorised from this process's memory (server/auth.ts
 * isStopRequest), passes an engaged kill switch, and leaves at once on a connection of its
 * own, by the address held for the service (server/stop-wire.ts), so it
 * queues behind no read, no build and no name lookup. How many go is not limited. No
 * deadline cuts one: past STOP_ANSWER_MS the page is told that the stop was sent and not
 * answered, and the request is left to go on. Its line in the activity log is written
 * after the answer and never waited on. The stop of ALL of them (`stopAllReplicas`) is one of
 * the stops of the other products: its route, who may press it and how it is sent again stand in
 * server/product-stops.ts.
 *
 * A stop goes with the address and the STOP key, and with nothing else: it needs no other key to
 * be set, and no other key stands in for it. The other four open more than a stop, and go away with
 * these pages; a server that starts with one of them says so.
 *
 * WHO. Everybody who is signed in reads. An administrator of this console, or a person who
 * is an analyst or an administrator in Athena-Backend, builds. The same people stop one copy: only a
 * person this process already knows to be a viewer there is asked about once more, for at
 * most ACCOUNT_REFRESH_MS, before a stop of theirs is refused. Anybody else's goes. An
 * administrator of this console alone opens an answer key.
 *
 * THE ANSWER KEY is given by its own route and by no other: the answers that describe a
 * replica or a job are cut to the fields of the open side before they leave this server, so
 * nothing of the referee's side would pass even if the service sent it.
 *
 * A COMPANY, a walk through it and a day on a copy are jobs of the service: the two stops above end
 * them, by the id of the job, of the company or of the copy, and there is no other stop for them.
 * Of a walk everybody but the referee is given that it was done. Of a day on a copy that is not
 * said to be open, no count leaves this server.
 *
 * PAPERS are passed on byte for byte, as a file to save, and only when they have the digest that the
 * service gives with them. The names are a fixed list. The recorded YARDSTICKS go to an
 * administrator of this console, when the service gives them to its key; to anybody else the
 * answer says nothing but that there are none.
 *
 * THE PROMPT BOX. A person's words, the plan made of them and the weakness it names go to who may
 * build alone, and so does what a model made of the words (a job of the kind ASKED). The words
 * are sent on as they came, are not logged, and go to a model only when the request names what was
 * shown (`send`): the service decides that. A yes to a plan is the digest the browser sends, passed
 * on and never made here. A service without these routes is said to be an older one.
 *
 * WHAT IT REFUSES: an id that is none, an unknown page size, an answer longer than
 * LONGEST_ANSWER or that is no JSON. The service's own refusals are passed on in its words.
 * No address and no key is ever logged or sent to a browser; an answer that held one of the
 * keys has it taken out.
 *
 * WHAT IT DOES NOT DO: it stores no answer, retries nothing and follows no redirect.
 */
import { createHash } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { Express, Request, Response } from "express";

import { ACCOUNT_REFRESH_MS, actor, asyncHandler, requireAdmin, sessionUser } from "./auth";
import { whoAmI } from "./backend-scans";
import * as dnsCache from "./dns-cache";
import { boundedRelayRead, currentReadSignal } from "./read-deadline";
import { registerSavedTestRoutes, withOpenResult } from "./saved-tests";
import { HEADER_SAFE, below, keepHostNamed, plainAddress, sendOnce, type Answered } from "./stop-wire";
import { storage } from "./storage-unified";
import { REPLICAS_NOT_CONFIGURED, REPLICA_ID, type ReplicasAbout } from "@shared/replicas";

export const REPLICA_URL_ENV = "ATHENA_REPLICA_URL";
/** The service holds each key to a role; the header it reads one from is KEY_HEADER. */
export const REPLICA_KEY_ENVS = {
  read: "ATHENA_REPLICA_READ_KEY",
  build: "ATHENA_REPLICA_BUILD_KEY",
  stop: "ATHENA_REPLICA_STOP_KEY",
  referee: "ATHENA_REPLICA_REFEREE_KEY",
  keep: "ATHENA_REPLICA_KEEPER_KEY",
} as const;
type Side = keyof typeof REPLICA_KEY_ENVS;
const KEY_HEADER = "X-Minotaur-Key";

/** The longest answer read: twice the most the service sends. */
export const LONGEST_ANSWER = 1_048_576;
/** How long a build, a check or any other write that is no stop is waited for. */
const WRITE_DEADLINE_MS = 20_000;
/** How long the answer to a stop is waited for. The stop itself is never cut. */
export const replicaTimeouts = { stopAnswerMs: 15_000 };

interface Service { base: URL; keys: Partial<Record<Side, string>> }
let loaded = false;
let service: Service | null = null;

/** Read the address and the keys once. Says which name cannot be used, never what it holds. */
export function loadReplicaService(): void {
  loaded = true;
  service = null;
  const wide = Object.entries(REPLICA_KEY_ENVS).filter(([side, name]) => side !== "stop" && (process.env[name] ?? "").trim() !== "").map(([, name]) => name);
  if (wide.length > 0) {
    console.warn(`[replicas] Still set: ${wide.join(", ")}. Each opens more than a stop, so none has a lasting place in this console: they go away with the ` +
      `replica pages. The stop needs ${REPLICA_URL_ENV} and ${REPLICA_KEY_ENVS.stop} alone.`);
  }
  const address = (process.env[REPLICA_URL_ENV] ?? "").trim();
  if (address === "") return;
  const base = plainAddress(REPLICA_URL_ENV, address);
  if (typeof base === "string") return console.warn(`[replicas] ${base}, so no replica is shown and none can be stopped from here.`);
  const keys: Service["keys"] = {};
  for (const [side, name] of Object.entries(REPLICA_KEY_ENVS) as Array<[Side, string]>) {
    const key = (process.env[name] ?? "").trim();
    if (key === "") continue;
    if (HEADER_SAFE.test(key)) keys[side] = key;
    else console.warn(`[replicas] ${name} holds a character an HTTP header cannot carry, so it is not used.`);
  }
  const { stop, ...more } = keys;
  if (stop === undefined) console.warn(`[replicas] ${REPLICA_KEY_ENVS.stop} is not usable, so NO REPLICA CAN BE STOPPED FROM HERE. No other key stands in for it.`);
  else if (Object.values(more).includes(stop)) console.warn(`[replicas] ${REPLICA_KEY_ENVS.stop} holds the same key as another role's variable: give it a key that can only stop.`);
  service = { base, keys };
  // Looked up now, off the stop's path.
  keepHostNamed(base);
}

/** The service as far as a stop needs it: an address, and whatever keys there are. */
function anyService(): Service | null {
  if (!loaded) loadReplicaService();
  return service;
}

/** The service as the pages need it: with the key that reads. */
function theService(): Service | null {
  const held = anyService();
  return held?.keys.read === undefined ? null : held;
}

/** An answer this relay gives in its own words. */
class NotRelayed extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const olderService = () => new NotRelayed(501, "older_service",
  "The replica service of this console is an older version that does not offer this. Nothing was built or changed.");

const withoutKeys = (text: string, { keys }: Service): string =>
  Object.values(keys).reduce((kept, key) => kept.split(key).join("[a key of this console]"), text);

const agents = {
  "http:": new http.Agent({ keepAlive: false, maxSockets: 16 }),
  "https:": new https.Agent({ keepAlive: false, maxSockets: 16 }),
};

interface Asked { method: "GET" | "POST" | "DELETE"; path: string; body?: unknown; signal?: AbortSignal }

type Answer = Omit<Answered, "cut">;

/** One request with the key of `side`, and the document it was answered with. */
async function ask(from: Service, side: Side, asked: Asked): Promise<{ status: number; document: unknown }> {
  return parsed(from, await askText(from, side, asked));
}
function parsed(from: Service, { status, text }: Answer): { status: number; document: unknown } {
  try {
    return { status, document: JSON.parse(withoutKeys(text, from)) as unknown };
  } catch {
    throw new NotRelayed(502, "answer_unreadable", `The replica service answered ${status} with something that could not be read.`);
  }
}

/** One request with the key of `side`, as it is sent. A stop's goes on a connection of its own. */
function sendWith(from: Service, side: Side, key: string, { method, path, body, signal }: Asked): Promise<Answered> {
  const url = below(from.base, path);
  return sendOnce(url, {
    method,
    headers: { Accept: "application/json", [KEY_HEADER]: key, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    agent: side === "stop" ? false : agents[url.protocol as "http:" | "https:"],
    signal,
    longest: LONGEST_ANSWER,
  });
}

/** One request with the key of `side`, and the whole of its answer as it came. */
function askText(from: Service, side: Side, asked: Asked): Promise<Answer> {
  const key = from.keys[side];
  if (key === undefined) {
    return Promise.reject(new NotRelayed(503, "no_key", `This console has no key for this: ${REPLICA_KEY_ENVS[side]} is not set. Nothing was sent.`));
  }
  const { signal } = asked;
  return sendWith(from, side, key, asked).then(
    ({ cut, ...answer }) => {
      if (cut) throw new NotRelayed(502, "answer_too_large", "The replica service's answer is longer than this console reads: none of it is shown.");
      return answer;
    },
    (cause: unknown) => {
      if (signal?.aborted === true) throw new NotRelayed(504, "service_late", "The replica service did not answer in time.");
      throw new NotRelayed(502, "service_not_reached", `The replica service could not be reached: ${withoutKeys(dnsCache.whyNotConnected(cause), from)}`);
    },
  );
}

const objectOf = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** The refusals that are the service's own answer to what was asked, passed on as they came. */
const PASSED_ON = new Set([400, 403, 404, 409, 413, 429, 503]);

/** The service's document, or its refusal. */
function documentOf({ status, document }: { status: number; document: unknown }): Record<string, unknown> {
  const said = objectOf(document);
  const words = typeof said?.error === "string" ? said.error : null;
  if (status >= 200 && status < 300 && said !== null) return said;
  // A key without the role, or no key it knows: this console's setting, and never the person's sign-in.
  if (status === 401 || (status === 403 && (words === null || words.includes("this requires '")))) {
    throw new NotRelayed(502, "key_refused", "The replica service refused this console's key for this.");
  }
  if (words !== null && PASSED_ON.has(status)) throw new NotRelayed(status, "service_refused", words);
  throw new NotRelayed(502, "service_failed", `The replica service answered ${status}${words === null ? "" : `: ${words}`}`);
}

// ---- the open side ----

/** What a row of the list, or a job, holds for its readers. */
const ROW = ["id", "kind", "replica", "sample", "blind", "state", "why", "by", "asked_at", "began_at", "ended_at", "built_on", "step", "how_far"] as const;
const JOB = [...ROW, "waits_behind", "result"] as const;
/** The service's word for a job that is a model's reading of a person's words, and no build. */
const ASKED = "asked";
const OPEN = [...ROW, "key_opened", "likeness", "accounts", "tasks", "papers", "repairs", "tapes", "last_sheet", "days"] as const;

/** `document` cut to `fields`: whatever else it holds stays here. */
function cutTo(document: unknown, fields: readonly string[]): Record<string, unknown> {
  const held = objectOf(document) ?? {};
  return Object.fromEntries(fields.filter((name) => name in held).map((name) => [name, held[name]]));
}
const rowsOfThe = (value: unknown, fields: readonly string[]) => (Array.isArray(value) ? value.map((one) => cutTo(one, fields)) : []);

/** What everybody may read of a company, of its open side, of a day and of a line of its log. */
const COMPANY = [...ROW, "walks", "key_opened"] as const;
const COMPANY_OPEN = ["company", "blind", "what", "asked", "systems", "talks", "beyond", "accounts", "likeness", "key", "standing", "transfer"] as const;
const DAY = ["day", "replica", "software", "seconds", "people", "defender", "blind", "logs", "why_no_counts", "assumed", "standing", "transfer"] as const;
const LOG_LINE = ["at", "source", "account", "method", "path", "status", "size", "sign_in", "origin", "held"] as const;

/** One day as everybody may read it: its counts only where the service says that the copy is not blind. */
const dayOf = (value: unknown): Record<string, unknown> | null => {
  const held = objectOf(value);
  return held && { ...cutTo(held, DAY), counts: held.blind === false && Array.isArray(held.counts) ? held.counts : null };
};
/** A job as everybody may read it. Of a walk its result says that it was done, and no more. */
const jobOf = (value: unknown): Record<string, unknown> => {
  const job = cutTo(value, JOB);
  if (job.kind === "walk") return { ...job, result: objectOf(job.result) && cutTo(job.result, ["walked", "says"]) };
  if (job.kind === "day") return { ...job, result: dayOf(job.result) };
  return job.kind === "company" ? { ...job, result: null } : job;
};

// ---- who may ----

/** The role Athena-Backend last gave a person of this console, by their account here. */
const roles = new Map<string, string | null>();

async function roleOf(id: string): Promise<string | null> {
  const { role } = await whoAmI();
  roles.set(id, role);
  return role;
}

const BUILDERS = new Set<string | null>(["analyst", "admin"]);

/** Why the person who asks may not build; null when they may. */
async function whyNotBuild(req: Request): Promise<string | null> {
  const me = req.currentUser;
  if (me?.role === "admin") return null;
  const needs = "Building takes an administrator of this console, or an analyst in Athena-Backend.";
  if (!me) return needs;
  try {
    const role = await roleOf(me.id);
    return BUILDERS.has(role) ? null : `${needs} Your role there is ${role ?? "none this console reads"}.`;
  } catch {
    return `${needs} Your role there could not be read.`;
  }
}

/** Whether a stop goes: always, but for a person known to be a viewer who is one still. */
async function mayStop(req: Request): Promise<boolean> {
  const me = sessionUser(req) ?? req.apiKeyHolder ?? req.currentUser ?? null;
  if (me === null || me.role === "admin" || roles.get(me.id) !== "viewer") return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    roleOf(me.id).catch(() => undefined),
    new Promise((done) => { timer = setTimeout(done, ACCOUNT_REFRESH_MS); }),
  ]);
  clearTimeout(timer);
  return roles.get(me.id) !== "viewer";
}

// ---- the routes ----

const refuse = (res: Response, cause: unknown): void => {
  if (!(cause instanceof NotRelayed)) throw cause;
  if (!res.headersSent && !res.destroyed) res.status(cause.status).json({ error: cause.message, code: cause.code });
};

function noted(req: Request, action: string, id: string | null, details: Record<string, unknown>): Promise<unknown> {
  return storage.createActivityLog({ action, entityType: "replica", entityId: id, details, ...actor(req) })
    .catch((cause: unknown) => console.warn(`[replicas] the activity line of ${action} was not kept: ${cause instanceof Error ? cause.message : String(cause)}`));
}

const nameOf = (req: Request): string => {
  if (!REPLICA_ID.test(req.params.id)) throw new NotRelayed(404, "no_such_replica", "There is no replica of that name.");
  return req.params.id;
};

const dayIn = (req: Request): string => {
  if (!REPLICA_ID.test(req.params.day)) throw new NotRelayed(404, "no_such_day", "There is no day of that name.");
  return req.params.day;
};

type Plan = (req: Request, from: Service) => Promise<unknown>;

/** A route's handler: the service set, then `plan`'s document, or why not. */
const answered = (plan: Plan, status = 200, held = theService) => asyncHandler(async (req, res) => {
  try {
    const from = held();
    if (from === null) throw new NotRelayed(503, "not_configured", REPLICAS_NOT_CONFIGURED);
    const document = await plan(req, from);
    if (!res.headersSent && !res.destroyed) res.status(status).json(document);
  } catch (cause) {
    refuse(res, cause);
  }
});

const read = async (from: Service, path: string, side: Side = "read") =>
  documentOf(await ask(from, side, { method: "GET", path, signal: currentReadSignal() }));

/** The service's words for an id it has not: every other 404 is an address that it does not know. */
const NO_SUCH = "no replica or job of that id";
/** A read of a route that came later. `fixed`: the address names no copy, so an older service takes its last word for one. */
const readLater = async (from: Service, path: string, fixed = false) => {
  const answer = await ask(from, "read", { method: "GET", path, signal: currentReadSignal() });
  if (answer.status === 405 || (answer.status === 404 && (fixed || objectOf(answer.document)?.error !== NO_SUCH))) throw olderService();
  return documentOf(answer);
};

/** A write that is no stop: by somebody who may build, within its deadline. */
interface Write {
  then?: (document: Record<string, unknown>, req: Request) => unknown;
  status?: number;
  method?: "POST" | "DELETE";
  /** The answers of an older service, which has no such route. */
  older?: readonly number[];
}
const write = (path: (req: Request) => string, { then = (d) => d, status = 200, method = "POST", older = [] }: Write = {}) =>
  answered(async (req, from) => {
    const where = path(req);
    const why = await whyNotBuild(req);
    if (why !== null) throw new NotRelayed(403, "may_not_build", `${why} Nothing was sent.`);
    const body = method === "DELETE" ? undefined : objectOf(req.body) ?? {};
    const answer = await ask(from, "build", { method, path: where, body, signal: AbortSignal.timeout(WRITE_DEADLINE_MS) });
    if (older.includes(answer.status) && objectOf(answer.document)?.error !== NO_SUCH) throw olderService();
    return then(documentOf(answer), req);
  }, status);
/** A route that came later answers 404 on an older service, or 405 where its address is known for a read. */
const LATER = [404, 405] as const;

/** The build that was asked for, once who pressed for it is written down. */
const askedFor = async (job: Record<string, unknown>, req: Request) => {
  // The weakness is not written down here: of a blind copy nobody but the referee reads it.
  await noted(req, "replica_asked_for", typeof job.id === "string" ? job.id : null, { sample: job.sample, blind: job.blind, by: req.currentUser?.username });
  return jobOf(job);
};
/** The day or the walk that was asked for on what `:id` names, its job written down so that the page finds it again. */
const begunOn = (action: string) => async (job: Record<string, unknown>, req: Request) => {
  await noted(req, action, nameOf(req), { job: job.id });
  return jobOf(job);
};

/** The files the service makes of a copy. */
const PAPERS: Record<string, string> = {
  "papers.txt": "text/plain", "papers.json": "application/json", "proof-pack.md": "text/markdown", "proof-pack.json": "application/json", "ended.json": "application/json",
};
/** `?for=`: for whom the proof pack is narrowed. */
const narrowed = (req: Request): string => {
  const reader = req.query.for;
  if (reader === undefined) return "";
  if (typeof reader !== "string" || !/^[a-z-]{1,40}$/.test(reader)) throw new NotRelayed(400, "no_such_reader", "There is no proof pack for that reader.");
  return `?for=${reader}`;
};

/** A stop: sent at once, its answer waited for at most `stopAnswerMs`, and never cut. */
const stop = (path: (req: Request) => string, action: string) => answered(async (req, from) => {
  const where = path(req);
  if (!(await mayStop(req))) throw new NotRelayed(403, "may_not_stop", "Your role in Athena-Backend is viewer, which stops no replica. Nothing was sent.");
  const sent = ask(from, "stop", { method: "POST", path: where });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NotRelayed(504, "stop_unanswered",
      "The stop was sent, and the replica service has not answered it yet. Whether it took is not known: press Stop again, or read the list.")), replicaTimeouts.stopAnswerMs);
  });
  sent.catch(() => undefined);
  try {
    const said = documentOf(await Promise.race([sent, late]));
    void noted(req, action, req.params.id ?? null, { count: Array.isArray(said.jobs) ? said.jobs.length : null });
    return { ...cutTo(said, ["id", "count"]), jobs: Array.isArray(said.jobs) ? said.jobs.map(jobOf) : [] };
  } finally {
    clearTimeout(timer);
  }
}, 200, anyService);

/** Why the stop of all replicas cannot be sent from here; null when it can. */
export function whyNoReplicaStop(): string | null {
  const from = anyService();
  if (from === null) return `${REPLICA_URL_ENV} is not set, or is no address`;
  return from.keys.stop === undefined ? `${REPLICA_KEY_ENVS.stop} is not set, or cannot be used` : null;
}

/**
 * Send the stop of all replicas, once: the service's status, and how many jobs it stopped where it says so. A key that can
 * only stop is told the count alone; to another the jobs are named. Rejects with the cause when no whole answer came.
 */
export async function stopAllReplicas(signal?: AbortSignal): Promise<{ status: number; count: number | null }> {
  const from = anyService();
  if (from?.keys.stop === undefined) throw new Error("no address and key to stop with are set here");
  const { status, text } = await sendWith(from, "stop", from.keys.stop, { method: "POST", path: "/replicas/stop-all", signal });
  let said: Record<string, unknown> | null = null;
  try {
    said = objectOf(JSON.parse(text));
  } catch {
    // Its status is said without it.
  }
  const counted = typeof said?.count === "number" && Number.isInteger(said.count) && said.count >= 0 ? said.count : null;
  return { status, count: counted ?? (Array.isArray(said?.jobs) ? said.jobs.length : null) };
}

/** What this console's own activity log says of the newest `action` on `id`: the service knows this console's key alone. */
async function lastNoted(id: unknown, action: string, detail: string): Promise<string | null> {
  if (typeof id !== "string") return null;
  const lines = await storage.getActivityLogsByEntity("replica", id).catch(() => []);
  const said = objectOf(lines.find((line) => line.action === action)?.details)?.[detail];
  return typeof said === "string" ? said : null;
}
/** The row with one thing out of the activity log, or null there when it does not say within ACCOUNT_REFRESH_MS. */
const withNoted = async (row: Record<string, unknown>, name: string, id: unknown, action: string, detail: string) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), ACCOUNT_REFRESH_MS); });
  const said = await Promise.race([lastNoted(id, action, detail), late]);
  clearTimeout(timer);
  return { ...row, [name]: said };
};
/** The row with who pressed Build. */
const withPerson = (row: Record<string, unknown>) => withNoted(row, "pressed_by", row.replica, "replica_asked_for", "by");
/** Why the referee's side is opened, as the service takes it. */
const reasonIn = (req: Request): string => {
  const why = objectOf(req.body)?.why;
  if (typeof why !== "string" || why.trim() === "" || why.length > 500) {
    throw new NotRelayed(400, "reason_needed", "Say in 1 to 500 characters why the answer key is opened. Nothing was opened.");
  }
  return why.trim();
};

/** Every route of the replicas, in one place (server/routes.ts mounts it behind the `/api` guards). */
export function registerReplicaRoutes(app: Express): void {
  if (!loaded) loadReplicaService();

  // The stop, before everything else. That of all of them is mounted before this (server/product-stops.ts).
  app.post("/api/replicas/:id/stop", stop((req) => `/replicas/${nameOf(req)}/stop`, "replica_stopped"));

  app.use("/api/replicas", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  app.use("/api/replicas", boundedRelayRead({ who: "The replica service", what: "this read" }));

  registerSavedTestRoutes<Service>(app, {
    answered, ask, documentOf, whyNotBuild, noted, mayKeep: ({ keys }) => keys.keep !== undefined, refusal: (...said) => new NotRelayed(...said),
  });

  app.get("/api/replicas/about", asyncHandler(async (req, res) => {
    const configured = theService() !== null;
    const why = configured ? await whyNotBuild(req) : null;
    const about: ReplicasAbout = {
      configured,
      person: req.currentUser?.id ?? null,
      mayBuild: configured && why === null,
      whyNotBuild: why,
      mayOpenKeys: configured && req.currentUser?.role === "admin",
    };
    res.json(about);
  }));
  app.get("/api/replicas/questions", answered((_req, from) => read(from, "/replicas/questions")));
  // The weaknesses are named to the building key alone, and so to who may build alone.
  app.get("/api/replicas/samples", answered(async (req, from) =>
    read(from, "/replicas/samples", from.keys.build !== undefined && (await whyNotBuild(req)) === null ? "build" : "read")));
  app.get("/api/replicas/map", answered((_req, from) => read(from, "/replicas/map")));
  app.get("/api/replicas/jobs/:id", answered(async (req, from) => {
    const job = withOpenResult(jobOf(await read(from, `/replicas/jobs/${nameOf(req)}`)));
    // What a model read in a person's words can name a weakness: for who may build alone, as the words are.
    return job.kind === ASKED && (await whyNotBuild(req)) !== null ? { ...job, result: null } : job;
  }));
  app.get("/api/replicas", answered(async (_req, from) => {
    const said = await read(from, "/replicas?limit=100");
    return { count: said.count, there_are: said.there_are, replicas: await Promise.all(rowsOfThe(said.replicas, ROW).map(withPerson)) };
  }));

  // A company of three connected systems: what is open of it, and a walk through it.
  app.get("/api/replicas/companies", answered(async (_req, from) => {
    const said = await readLater(from, "/replicas/companies?limit=50", true);
    return { count: said.count, there_are: said.there_are, companies: rowsOfThe(said.companies, [...ROW, "company"]) };
  }));
  app.get("/api/replicas/companies/:id", answered(async (req, from) => {
    const said = await readLater(from, `/replicas/companies/${nameOf(req)}`);
    const row = { ...cutTo(said, COMPANY), open: objectOf(said.open) && cutTo(said.open, COMPANY_OPEN) };
    return withNoted(row, "last_walk", nameOf(req), "replica_walk_asked_for", "job");
  }));
  app.post("/api/replicas/companies", write(() => "/replicas/companies", { older: LATER, then: askedFor, status: 202 }));
  app.post("/api/replicas/companies/:id/walk", write((req) => `/replicas/companies/${nameOf(req)}/walk`, { older: LATER, then: begunOn("replica_walk_asked_for"), status: 202 }));

  // The recorded yardsticks are for the house's own eyes: for an administrator of this console
  // alone. For who is given none, nothing but that, and the service is not asked.
  app.get("/api/replicas/yardsticks", answered(async (req, from) => {
    if (req.currentUser?.role !== "admin") return { results: null };
    const said = await readLater(from, "/replicas/yardsticks", true);
    return Array.isArray(said.results) ? cutTo(said, ["tests", "results", "not_read"]) : { results: null };
  }));

  app.get("/api/replicas/:id", answered(async (req, from) => {
    const said = cutTo(await read(from, `/replicas/${nameOf(req)}`), OPEN);
    if (Array.isArray(said.days)) said.days = said.days.map(dayOf);
    return withNoted(await withPerson(said), "last_day", nameOf(req), "replica_day_asked_for", "job");
  }));

  // A day on a copy.
  app.post("/api/replicas/:id/days", write((req) => `/replicas/${nameOf(req)}/days`, { older: LATER, then: begunOn("replica_day_asked_for"), status: 202 }));
  app.get("/api/replicas/:id/days/:day", answered(async (req, from) => {
    const said = await readLater(from, `/replicas/${nameOf(req)}/days/${dayIn(req)}`);
    return { id: said.id, job: objectOf(said.job) && cutTo(said.job, ROW), day: dayOf(said.day) };
  }));
  app.get("/api/replicas/:id/days/:day/log", answered(async (req, from) => {
    const { run, after = "0" } = req.query;
    if (typeof run !== "string" || !/^(nobody|people|defender|both)$/.test(run) || typeof after !== "string" || !/^[0-9]{1,9}$/.test(after)) {
      throw new NotRelayed(400, "no_such_page", "There is no such page of the log.");
    }
    const said = await readLater(from, `/replicas/${nameOf(req)}/days/${dayIn(req)}/log?run=${run}&after=${after}&limit=50`);
    return { ...cutTo(said, ["run", "after", "next"]), lines: rowsOfThe(said.lines, LOG_LINE) };
  }));

  // The papers, each as the bytes the service made.
  app.get("/api/replicas/:id/papers", answered(async (req, from) => {
    const said = await readLater(from, `/replicas/${nameOf(req)}/papers${narrowed(req)}`);
    return { ...cutTo(said, ["replica", "readers", "read_first"]), papers: rowsOfThe(said.papers, ["name", "bytes", "digest"]).filter((one) => Object.hasOwn(PAPERS, String(one.name))) };
  }));
  app.get("/api/replicas/:id/papers/:paper", asyncHandler(async (req, res) => {
    try {
      const from = theService();
      if (from === null) throw new NotRelayed(503, "not_configured", REPLICAS_NOT_CONFIGURED);
      const id = nameOf(req);
      const paper = req.params.paper;
      if (!Object.hasOwn(PAPERS, paper)) throw new NotRelayed(404, "no_such_paper", "There is no paper of that name.");
      const answer = await askText(from, "read", { method: "GET", path: `/replicas/${id}/papers/${paper}${narrowed(req)}`, signal: currentReadSignal() });
      if (answer.status !== 200) {
        documentOf(parsed(from, answer));
        throw new NotRelayed(502, "service_failed", `The replica service answered ${answer.status}.`);
      }
      const digest = `sha256:${createHash("sha256").update(answer.text).digest("hex")}`;
      if (digest !== answer.headers["x-content-digest"] || withoutKeys(answer.text, from) !== answer.text) {
        throw new NotRelayed(502, "paper_changed", "The paper did not arrive as the replica service made it, so it is not passed on.");
      }
      if (res.headersSent || res.destroyed) return;
      res.setHeader("Content-Type", `${PAPERS[paper]}; charset=utf-8`);
      res.setHeader("Content-Disposition", `attachment; filename="replica-${id.slice(0, 8)}-${paper}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Content-Digest", digest);
      res.send(answer.text);
    } catch (cause) {
      refuse(res, cause);
    }
  }));

  app.post("/api/replicas/form/check", write(() => "/replicas/form/check"));
  app.post("/api/replicas/form/scramble", write(() => "/replicas/form/scramble"));
  app.post("/api/replicas", write(() => "/replicas", { then: askedFor, status: 202 }));

  // The prompt box: words, the plan, and the yes to exactly that plan.
  app.post("/api/replicas/prompt/read", write(() => "/replicas/prompt/read", {
    older: LATER,
    then: async (said, req) => {
      if (said.kind !== ASKED) return said;
      // The words went to a model. That they did is written down, and never the words.
      await noted(req, "replica_words_sent_to_a_model", typeof said.id === "string" ? said.id : null, { by: req.currentUser?.username });
      return cutTo(said, JOB);
    },
  }));
  app.post("/api/replicas/prompt/plan", write(() => "/replicas/prompt/plan", { older: LATER }));
  app.post("/api/replicas/prompt/build", write(() => "/replicas/prompt/build", { older: LATER, then: askedFor, status: 202 }));
  app.post("/api/replicas/outside", write(() => "/replicas/outside", { older: LATER }));

  app.delete("/api/replicas/:id", write((req) => `/replicas/${nameOf(req)}`, {
    method: "DELETE",
    older: [405],
    then: async (said, req) => {
      await noted(req, "replica_taken_away", nameOf(req), { deleted: said.deleted });
      return cutTo(said, ["replica", "deleted", "last_sheet"]);
    },
  }));
  app.post("/api/replicas/:id/repairs", write((req) => `/replicas/${nameOf(req)}/repairs`, { then: jobOf }));
  app.post("/api/replicas/:id/hit", write((req) => `/replicas/${nameOf(req)}/hit`));

  // The referee's side, and the only two routes to it.
  app.post("/api/replicas/:id/key", requireAdmin, answered(async (req, from) => {
    const name = nameOf(req);
    const why = reasonIn(req);
    const opened = documentOf(await ask(from, "referee", { method: "POST", path: `/replicas/${name}/key`, body: { why }, signal: AbortSignal.timeout(WRITE_DEADLINE_MS) }));
    await noted(req, "replica_key_opened", name, { why });
    return opened;
  }));
  app.post("/api/replicas/companies/:id/key", requireAdmin, answered(async (req, from) => {
    const name = nameOf(req);
    const why = reasonIn(req);
    const opened = documentOf(await ask(from, "referee", { method: "POST", path: `/replicas/companies/${name}/key`, body: { why }, signal: AbortSignal.timeout(WRITE_DEADLINE_MS) }));
    await noted(req, "replica_company_key_opened", name, { why });
    return opened;
  }));
}

/** Test seam: read the environment again. */
export function _resetForTests(): void {
  loaded = false;
  service = null;
  roles.clear();
}
