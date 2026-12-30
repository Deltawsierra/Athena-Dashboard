/**
 * The dashboard's way to the package on one workflow, and to the agreement a test runs under (athena-backend
 * assurance/records/workflow_packages.py, agreements.py, crossovers.py). Under /api/assurance/deployments/<d>/,
 * here and there:
 *
 *   GET  workflow-packages[?key=&offset=]   the packages, 5 to a page, and what one can be made of
 *   GET  workflow-packages/<p>              one as it was made, and what has changed since
 *   GET  workflow-packages/<p>/file         the file to check, as JSON, byte for byte
 *   GET  workflow-packages/<p>/page         the backend's own page to print, saved as a file
 *   POST workflow-packages                  make one, by an administrator
 *   GET  agreement[?offset=]                which agreement holds now, and every version
 *   POST agreement                          the next version, by an administrator
 *   GET  crossovers[?offset=]               the same cases run once each way
 *   GET  crossovers/<c>                     one, case by case
 * and GET /api/assurance/agreements[?offset=], for an administrator: the systems with none in force.
 *
 * READ AS SERVED, as the signed-in person: nothing is worked out, added or left out here. A WRITE is sent once, as
 * the person; its form is checked here and its sense by the backend, whose refusal is passed on in its words. An
 * answer that does not come is "not known", never "refused".
 *
 * IT DOES NOT record a customer's decision on a package, a run or a crossover.
 *
 * SAFETY: none of this is a stop or on a stop's path, and an agreement changes no gate. No file a stop goes through
 * imports this one.
 */
import type { Request } from "express";
import { z } from "zod";
import { RECORD_DIGEST, RECORD_NAME } from "@shared/acceptance-criteria";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayPage, relayWhole } from "./economics";

/** Less than the read deadline (READ_DEADLINE_MS). One package reads everything behind it again, so it has the most. */
const WITHIN_MS = 12_000, PACKAGE_WITHIN_MS = 18_000;
/** The backend gives up making a package after 20 seconds, and then keeps nothing. */
const MAKE_WITHIN_MS = 30_000;

function named(req: Request, part: "package" | "crossover"): string {
  if (!UUID.test(req.params[part])) throw new Refused(`a ${part} is one uuid, lowercase`);
  return req.params[part];
}

export const packagesHandler = asyncHandler((req, res) => relayWhole(req, res, "the packages on one workflow", () => {
  const query = filtersOf(req, { key: RECORD_NAME });
  return { path: `/api/assurance/deployments/${deployment(req)}/workflow-packages/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const packageHandler = asyncHandler((req, res) => relayWhole(req, res, "this package", () => {
  const one = named(req, "package");
  return { path: `/api/assurance/deployments/${deployment(req)}/workflow-packages/${one}/`, asked: { withinMs: PACKAGE_WITHIN_MS } };
}));
export const packageFileHandler = asyncHandler((req, res) => relayWhole(req, res, "the file of this package", () => {
  const one = named(req, "package");
  return { path: `/api/assurance/deployments/${deployment(req)}/workflow-packages/${one}/file/`, asked: { withinMs: PACKAGE_WITHIN_MS } };
}));
export const packagePageHandler = asyncHandler((req, res) => relayPage(req, res, "the page of this package", () => {
  const one = named(req, "package");
  return { path: `/api/assurance/deployments/${deployment(req)}/workflow-packages/${one}/page/`, withinMs: PACKAGE_WITHIN_MS, file: `package-${one}.html` };
}));
export const agreementHandler = asyncHandler((req, res) => relayWhole(req, res, "which agreement this system is tested under", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/deployments/${deployment(req)}/agreement/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const crossoversHandler = asyncHandler((req, res) => relayWhole(req, res, "the crossovers", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/deployments/${deployment(req)}/crossovers/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const crossoverHandler = asyncHandler((req, res) => relayWhole(req, res, "the cases of this crossover", () => {
  const one = named(req, "crossover");
  return { path: `/api/assurance/deployments/${deployment(req)}/crossovers/${one}/`, asked: { withinMs: WITHIN_MS } };
}));
export const agreementsHandler = asyncHandler((req, res) => relayWhole(req, res, "the systems without an agreement", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/agreements/${query}`, asked: { withinMs: WITHIN_MS } };
}));

const names = z.array(z.string().min(1).max(200)).max(50);
const moment = z.string().min(1).max(40);
const packageBody = z.object({
  key: z.string().regex(RECORD_NAME), title: z.string().trim().min(1).max(120), from: moment, to: moment.optional(),
  workflows: names.optional(), tools: z.array(z.string().regex(UUID)).max(50).optional(), families: names.optional(), trace_stores: names.optional(),
}).strict();

export const makePackageHandler = asyncHandler(async (req, res) => {
  const read = packageBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not a package as this console asks for one");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/workflow-packages/`, read.data,
    { action: "workflow_package_made", quote: true, withinMs: MAKE_WITHIN_MS, details: { key: read.data.key } });
});

const line = z.string().trim().min(1).max(200), instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const agreementBody = z.object({
  contract: z.enum(["A", "B", "crossover"]), from: instant, until: instant.nullable(), agreed: z.object({ name: line, role: line }).strict(),
  measured: z.array(line).min(1).max(20), text_digest: z.string().regex(RECORD_DIGEST),
  supersedes: z.string().regex(RECORD_DIGEST).optional(), why: z.string().trim().min(1).max(1000).optional(),
}).strict();

export const writeAgreementHandler = asyncHandler(async (req, res) => {
  const read = agreementBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not an agreement as this console writes one");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/agreement/`, read.data,
    { action: "assessment_agreement_recorded", quote: true, details: { contract: read.data.contract, from: read.data.from, until: read.data.until, supersedes: read.data.supersedes ?? null } });
});
