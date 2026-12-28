/**
 * The dashboard's way to the records of a deployment that people act on (athena-backend
 * assurance/records/api.py and assurance/advisories/api.py). Each path below is under
 * /api/assurance/deployments/<d>/, here and there:
 *
 *   GET supplier-sheets[?key=&offset=]        what was recorded about each supplier, and what is open
 *   GET fix-promises[?offset=]                the promised fixes, the ones to act on first
 *   GET fix-promises/<p>/looks[?offset=]      one promise, and every look for it
 *   GET people-counts[?finding=&offset=]      how many people each incident affects, every count
 *   GET copy-tables[?offset=]                 the tables of copies, and what each copy holds by the newest
 *   GET copy-tables/<t>                       one table, whole
 *   GET failure-cards[?subject=&offset=]      the cards of failures, and the open failures without one
 *   GET devices[?key=&offset=]                each device: what it should be set to, and what it was read as
 *   GET devices/<key>/reports[?offset=]       what was handed in of one device
 *   POST fix-promises/<p>/looks               what a person saw when they looked for a fix
 *   POST failure-cards                        the next revision of a card
 *   POST people-counts                        the next count of an incident, as the counting tool wrote it
 *
 * READ AS SERVED: an answer goes to the browser as the backend's bytes, whole or not at all, as
 * the signed-in person and under the read deadline laid on every `/api/assurance` read
 * (server/economics.ts `relayWhole`, server/routes.ts). Nothing is added up or judged here.
 *
 * THREE WRITES, each an administrator's, sent once and as the person (server/assurance-records.ts
 * `write`). Their form is checked here and their sense by the backend, which decides. What it
 * makes of one that is not answered is "not known", never "refused".
 *
 * IT DOES NOT record a supplier's sheet, a promise, a table of copies, a device's sheet or a
 * device's reading: those come as files, and no file is taken here.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. No file a stop goes through
 * imports this one (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import type { Request } from "express";
import { z } from "zod";
import { RECORD_DIGEST, RECORD_NAME } from "@shared/acceptance-criteria";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

/** The largest body the backend takes for a record (api.py MAX_BODY_BYTES). */
const BODY_MOST = 64 * 1024;

/** The one record a request names, by its uuid, or Refused. */
function named(req: Request, part: "promise" | "table"): string {
  if (!UUID.test(req.params[part])) throw new Refused(`a ${part} is one uuid, lowercase`);
  return req.params[part];
}
function deviceKey(req: Request): string {
  if (!RECORD_NAME.test(req.params.key)) throw new Refused("a device is named by its key: a to z, 0 to 9, dot, dash and underscore");
  return req.params.key;
}

const day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
const lookBody = z.object({
  looked_on: day, found: z.enum(["out", "not_out", "moved", "withdrawn", "could_not_look"]), saw: z.string().min(1).max(300),
  where: z.string().max(500).optional(), new_date: day.optional(), said_by: z.string().max(200).optional(), look_again_on: day.optional(),
}).strict();

const account = z.string().regex(/^user:[1-9][0-9]{0,17}$/);
const words = z.string().min(1).max(1000).nullable();
const cardBody = z.object({
  subject: z.object({ kind: z.enum(["finding", "chain_outcome"]), ref: z.string().regex(UUID) }).strict(),
  engineering_owner: account, customer_owner: account, failure_class: z.string().regex(/^[a-z_]{1,40}$/),
  trigger: words, effect: words, noticed_by: words,
  tested_by: z.array(z.object({ kind: z.string().max(40), ref: z.string().max(200) }).strict()).max(50),
  supersedes: z.string().regex(UUID).nullable(),
}).strict();

const countBody = z.object({
  finding: z.string().regex(UUID), count: z.record(z.unknown()), supersedes: z.string().regex(RECORD_DIGEST).nullable(), reason: z.string().min(1).max(500).nullable(),
}).strict();

/** The body without what is null, so the backend reads it as not given. */
const given = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

// Registered in server/routes.ts, behind its guards and its read deadline.
export const supplierSheetsHandler = asyncHandler((req, res) => relayWhole(req, res, "what was recorded about the suppliers", () => {
  const query = filtersOf(req, { key: RECORD_NAME });
  return { path: `/api/assurance/deployments/${deployment(req)}/supplier-sheets/${query}` };
}));
export const fixPromisesHandler = asyncHandler((req, res) => relayWhole(req, res, "the promised fixes", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/deployments/${deployment(req)}/fix-promises/${query}` };
}));
export const promiseLooksHandler = asyncHandler((req, res) => relayWhole(req, res, "the looks for a promised fix", () => {
  const query = filtersOf(req, {}), promise = named(req, "promise");
  return { path: `/api/assurance/deployments/${deployment(req)}/fix-promises/${promise}/looks/${query}` };
}));
export const peopleCountsHandler = asyncHandler((req, res) => relayWhole(req, res, "how many people the incidents affect", () => {
  const query = filtersOf(req, { finding: UUID });
  return { path: `/api/assurance/deployments/${deployment(req)}/people-counts/${query}` };
}));
export const copyTablesHandler = asyncHandler((req, res) => relayWhole(req, res, "what each copy holds", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/deployments/${deployment(req)}/copy-tables/${query}` };
}));
export const copyTableHandler = asyncHandler((req, res) => relayWhole(req, res, "a table of copies", () => {
  const table = named(req, "table");
  return { path: `/api/assurance/deployments/${deployment(req)}/copy-tables/${table}/` };
}));
export const failureCardsHandler = asyncHandler((req, res) => relayWhole(req, res, "the cards of the failures", () => {
  const query = filtersOf(req, { subject: UUID });
  return { path: `/api/assurance/deployments/${deployment(req)}/failure-cards/${query}` };
}));
export const devicesHandler = asyncHandler((req, res) => relayWhole(req, res, "what the devices are set to", () => {
  const query = filtersOf(req, { key: RECORD_NAME });
  return { path: `/api/assurance/deployments/${deployment(req)}/devices/${query}` };
}));
export const deviceReportsHandler = asyncHandler((req, res) => relayWhole(req, res, "what was handed in of a device", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/deployments/${deployment(req)}/devices/${deviceKey(req)}/reports/${query}` };
}));

export const writeLookHandler = asyncHandler(async (req, res) => {
  const read = lookBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !UUID.test(req.params.promise) || !read.success) return malformed(res, "this is not a look as this console writes one");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/fix-promises/${req.params.promise}/looks/`, read.data,
    { action: "fix_promise_looked_at", details: { promise: req.params.promise, found: read.data.found } });
});
export const writeCardHandler = asyncHandler(async (req, res) => {
  const read = cardBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not a card as this console writes one");
  const { subject, supersedes } = read.data;
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/failure-cards/`, given(read.data),
    { action: "failure_card_written", details: { subject: subject.ref, kind: subject.kind, supersedes } });
});
export const writeCountHandler = asyncHandler(async (req, res) => {
  const read = countBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not a count as this console sends one");
  const body = given(read.data);
  if (Buffer.byteLength(JSON.stringify(body)) > BODY_MOST) return malformed(res, "a count is at most 64 KB");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/people-counts/`, body,
    { action: "people_count_recorded", details: { finding: read.data.finding, supersedes: read.data.supersedes } });
});
