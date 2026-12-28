/**
 * The dashboard's way to what people state about losses and to what stands beside a loss figure
 * (athena-backend assurance/economics: stated_api.py, forecast_api.py, occurrence_api.py,
 * frequency_evidence_api.py, outside_evidence_api.py and reading/api.py). The report itself is
 * read through server/economics.ts. Under /api/assurance/deployments/<d>/economics/, here and there:
 *
 *   GET  tolerance                              the lines somebody accepts, and each result held against them
 *   GET  losses                                 the ledger of real losses, its sums and what is in none
 *   GET  forecasts                              the forecasts kept before their period, and what came of them
 *   GET  scenarios/<s>/occurrence               how often each event comes, and how much the AI may do alone
 *   GET  scenarios/<s>/frequency-evidence       a frequency counted from the customer's own records
 *   GET  scenarios/<s>/exploited-holes          the events stated before a hole was known to be exploited
 *   GET  exploited-holes, provider-outages      what was read from outside beside this deployment
 *   POST tolerance, losses, forecasts           a new line, a new entry of the ledger, a forecast fixed
 *   POST tolerance/<l>/confirm, losses/<e>/confirm, forecasts/complete/<p>/confirm    the second person
 *   POST forecasts/<f>/complete                 that every loss of the period is in the ledger
 *
 * and under /api/assurance/economics/reading/, of the installation and of no deployment:
 *
 *   GET  sources, rounds                        what may be read from outside, why it is not, and the rounds
 *   POST sources/<k>/licence-reviews, sources/<k>/switch
 *
 * READ AS SERVED: whole or not at all, as the signed-in person, under the read deadline laid on
 * every `/api/assurance` read (server/economics.ts `relayWhole`, server/routes.ts).
 *
 * AMOUNTS ARE TEXT: an amount goes on as the decimal string that was typed. A number is refused
 * here, and nothing here adds, rounds or compares one.
 *
 * WHO WRITES is Athena-Backend's to say: it knows its admins and analysts, and that nobody
 * confirms their own entry. Its refusal is passed on in its own words, as text. The two acts of the
 * reading desk take an administrator of this console too.
 *
 * IT DOES NOT record a frequency from records, a policy or a level of oversight: those are long
 * documents, recorded on Athena-Backend. It starts no simulation and no round of reading.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. No file a stop goes through
 * imports this one (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { UUID, deployment, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

const SOURCE_KEY = /^[a-z0-9][a-z0-9_-]{0,99}$/;

function scenario(req: Request): string {
  if (!UUID.test(req.params.scenario)) throw new Refused("a scenario is one uuid, lowercase");
  return req.params.scenario;
}

// Registered in server/routes.ts, behind its guards and its read deadline.
export const toleranceHandler = asyncHandler((req, res) => relayWhole(req, res, "the lines somebody accepts", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/tolerance/` })));
export const lossesHandler = asyncHandler((req, res) => relayWhole(req, res, "the ledger of real losses", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/losses/` })));
export const forecastsHandler = asyncHandler((req, res) => relayWhole(req, res, "the forecasts that were kept", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/forecasts/` })));
export const exploitedHolesHandler = asyncHandler((req, res) => relayWhole(req, res, "which holes are being exploited", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/exploited-holes/` })));
export const providerOutagesHandler = asyncHandler((req, res) => relayWhole(req, res, "the outages of the declared providers", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/provider-outages/` })));
export const occurrenceHandler = asyncHandler((req, res) => relayWhole(req, res, "how often each event comes", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/occurrence/` })));
export const frequencyEvidenceHandler = asyncHandler((req, res) => relayWhole(req, res, "the frequency counted from records", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/frequency-evidence/` })));
export const scenarioHolesHandler = asyncHandler((req, res) => relayWhole(req, res, "what became known since the scenario was stated", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/exploited-holes/` })));
export const readingSourcesHandler = asyncHandler((req, res) => relayWhole(req, res, "the sources of the reading desk", () =>
  ({ path: "/api/assurance/economics/reading/sources/" })));
export const readingRoundsHandler = asyncHandler((req, res) => relayWhole(req, res, "the rounds of the reading desk", () =>
  ({ path: "/api/assurance/economics/reading/rounds/" })));

const day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
const uuid = z.string().regex(UUID);
/** An amount or a chance as it was typed: plain digits, never a JSON number. */
const decimal = z.string().regex(/^[0-9]{1,18}(\.[0-9]{1,12})?$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const words = z.string().trim().min(1).max(2000);

const lineBody = z.object({
  chance: decimal, amount: decimal, currency, measure: z.enum(["before_insurance", "after_insurance"]), why: words, from: day,
  scenario: uuid.optional(), replaces: uuid.optional(),
}).strict();
const source = z.object({ kind: z.enum(["invoice", "accounts", "bank_statement", "settlement", "decision_of_an_authority", "estimate", "other"]), said: words }).strict();
const amount = { currency, source, exact: decimal.optional(), low: decimal.optional(), high: decimal.optional() };
const lossBody = z.object({
  kind: z.string().regex(/^[a-z_]{1,40}$/), what: words, happened_on: day, state: z.enum(["open", "final"]), near_miss: z.boolean().optional(),
  costs: z.union([z.literal("unknown"), z.array(z.object({ for: words, ...amount }).strict()).min(1).max(50)]).optional(),
  recovered: z.union([z.enum(["unknown", "none"]), z.array(z.object({ from: z.enum(["insurer", "supplier", "tax", "other"]), ...amount }).strict()).min(1).max(50)]).optional(),
  scenario: uuid.optional(), corrects: uuid.optional(),
}).strict();
const forecastBody = z.object({
  scenario: uuid, period: z.object({ from: day, length: z.enum(["quarter", "year"]) }).strict(), origin: z.enum(["real", "made_up"]).optional(),
}).strict();
const completeBody = z.object({
  why: words, events: z.number().int().min(0).max(10_000).optional(),
  cost: z.object({ exact: decimal.optional(), low: decimal.optional(), high: decimal.optional() }).strict().optional(),
}).strict();
const reviewBody = z.object({
  state: z.enum(["reviewed_allowed", "reviewed_forbidden", "needs_permission", "not_reviewed"]), words: z.string().max(4000), words_at: z.string().max(500).optional(),
  extract_limit: z.number().int().min(0).max(500), reason: words,
}).strict();
const switchBody = z.object({ on: z.boolean(), reason: words }).strict();
const nothing = z.object({}).strict();

/** One write: its form is checked here, its sense by Athena-Backend, which decides. */
function stated<T extends object>(what: string, form: z.ZodType<T>, named: Record<string, RegExp>, path: (at: Record<string, string>) => string, action: string) {
  return asyncHandler(async (req: Request, res: Response) => {
    const read = form.safeParse(req.body ?? {});
    if (Object.entries(named).some(([part, one]) => !one.test(req.params[part] ?? "")) || !read.success) return malformed(res, `this is not ${what} as this console sends one`);
    const { uuid: of, ...parts } = req.params;
    await write(req, res, path(req.params), read.data, {
      action, details: parts, quote: true, ...(of === undefined ? { entity: { type: "reading_source", id: req.params.key } } : {}),
    });
  });
}

const D = { uuid: UUID };
export const writeLineHandler = stated("a line", lineBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/tolerance/`, "loss_line_stated");
export const confirmLineHandler = stated("a confirmation", nothing, { ...D, line: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/tolerance/${at.line}/confirm/`, "loss_line_confirmed");
export const writeLossHandler = stated("an entry of the ledger", lossBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/losses/`, "loss_entered");
export const confirmLossHandler = stated("a confirmation", nothing, { ...D, entry: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/losses/${at.entry}/confirm/`, "loss_confirmed");
export const writeForecastHandler = stated("a forecast", forecastBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/forecasts/`, "loss_forecast_fixed");
export const completePeriodHandler = stated("a statement that a period is complete", completeBody, { ...D, forecast: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/forecasts/${at.forecast}/complete/`, "loss_period_stated_complete");
export const confirmPeriodHandler = stated("a confirmation", nothing, { ...D, statement: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/forecasts/complete/${at.statement}/confirm/`, "loss_period_confirmed");
export const reviewLicenceHandler = stated("a licence review", reviewBody, { key: SOURCE_KEY }, (at) => `/api/assurance/economics/reading/sources/${at.key}/licence-reviews/`, "reading_licence_reviewed");
export const switchSourceHandler = stated("a switch", switchBody, { key: SOURCE_KEY }, (at) => `/api/assurance/economics/reading/sources/${at.key}/switch/`, "reading_source_switched");
