/**
 * The dashboard's way to two records of Athena-Backend that say what may be done (athena-backend
 * assurance/records/destinations.py and assurance/legal_api.py), under /api/assurance/deployments/<d>/, here and there:
 *
 *   GET  data-destinations                          where data of this deployment may go, and what is held
 *   POST data-destinations                          the rules, written anew by an administrator
 *   GET  legal-obligations                          the laws and rules this deployment is bound by
 *   GET  legal-obligations/<o>                      one of them with its versions, and why each was replaced
 *   POST legal-obligations/<o>/supersede            its next version, with the reason and why
 *
 * READ AS SERVED, as the signed-in person (server/economics.ts `relayWhole`). EACH WRITE is sent once and as the
 * person (server/assurance-records.ts `write`); who may write is Athena-Backend's to say, and an administrator of this
 * console's too. Its refusal is passed on in its words. An answer that does not come is "not known", never "refused".
 *
 * IT DOES NOT decide whether something may go: the backend holds what no rule names. It records no first obligation:
 * that is done on Athena-Backend.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read has a time of its own that ends before the
 * read deadline laid on every `/api/assurance` read. No file a stop goes through imports this one.
 */
import type { Request } from "express";
import { z } from "zod";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { UUID, deployment, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

/** How long the backend may take to begin its answer: less than the read deadline (READ_DEADLINE_MS). */
const WITHIN_MS = 12_000;

const obligation = (req: Request): string => {
  if (!UUID.test(req.params.obligation)) throw new Refused("an obligation is named by one uuid, lowercase");
  return req.params.obligation;
};
export const destinationsHandler = asyncHandler((req, res) => relayWhole(req, res, "where data may go", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/data-destinations/`, asked: { withinMs: WITHIN_MS } })));
export const obligationsHandler = asyncHandler((req, res) => relayWhole(req, res, "the laws this deployment is bound by", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/legal-obligations/`, asked: { withinMs: WITHIN_MS } })));
export const obligationHandler = asyncHandler((req, res) => relayWhole(req, res, "this obligation", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/legal-obligations/${obligation(req)}/`, asked: { withinMs: WITHIN_MS } })));

const word = z.string().trim().min(1).max(200), why = z.string().trim().min(1).max(2000);
const rulesBody = z.object({
  destinations: z.array(z.object({ destination: word, classes: z.array(word).max(20), fields: z.record(z.enum(["take", "remove"])) }).strict()).max(200),
  why, supersedes: z.string().regex(RECORD_DIGEST).nullable(),
}).strict();
export const writeDestinationsHandler = asyncHandler(async (req, res) => {
  const read = rulesBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "these are not the rules about where data may go as this console writes them");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/data-destinations/`, read.data,
    { action: "data_destinations_written", details: { destinations: read.data.destinations.length, supersedes: read.data.supersedes }, quote: true });
});

const nextVersion = z.object({
  source_version: z.string().trim().min(1).max(64), operative_date: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
  reason: z.enum(["corrected", "newer_version", "expired", "subject_changed", "rule_changed", "other"]), why,
}).strict();
export const supersedeObligationHandler = asyncHandler(async (req, res) => {
  const read = nextVersion.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !UUID.test(req.params.obligation) || !read.success) return malformed(res, "a next version is its version, the day it applies from, one of six reasons, and why");
  const { source_version: version, reason } = read.data;
  // `same`: the backend answers 200 where this very version is on record already.
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/legal-obligations/${req.params.obligation}/supersede/`, read.data,
    { action: "legal_obligation_replaced", details: { obligation: req.params.obligation, version, reason }, quote: true, same: true });
});
