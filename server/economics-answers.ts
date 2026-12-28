/**
 * The dashboard's way to what Athena-Backend works out about a loss when it is asked (athena-backend
 * assurance/economics: ready_reports_api.py, paths_api.py, measure_next_api.py, learning_api.py,
 * together_api.py, company_api.py and reading/concerns_api.py). Each path below is under
 * /api/assurance/deployments/<d>/economics/, here and there:
 *
 *   GET  scenarios/<s>/changes[?since=]          two runs of one scenario, and what moved them
 *   GET  paths[?scenario=]                       the known ways to each costly event, and what cuts them
 *   POST measure-next                            which unknown, once measured, would change a decision
 *   GET  concerns[?days=]                        what the news from outside may mean for this system
 *   GET, POST company; POST company/<t>/confirm  several systems of one customer in one figure
 *   GET, POST scenarios/<s>/learning             a figure, what the evidence says of it, and what a person decided
 *   GET, POST scenarios/<s>/together             which costs somebody stated to rise together
 *   GET  reports/<name>                          a report as data, for the count of what is open in it
 *   GET  reports/<name>/page, scenarios/<s>/changes/page[?download=1]   the same as a page to print
 *
 * MORE TIME. A comparison and the ways draw simulated years. Opened by a page they are under the
 * read deadline of every `/api/assurance` read. `POST` to the same address of this console is a
 * person's press for the same read with more time: it is a GET at the backend, and records nothing.
 *
 * READ AS SERVED, as the signed-in person: a document as its bytes (server/economics.ts
 * `relayWhole`), a page under a policy that lets nothing in it run (`relayPage`). Nothing here adds
 * up, rounds or judges a figure.
 *
 * WHO WRITES is Athena-Backend's to say, and its refusal is passed on in its own words
 * (server/economics-stated.ts `stated`). A proposal of the learning is taken over by a person with a
 * reason; taking it changes no figure, here or there.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. No file a stop goes through imports
 * this one (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import type { Request } from "express";
import { z } from "zod";
import { UUID, deployment } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayPage, relayWhole } from "./economics";
import { D, asked, confirmBody, currency, day, decimal, scenario, stated, uuid, words } from "./economics-stated";

/** The time one question may take: the backend's own (report_api.REQUEST_BUDGET_SECONDS), and a little for the way. */
const QUESTION_WITHIN_MS = 130_000;
/** A read that draws may take the whole of its read deadline, which then answers for it. */
const READ_WITHIN_MS = 30_000;
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, WORDS = /^[^\x00-\x1f\x7f]{1,2000}$/;

const changesAt = (req: Request) => { const query = asked(req, { since: DAY }); return `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/changes/${query}`; };
const pathsAt = (req: Request) => { const query = asked(req, { scenario: UUID }); return `/api/assurance/deployments/${deployment(req)}/economics/paths/${query}`; };
export const changesHandler = asyncHandler((req, res) => relayWhole(req, res, "what changed between two runs", () => ({ path: changesAt(req), asked: { withinMs: READ_WITHIN_MS } })));
export const changesLongerHandler = asyncHandler((req, res) => relayWhole(req, res, "what changed between two runs", () => ({ path: changesAt(req), asked: { withinMs: QUESTION_WITHIN_MS } })));
export const pathsHandler = asyncHandler((req, res) => relayWhole(req, res, "the ways to each costly event", () => ({ path: pathsAt(req), asked: { withinMs: READ_WITHIN_MS } })));
export const pathsLongerHandler = asyncHandler((req, res) => relayWhole(req, res, "the ways to each costly event", () => ({ path: pathsAt(req), asked: { withinMs: QUESTION_WITHIN_MS } })));

export const concernsHandler = asyncHandler((req, res) => relayWhole(req, res, "what the news may mean for this system", () => {
  const query = asked(req, { days: /^[1-9][0-9]{0,2}$/ });
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/concerns/${query}` };
}));
export const companyHandler = asyncHandler((req, res) => relayWhole(req, res, "the figures of several systems together", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/company/` })));
export const learningHandler = asyncHandler((req, res) => relayWhole(req, res, "what the evidence says of these figures", () => {
  const query = asked(req, { from: DAY, to: DAY, because: WORDS, earlier_because: WORDS });
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/learning/${query}` };
}));
export const togetherHandler = asyncHandler((req, res) => relayWhole(req, res, "which costs rise together", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/together/` })));

/** The ready-made reports (ready_reports.py NAMES, and the board's page), each with what may be said of it. */
const REPORTS: Record<string, Record<string, RegExp>> = { "eu-ict-costs": { year: /^2[0-9]{3}$/ }, "us-materiality": { incident: UUID }, insurer: {}, board: {} };
function reportAt(req: Request, more: Record<string, string>): string {
  const { name } = req.params;
  if (!Object.hasOwn(REPORTS, name)) throw new Refused("a report is one of eu-ict-costs, us-materiality, insurer and board");
  const wanted = new URLSearchParams(asked(req, REPORTS[name]));
  for (const [key, value] of Object.entries(more)) wanted.set(key, value);
  const query = wanted.size === 0 ? "" : `?${wanted}`;
  return `/api/assurance/deployments/${deployment(req)}/economics/reports/${name}/${query}`;
}
/** The file a page is saved as, or null: it is shown. */
function fileOf(req: Request, name: string): string | null {
  const { download } = req.query;
  if (download !== undefined && download !== "1") throw new Refused("download is 1, or is left out");
  return download === undefined ? null : `${name}-${deployment(req).slice(0, 8)}.html`;
}
export const reportHandler = asyncHandler((req, res) => relayWhole(req, res, "this report", () => ({ path: reportAt(req, {}), asked: { withinMs: READ_WITHIN_MS } })));
export const reportPageHandler = asyncHandler((req, res) => relayPage(req, res, "this report", () =>
  ({ path: reportAt(req, { output: "html" }), withinMs: READ_WITHIN_MS, file: fileOf(req, req.params.name) })));
export const changesPageHandler = asyncHandler((req, res) => relayPage(req, res, "what changed between two runs", () => {
  const at = changesAt(req);
  return { path: `${at}${at.includes("?") ? "&" : "?"}output=html`, withinMs: READ_WITHIN_MS, file: fileOf(req, "what-changed") };
}));

const measureBody = z.object({
  seed: z.literal(7), policy: z.enum(["quick_10k", "standard_100k"]), scenario: uuid.optional(),
  repairs: z.object({ list: uuid, budget: z.object({ amount: decimal, currency }).strict(), years: z.number().int().min(1).max(5) }).strict().optional(),
}).strict();
/** What to measure next. It is a POST because it draws; it records nothing, here or there, so a repeat does no harm. */
export const measureNextHandler = asyncHandler((req, res) => relayWhole(req, res, "what to measure next", () => {
  const read = measureBody.safeParse(req.body ?? {});
  if (!read.success) throw new Refused("a list of repairs with a sum in digits, its currency and one to five years, or neither");
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/measure-next/`, asked: { body: read.data, withinMs: QUESTION_WITHIN_MS } };
}));

const companyBody = z.object({
  scenarios: z.array(uuid).min(1).max(50), why: words, currency, seed: z.literal(7), policy: z.literal("standard_100k"),
  causes: z.array(z.object({ name: words, kind: z.string().regex(/^[a-z_]{1,40}$/), because: words, scenarios: z.array(uuid).min(2).max(50) }).strict()).max(10).optional(),
  line: z.object({ chance: decimal, amount: decimal, currency, measure: z.enum(["before_insurance", "after_insurance"]), why: words, from: day }).strict().optional(),
}).strict();
const learningBody = z.object({
  figure: z.string().min(1).max(200), choice: z.enum(["taken", "left"]), because: words, digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  from: day.optional(), to: day.optional(), watched_because: words.optional(), earlier_because: words.optional(),
}).strict();
const HOW = z.enum(["hardly", "clearly", "strongly"]), figure = z.string().min(1).max(200);
const togetherBody = z.object({ links: z.array(z.object({ figures: z.array(figure).min(2).max(16), how: HOW, because: words }).strict()).min(1).max(40) }).strict();

export const writeCompanyHandler = stated("a figure of several systems", companyBody, D, (of) => `/api/assurance/deployments/${of.uuid}/economics/company/`, "loss_company_total_drawn", { same: true, withinMs: QUESTION_WITHIN_MS });
export const confirmCompanyHandler = stated("a confirmation", confirmBody, { ...D, total: UUID }, (of) => `/api/assurance/deployments/${of.uuid}/economics/company/${of.total}/confirm/`, "loss_company_line_confirmed");
export const writeLearningHandler = stated("a decision about a proposal", learningBody, { ...D, scenario: UUID }, (of) => `/api/assurance/deployments/${of.uuid}/economics/scenarios/${of.scenario}/learning/`, "loss_learning_decided");
export const writeTogetherHandler = stated("a statement of what rises together", togetherBody, { ...D, scenario: UUID }, (of) => `/api/assurance/deployments/${of.uuid}/economics/scenarios/${of.scenario}/together/`, "loss_costs_together_stated", { same: true });
