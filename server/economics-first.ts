/**
 * The dashboard's way to a first answer without an expert, and to the values that come from outside
 * (athena-backend assurance/economics: first_answer_api.py and reading/starting_api.py, used_api.py).
 * Each path is under /api/assurance/, here and there:
 *
 *   GET, POST deployments/<d>/economics/money-places          where money moves by what is recorded, and a place taken or dropped
 *   GET, POST deployments/<d>/economics/guided                the ready scenarios and the rounds of questions, and a new round
 *   GET       deployments/<d>/economics/guided/<g>            its questions, its answers, what is missing, and the draft
 *   POST      deployments/<d>/economics/guided/<g>/answers    one answer: a range, a figure from records, or "not known"
 *   POST      deployments/<d>/economics/guided/<g>/confirm    the draft that was read, by its digest, becomes a scenario
 *   POST      deployments/<d>/economics/scenarios/<s>/simulate                 one run of a scenario: the first range
 *   GET       deployments/<d>/economics/scenarios/<s>/outside-values           newer starting values, and stated prices beside the published
 *   POST      deployments/<d>/economics/scenarios/<s>/outside-values/worth     what a newer value would change: drawn, and nothing recorded
 *   GET, POST economics/range-practice                        ten questions of general knowledge, and the person's own results
 *   GET       economics/starting-values                       the release of starting values in force, or that there is none
 *
 * READ AS SERVED, whole or not at all, as the signed-in person (server/economics.ts `relayWhole`).
 * Nothing here adds up, rounds or judges a figure. A figure goes on as the text that was typed; a
 * JSON number is refused here. Who writes is Athena-Backend's to say, and its refusal is passed on
 * in its own words.
 *
 * A PRACTICE IS THE PERSON'S OWN. This console keeps no line of it: its activity log is read by
 * others, and that somebody practised, or how it went, is no act on a record.
 *
 * WHAT IT DOES NOT DO: it makes, confirms and withdraws no release of starting values, takes no
 * value over and states no price. Those are recorded on Athena-Backend.
 *
 * SAFETY: a run here is arithmetic and scans nothing. None of these is a stop and none is on a
 * stop's path. No file a stop goes through imports this one
 * (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import { z } from "zod";
import { NAME_OF_A_FIGURE, UUID, deployment, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";
import { D, currency, decimal, scenario, stated, uuid, words } from "./economics-stated";

/** The time one run may take: the backend's own (report_api.REQUEST_BUDGET_SECONDS), and a little for the way. */
const RUN_WITHIN_MS = 130_000;
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const moneyPlacesHandler = asyncHandler((req, res) => relayWhole(req, res, "where money moves", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/money-places/` })));
export const guidedHandler = asyncHandler((req, res) => relayWhole(req, res, "the rounds of questions", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/guided/` })));
export const guidedRoundHandler = asyncHandler((req, res) => relayWhole(req, res, "this round of questions", () => {
  if (!UUID.test(req.params.guide)) throw new Refused("a round is one uuid, lowercase");
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/guided/${req.params.guide}/` };
}));
export const rangePracticeHandler = asyncHandler((req, res) => relayWhole(req, res, "your practice", () =>
  ({ path: "/api/assurance/economics/range-practice/" })));
export const startingValuesHandler = asyncHandler((req, res) => relayWhole(req, res, "the starting values", () =>
  ({ path: "/api/assurance/economics/starting-values/" })));
export const outsideValuesHandler = asyncHandler((req, res) => relayWhole(req, res, "the values from outside in this scenario", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/outside-values/` })));

const worthBody = z.object({ figure: z.string().min(1).max(200), seed: z.literal(7), policy: z.enum(["quick_10k", "standard_100k"]) }).strict();
/** What a newer value would change. It is a POST because it draws; it records nothing, here or there. */
export const outsideWorthHandler = asyncHandler((req, res) => relayWhole(req, res, "what the newer value would change", () => {
  const read = worthBody.safeParse(req.body ?? {});
  if (!read.success) throw new Refused("one figure of the scenario by its name");
  return { path: `/api/assurance/deployments/${deployment(req)}/economics/scenarios/${scenario(req)}/outside-values/worth/`, asked: { body: read.data, withinMs: RUN_WITHIN_MS } };
}));

const placeBody = z.object({ place: digest, record_digest: digest, choice: z.enum(["taken", "dropped"]), reason: words }).strict();
const roundBody = z.object({ pack: z.string().regex(/^[a-z0-9][a-z0-9./_-]{0,99}$/), template: z.string().regex(NAME_OF_A_FIGURE), currency, title: z.string().trim().min(1).max(200), place: digest.optional() }).strict();
const question = z.string().regex(NAME_OF_A_FIGURE);
const answerBody = z.union([
  z.object({ question, low: decimal, high: decimal, likeliest: decimal, surprised_outside: z.boolean() }).strict(),
  z.object({ question, exact: decimal, stands_in: z.string().trim().min(1).max(300) }).strict(),
  z.object({ question, not_known: z.enum(["leave_open", "starting_value"]) }).strict(),
]);
const draftBody = z.object({ digest, part: uuid, finding: uuid }).strict();
const runBody = z.object({ seed: z.literal(7), policy: z.literal("quick_10k") }).strict();
const G = { ...D, guide: UUID };

export const decidePlaceHandler = stated("a decision about a place", placeBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/money-places/`, "loss_money_place_decided");
export const beginGuidedHandler = stated("a round of questions", roundBody, D, (at) => `/api/assurance/deployments/${at.uuid}/economics/guided/`, "loss_questions_begun", { numbered: "round" });
export const answerGuidedHandler = stated("an answer", answerBody, G, (at) => `/api/assurance/deployments/${at.uuid}/economics/guided/${at.guide}/answers/`, "loss_question_answered", { numbered: "round" });
export const confirmGuidedHandler = stated("a confirmation of a draft", draftBody, G, (at) => `/api/assurance/deployments/${at.uuid}/economics/guided/${at.guide}/confirm/`, "loss_draft_confirmed", { numbered: "round" });
export const runScenarioHandler = stated("a run", runBody, { ...D, scenario: UUID }, (at) => `/api/assurance/deployments/${at.uuid}/economics/scenarios/${at.scenario}/simulate/`, "loss_scenario_run", { same: true, withinMs: RUN_WITHIN_MS });

const practiceBody = z.record(z.string().regex(/^[a-z_]{1,40}$/), z.object({ low: decimal, high: decimal }).strict()).refine((given) => Object.keys(given).length === 10);
/** One practice, marked by Athena-Backend for the person alone: no line of it is kept here. */
export const practiseHandler = asyncHandler(async (req, res) => {
  const read = practiceBody.safeParse(req.body ?? {});
  if (!read.success) return void res.status(400).json({ error: "Nothing was sent: a practice is a low and a high end for each of the ten questions, in digits alone", code: "refused_here" });
  await write(req, res, "/api/assurance/economics/range-practice/", read.data, { action: null, quote: true });
});
