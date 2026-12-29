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
 *   GET  repairs, POST repairs                  the lists of repairs somebody could buy, and a new list
 *   POST repairs/<l>/best                       which of them to buy with a sum: worked out, and nothing recorded
 *   GET  insurance-check, insurance-watch       what each policy says of AI, and what changes before it renews
 *   GET  provider-concentration                 what falls together when one provider falls
 *   GET  duties, dates-ahead                    new duties to report, and the dates of the next twelve months
 *
 * and under /api/assurance/economics/reading/, of the installation and of no deployment:
 *
 *   GET  sources, rounds                        what may be read from outside, why it is not, and the rounds
 *   POST sources/<k>/licence-reviews, sources/<k>/switch
 *
 * and beside it, of the installation too:
 *
 *   GET  /api/assurance/economics/incidents, incidents/use, watches    losses of others, and published changes
 *   POST /api/assurance/economics/incidents/reports/<r>/accept         an administrator has read a draft
 *
 * A confirmation carries the digest of what was read: where the row is another by now,
 * Athena-Backend refuses it (`stated_read_differs`) and records nothing.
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
import { UUID, deployment, malformed, write, type Done } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

const SOURCE_KEY = /^[a-z0-9][a-z0-9_-]{0,99}$/;

export function scenario(req: Request): string {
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

export const repairListsHandler = asyncHandler((req, res) => relayWhole(req, res, "the lists of repairs", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/repairs/` })));
export const insuranceCheckHandler = asyncHandler((req, res) => relayWhole(req, res, "what the policies say about AI", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/insurance-check/` })));
export const insuranceWatchHandler = asyncHandler((req, res) => relayWhole(req, res, "the published changes of insurance", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/insurance-watch/` })));
export const dutiesHandler = asyncHandler((req, res) => relayWhole(req, res, "the new duties to report", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/duties/` })));
export const datesAheadHandler = asyncHandler((req, res) => relayWhole(req, res, "the dates of the next twelve months", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/dates-ahead/` })));
export const incidentUseHandler = asyncHandler((req, res) => relayWhole(req, res, "what the collection of incidents may be used for", () =>
  ({ path: "/api/assurance/economics/incidents/use/" })));
export const watchesHandler = asyncHandler((req, res) => relayWhole(req, res, "the published changes and their drafts", () =>
  ({ path: "/api/assurance/economics/watches/" })));

/** The parameters a read takes, each named once and in its form, as a query string. Any other is dropped, never forwarded. */
export function asked(req: Request, takes: Record<string, RegExp>): string {
  const named = new URLSearchParams();
  for (const [name, form] of Object.entries(takes)) {
    const value = req.query[name];
    if (value === undefined) continue;
    if (typeof value !== "string" || !form.test(value)) throw new Refused(`${name} is named once, and in its own form`);
    named.set(name, value);
  }
  return named.size === 0 ? "" : `?${named.toString()}`;
}
const NUMBER = /^[0-9]{1,4}(\.[0-9]{1,6})?$/;
export const providerConcentrationHandler = asyncHandler((req, res) => relayWhole(req, res, "what falls with one provider", () => {
  const query = asked(req, { hours: NUMBER, a_year: NUMBER, source: /^[^\x00-\x1f\x7f]{1,300}$/ });
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/provider-concentration/${query}` };
}));
export const incidentsHandler = asyncHandler((req, res) => relayWhole(req, res, "the incidents of others", () => {
  const query = asked(req, { state: /^(stands|draft)$/, before: /^[0-9]{1,18}$/ });
  return { path: `/api/assurance/economics/incidents/${query}` };
}));

export const day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
export const uuid = z.string().regex(UUID);
/** An amount or a chance as it was typed: plain digits, never a JSON number. */
export const decimal = z.string().regex(/^[0-9]{1,18}(\.[0-9]{1,12})?$/);
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const words = z.string().trim().min(1).max(2000);

const lineBody = z.object({
  chance: decimal, amount: decimal, currency, measure: z.enum(["before_insurance", "after_insurance"]), why: words, from: day,
  scenario: uuid.optional(), replaces: uuid.optional(),
}).strict();
const source = z.object({ kind: z.enum(["invoice", "accounts", "bank_statement", "settlement", "decision_of_an_authority", "estimate", "other"]), said: words }).strict();
const amount = { currency, source, exact: decimal.optional(), low: decimal.optional(), high: decimal.optional() };
/** What was planned to be spent: beside what was, and never in it. An estimate is a range. */
const plannedSource = z.object({ kind: z.enum(["budget", "offer", "order", "estimate", "other"]), said: words }).strict();
const lossBody = z.object({
  kind: z.string().regex(/^[a-z_]{1,40}$/), what: words, happened_on: day, state: z.enum(["open", "final"]), near_miss: z.boolean().optional(),
  costs: z.union([z.literal("unknown"), z.array(z.object({ for: words, ...amount }).strict()).min(1).max(50)]).optional(),
  recovered: z.union([z.enum(["unknown", "none"]), z.array(z.object({ from: z.enum(["insurer", "supplier", "tax", "other"]), ...amount }).strict()).min(1).max(50)]).optional(),
  planned: z.array(z.object({ for: words, ...amount, source: plannedSource }).strict()).min(1).max(50).optional(),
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
/** The second person's confirmation: with the digest of what was read, where Athena-Backend showed it. */
export const confirmBody = z.object({ digest: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional() }).strict();

const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const figure = { low: decimal, base: decimal, high: decimal, source_type: z.literal("CUSTOMER_PROVIDED").or(z.literal("EXPERT_ESTIMATE")), evidence_ref: words, effective_date: day };
const cost = z.object({ unit: z.literal("money"), currency, ...figure }).strict();
const share = z.object({ unit: z.literal("ratio"), ...figure }).strict();
const repairsBody = z.object({
  options: z.array(z.object({
    key, scenario: uuid, lowers_a_protection: z.boolean(), removes_a_human_approval: z.boolean(),
    option: z.object({
      title: z.string().trim().min(1).max(200), implementation_cost: cost, recurring_cost: cost, time_to_implement_days: z.number().int().min(0).max(3650),
      control_effect: z.object({ frequency_reduction: share.optional(), magnitude_reduction: share.optional() }).strict(),
    }).strict(),
    needs: z.array(key).max(24).optional(), excludes: z.array(key).max(24).optional(), repairs: z.array(z.object({ kind: z.literal("finding"), id: uuid }).strict()).max(20).optional(),
  }).strict()).min(1).max(24),
}).strict();
const bestBody = z.object({
  budget: z.object({ amount: decimal, currency }).strict(), years: z.number().int().min(1).max(5), seed: z.literal(7),
}).strict();
const acceptBody = z.object({ why: words }).strict();

/** One write: its form is checked here, its sense by Athena-Backend, which decides. */
export function stated<T extends object>(what: string, form: z.ZodType<T>, named: Record<string, RegExp>, path: (at: Record<string, string>) => string, action: string, more: Pick<Done, "same" | "withinMs" | "numbered"> = {}) {
  return asyncHandler(async (req: Request, res: Response) => {
    const read = form.safeParse(req.body ?? {});
    if (Object.entries(named).some(([part, one]) => !one.test(req.params[part] ?? "")) || !read.success) return malformed(res, `this is not ${what} as this console sends one`);
    const { uuid: of, ...parts } = req.params;
    await write(req, res, path(req.params), read.data, {
      action, details: parts, quote: true, ...more, ...(of === undefined ? { entity: { type: req.params.key === undefined ? "incident_report" : "reading_source", id: req.params.key ?? req.params.report } } : {}),
    });
  });
}

export const D = { uuid: UUID };
export const writeLineHandler = stated("a line", lineBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/tolerance/`, "loss_line_stated");
export const confirmLineHandler = stated("a confirmation", confirmBody, { ...D, line: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/tolerance/${at.line}/confirm/`, "loss_line_confirmed");
export const writeLossHandler = stated("an entry of the ledger", lossBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/losses/`, "loss_entered");
export const confirmLossHandler = stated("a confirmation", confirmBody, { ...D, entry: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/losses/${at.entry}/confirm/`, "loss_confirmed");
export const writeForecastHandler = stated("a forecast", forecastBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/forecasts/`, "loss_forecast_fixed");
export const completePeriodHandler = stated("a statement that a period is complete", completeBody, { ...D, forecast: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/forecasts/${at.forecast}/complete/`, "loss_period_stated_complete");
export const confirmPeriodHandler = stated("a confirmation", confirmBody, { ...D, statement: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/forecasts/complete/${at.statement}/confirm/`, "loss_period_confirmed");
export const reviewLicenceHandler = stated("a licence review", reviewBody, { key: SOURCE_KEY }, (at) => `/api/assurance/economics/reading/sources/${at.key}/licence-reviews/`, "reading_licence_reviewed");
export const switchSourceHandler = stated("a switch", switchBody, { key: SOURCE_KEY }, (at) => `/api/assurance/economics/reading/sources/${at.key}/switch/`, "reading_source_switched");
export const writeRepairsHandler = stated("a list of repairs", repairsBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/repairs/`, "repair_list_recorded");
export const acceptIncidentHandler = stated("an acceptance", acceptBody, { report: UUID }, (at) => `/api/assurance/economics/incidents/reports/${at.report}/accept/`, "incident_draft_accepted");

/** The time one question about repairs may take: the backend's own (report_api.REQUEST_BUDGET_SECONDS), and a little for the way. */
const BEST_WITHIN_MS = 130_000;
/** Which repairs to buy with a sum. It is a POST because it draws; it records nothing, here or there, so a repeat does no harm. */
export const bestRepairsHandler = asyncHandler((req, res) => relayWhole(req, res, "the best repairs for this sum", () => {
  const read = bestBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.list) || !read.success) throw new Refused("a sum in digits, a currency, and one to five years");
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/repairs/${req.params.list}/best/`, asked: { body: read.data, withinMs: BEST_WITHIN_MS } };
}));
