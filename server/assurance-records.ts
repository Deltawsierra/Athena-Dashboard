/**
 * The dashboard's read-through to Athena-Backend's assurance records (athena-backend
 * assurance/records/api.py): what a deployment's runs measured, and the lists fixed
 * before they are answered.
 *
 *   GET /api/assurance/deployments/<d>/measured-runs[?family=&offset=]
 *       -> GET .../deployments/<d>/measured-runs/   the runs, the newest first, 20 a page,
 *          each with the metric set its counts make (mythos.metric-set/v1)
 *   GET .../deployments/<d>/fixed-lists[?purpose=&offset=]
 *       -> GET .../fixed-lists/   the lists, each version by itself, the newest first; the
 *          words a list is made from, and that they are not set where they are not
 *   GET .../deployments/<d>/fixed-lists/<l>/answers[?offset=]
 *       -> GET .../fixed-lists/<l>/answers/   one version, read against its answers and runs
 *   POST .../deployments/<d>/acceptance-criteria             {key, items, supersedes}
 *       -> POST .../fixed-lists/   criteria, or a new version of them
 *   POST .../deployments/<d>/fixed-lists/<l>/agreement       {criteria: <digest>}
 *       -> POST .../fixed-lists/<l>/answers/   another administrator's agreement to one version
 *   GET /api/assurance/deployments/<d>/outcome-measures[?from=&to=]
 *       -> GET .../deployments/<d>/outcome-measures/   time to find, time to answer and wrong
 *          alarms, each with its count, and "not known" where nothing was measured
 *   GET /api/assurance/deployments/<d>/watched
 *       -> GET .../deployments/<d>/watched/   until when each kind of record about it arrived
 *   GET /api/assurance/deployments/<d>/outside-reports[?offset=]
 *   GET /api/assurance/deployments/<d>/outside-reports/<report>[?standing=&claim=&offset=]
 *       -> the same paths there: what tools the customer already uses reported, and one
 *          report's lines, each with what our own tests have to say of it
 *
 * READ AS SERVED. An answer goes to the browser as the backend's bytes, by the economics
 * views' relay (server/economics.ts `relayWhole`): 200 and the whole of its JSON, or none of
 * it, as the signed-in person, uncached, its refusals said. This server makes no figure of a run, adds up
 * nothing and reads none of it; the page reads it (client/src/lib/assuranceRecords.ts).
 *
 * TWO WRITES, each an administrator's, sent once and as the person. The criteria are checked
 * here as the backend checks them (shared/acceptance-criteria.ts), and it decides: who wrote
 * them may not agree to them, and a later version is the one to agree to. A refusal is said by
 * its code alone, and an answer that does not come is "not known", never "refused".
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read is under the
 * read deadline laid on every `/api/assurance` read (server/routes.ts), holds no lock and
 * takes nothing a stop needs. The records people act on (server/deployment-records.ts) go
 * through this file's reads and its one way to write. No file a stop goes through imports this one
 * (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { REFUSAL_CODE } from "@shared/scope-declaration";
import { AGREED_HERE, CRITERIA_MOST, RECORD_DIGEST, RECORD_NAME, criteriaProblem, sentCriterion, type Criterion } from "@shared/acceptance-criteria";
import { bodyOf } from "./answer-body";
import { refusalCode } from "./assurance";
import { actor, asyncHandler } from "./auth";
import { ControlPlaneSignInRequired, ControlPlaneUnanswered, ControlPlaneUnavailable, body as quoted, call } from "./control-plane";
import { Refused, relayWhole } from "./economics";
import { storage } from "./storage-unified";

/** A deployment's id as the backend's route takes one: a uuid, lowercase. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The name of a question, a figure or a ready scenario, as the economics of the backend give one. */
export const NAME_OF_A_FIGURE = /^[a-z0-9][a-z0-9_.-]{0,99}$/;
/** What a fixed list is for (athena-backend fixed_lists.py PURPOSES), as far as this console reads one. */
const PURPOSE = /^(?:acceptance_criteria|checklist|fraud_follow_through)$/;
/** The largest offset the backend takes here (api.py MAX_OFFSET). */
const MOST_OFFSET = 100_000;

/** The deployment a request names, or Refused. */
export function deployment(req: Request): string {
  if (!UUID.test(req.params.uuid)) throw new Refused("a deployment is one uuid, lowercase");
  return req.params.uuid;
}

/** The list a request names, or Refused. */
function fixedList(req: Request): string {
  if (!UUID.test(req.params.list)) throw new Refused("a list is one uuid, lowercase");
  return req.params.list;
}

/** The query the backend is asked with: each filter it takes, once and in its form, or Refused. Anything else in the request is dropped, never passed on. */
export function filtersOf(req: Request, filters: Record<string, RegExp>): string {
  const asked = new URLSearchParams();
  for (const [name, form] of Object.entries({ ...filters, offset: /^[0-9]{1,6}$/ })) {
    const value = req.query[name];
    if (value === undefined) continue;
    if (typeof value !== "string" || !form.test(value) || (name === "offset" && Number(value) > MOST_OFFSET)) {
      throw new Refused(name === "offset" ? `offset is a whole number from 0 to ${MOST_OFFSET}, named once` : `${name} is one that Athena-Backend takes, named once`);
    }
    asked.set(name, value);
  }
  const search = asked.toString();
  return search === "" ? "" : `?${search}`;
}

/** What a deployment's runs measured, a page at a time (registered in server/routes.ts, behind its guards and its read deadline). */
export const measuredRunsHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "what the deployment's runs measured", () => {
    const query = filtersOf(req, { family: RECORD_NAME });
    return { path: `/api/assurance/deployments/${deployment(req)}/measured-runs/${query}` };
  }));

/** The lists of a deployment, each version by itself, a page at a time. */
export const fixedListsHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "the deployment's fixed lists", () => {
    const query = filtersOf(req, { purpose: PURPOSE });
    return { path: `/api/assurance/deployments/${deployment(req)}/fixed-lists/${query}` };
  }));

/** One version of a list, read against its answers and, for criteria, against the runs made under it. */
export const listAnswersHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "what a fixed list reads", () => {
    const query = filtersOf(req, {});
    return { path: `/api/assurance/deployments/${deployment(req)}/fixed-lists/${fixedList(req)}/answers/${query}` };
  }));

const criterion = z.object({
  id: z.string(), text: z.string(), family: z.string(), figure: z.string(), on: z.string(), unit: z.string(), limit: z.string(), minItems: z.number().int(), evidence: z.string(),
}).strict();
const criteriaBody = z.object({
  key: z.string().regex(RECORD_NAME), items: z.array(criterion).min(1).max(CRITERIA_MOST), supersedes: z.string().regex(RECORD_DIGEST).nullable(),
}).strict();
const agreementBody = z.object({ criteria: z.string().regex(RECORD_DIGEST) }).strict();

/**
 * What a write leaves in this console's own log, and whether the backend's refusal is passed on in
 * its own words. `same`: the backend answers 200 where the very same is on record already.
 * `withinMs`: how long its answer may take to begin, where it works something out before it records.
 * `numbered`: the field that holds its number, where that is not `uuid`. `action` null: what is the
 * person's own and nobody else's, of which this console keeps no line. `sent`: a body that is not
 * JSON, already written, with its own content type. `answered`: the backend's whole JSON answer goes
 * back to the page, where the page has to say what was made.
 */
export interface Done { action: string | null; details?: Record<string, unknown>; numbered?: "round" | "outage"; entity?: { type: string; id: string }; quote?: boolean; same?: boolean; answered?: boolean; withinMs?: number; sent?: { type: string; text: string } }

/** The codes Athena-Backend answers 503 with, where it is busy or took too long, each of which says that nothing was recorded. */
const NOTHING_RECORDED = new Set(["economics_busy", "busy", "economics_capacity", "time_over_budget", "memory_exhausted", "took_too_long"]);

/** A refusal's code and its own words (athena-backend's `detail`), as text: the code is not said twice. */
async function refusalWords(upstream: globalThis.Response): Promise<{ code: string | null; said: string | null }> {
  let read: { code?: unknown; detail?: unknown };
  try { read = (JSON.parse(await quoted(upstream)) ?? {}) as typeof read; } catch { return { code: null, said: null }; }
  const code = typeof read.code === "string" && REFUSAL_CODE.test(read.code) ? read.code : null;
  const detail = typeof read.detail === "string" ? read.detail : "";
  const said = code !== null && detail.startsWith(`${code}: `) ? detail.slice(code.length + 2) : detail;
  return { code, said: said === "" ? null : said };
}

/** Sent once; what Athena-Backend made of it is answered, and a record of it kept here where it was taken. */
export async function write(req: Request, res: Response, path: string, body: object, done: Done): Promise<void> {
  let upstream: globalThis.Response;
  try {
    const sent = done.sent === undefined ? { body: JSON.stringify(body) } : { body: done.sent.text, headers: { "Content-Type": done.sent.type } };
    upstream = await call(path, { method: "POST", ...sent, ...(done.withinMs === undefined ? {} : { timeoutMs: done.withinMs }) });
  } catch (cause) {
    if (cause instanceof ControlPlaneSignInRequired) return void res.status(503).json({ error: cause.message, code: cause.code });
    // Sent, and no answer came back: it may have been recorded.
    if (cause instanceof ControlPlaneUnanswered) return notKnown(res, null);
    if (cause instanceof ControlPlaneUnavailable) return void res.status(503).json({ error: cause.message, code: "backend_unavailable" });
    throw cause;
  }
  const { status } = upstream;
  if (status === 201 || (status === 200 && done.same === true)) {
    // Its number, where the second person has to be told it: every answer names it first. Not found: not said.
    const number = done.quote && !done.answered ? ((done.numbered === "round" ? /"round":\s*"([0-9a-f-]{36})"/ : done.numbered === "outage" ? /"outage":\s*"([0-9a-f-]{36})"/ : /"uuid":\s*"([0-9a-f-]{36})"/).exec(await quoted(upstream))?.[1] ?? null) : undefined;
    const answer = done.answered ? (await bodyOf(upstream).then((read) => JSON.parse(read.text) as unknown).catch(() => null)) : undefined;
    if (!done.quote && !done.answered) void upstream.body?.cancel().catch(() => undefined);
    // It is recorded there whatever becomes of the line here, so that line is not waited for.
    if ((status === 201 || done.answered === true) && done.action !== null) storage.createActivityLog({ action: done.action, entityType: done.entity?.type ?? "assurance_deployment", entityId: done.entity?.id ?? req.params.uuid, details: done.details, ...actor(req) })
      .catch((cause: unknown) => console.error(`[assurance records] ${done.action} was recorded by Athena-Backend, and the line of it here was not written: ${cause instanceof Error ? cause.message : String(cause)}`));
    return void res.status(201).json({ recorded: true, ...(number === undefined ? {} : { number }), ...(answer === undefined ? {} : { answer }) });
  }
  if (done.quote && (status === 400 || status === 403 || status === 404 || status === 409 || status === 413 || status === 429 || status === 503)) {
    const { code, said } = await refusalWords(upstream);
    // A 503 says nothing was recorded only by a code this console knows for it.
    if (status === 503 && (code === null || !NOTHING_RECORDED.has(code))) return notKnown(res, status);
    return void res.status(status).json({ error: `Athena-Backend refused it (${code ?? `it answered ${status} and named no code`})`, code, backendStatus: status, said });
  }
  if (status === 400 || status === 403 || status === 404 || status === 409) {
    const code = await refusalCode(upstream);
    return void res.status(status).json({ error: `Athena-Backend refused it (${code ?? `it answered ${status} and named no code`})`, code, backendStatus: status });
  }
  void upstream.body?.cancel().catch(() => undefined);
  if (status === 401) return void res.status(503).json({ error: "Athena-Backend did not take your sign-in (it answered 401): sign in to it again", code: "backend_sign_in_required" });
  notKnown(res, status);
}

function notKnown(res: Response, status: number | null): void {
  res.status(503).json({
    error: `whether Athena-Backend recorded it is not known (${status === null ? "no answer came" : `it answered ${status}`}): read it again before sending it again`,
    code: "outcome_unknown", backendStatus: status,
  });
}

export const malformed = (res: Response, why: string) => void res.status(400).json({ error: `Nothing was sent: ${why}`, code: "refused_here" });

/** Acceptance criteria, or a new version of them, by an administrator. */
export const writeCriteriaHandler = asyncHandler(async (req, res) => {
  const read = criteriaBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "these are not criteria as this console writes them");
  const { key, supersedes } = read.data;
  const items: Criterion[] = read.data.items;
  const problem = criteriaProblem(items);
  if (problem !== null) return malformed(res, problem);
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/fixed-lists/`, {
    purpose: "acceptance_criteria", key, items: items.map(sentCriterion), ...(supersedes === null ? {} : { supersedes }),
  }, { action: "acceptance_criteria_written", details: { key, criteria: items.length, supersedes } });
});

/** Another administrator's agreement to one version of the criteria: to its digest, so to its every word. */
export const agreeCriteriaHandler = asyncHandler(async (req, res) => {
  const read = agreementBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !UUID.test(req.params.list) || !read.success) return malformed(res, "an agreement names one version of one list");
  const { criteria } = read.data;
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/fixed-lists/${req.params.list}/answers/`, {
    item: AGREED_HERE, answer: "yes", evidence: [{ kind: "criteria", ref: criteria }],
  }, { action: "acceptance_criteria_agreed", details: { list: req.params.list, criteria } });
});

/** A day, as the backend takes one for an end of a window (api.py `_day`); whether it is a real one is the backend's to say. */
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** Time to find, time to answer and wrong alarms, for the findings first recorded from one day up to another; the backend's own last 90 days where none is named. */
export const outcomeMeasuresHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "this deployment's times and wrong alarms", () => {
    const asked = new URLSearchParams();
    for (const name of ["from", "to"]) {
      const value = req.query[name];
      if (value === undefined) continue;
      if (typeof value !== "string" || !DAY.test(value)) throw new Refused(`${name} is one day, YYYY-MM-DD`);
      asked.set(name, value);
    }
    const query = asked.size === 0 ? "" : `?${asked}`;
    return { path: `/api/assurance/deployments/${deployment(req)}/outcome-measures/${query}` };
  }));

/** Until when each kind of record about a deployment arrived (athena-backend assurance/watched.py). It takes no filter. */
export const watchedHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "until when each kind of record arrived", () => ({ path: `/api/assurance/deployments/${deployment(req)}/watched/` })));

/** What tools the customer already uses reported about a deployment (athena-backend assurance/records/outside_reports.py). */
export const outsideReportsHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "what other tools reported", () => {
    const query = filtersOf(req, {});
    return { path: `/api/assurance/deployments/${deployment(req)}/outside-reports/${query}` };
  }));

/** One report's lines, a page at a time. */
export const outsideReportHandler = asyncHandler((req, res) =>
  relayWhole(req, res, "the lines of another tool's report", () => {
    if (!UUID.test(req.params.report)) throw new Refused("a report is one uuid, lowercase");
    const query = filtersOf(req, { standing: RECORD_NAME, claim: RECORD_NAME });
    return { path: `/api/assurance/deployments/${deployment(req)}/outside-reports/${req.params.report}/${query}` };
  }));
