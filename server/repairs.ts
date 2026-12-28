/**
 * The dashboard's way to the plan of a repair, and to what was looked at (athena-backend
 * assurance/records/repair_plans.py, repair_tries.py and stages.py). Each path below is under
 * /api/assurance/deployments/<d>/, here and there:
 *
 *   GET  repair-plans[?finding=&offset=]     every version of each plan, the newest first, each with
 *                                            whether the repair may be called done and what is missing
 *   GET  repair-plans/<p>/text               one version as a page of plain text, to read or print
 *   GET  repair-tries[?finding=&offset=]     what a runner sent after each repair
 *   GET  stage-coverage                      each running copy, and which of its stages were looked at
 *   POST repair-plans                        the next version of a plan
 *   POST repair-plans/<p>/acts               a yes, that a thing is so, or that an access was taken back
 *
 * READ AS SERVED: an answer goes to the browser as the backend's bytes, whole or not at all, as the
 * signed-in person (server/economics.ts `relayWhole`, `relayText`). Whether a repair may be called
 * done is the backend's alone to say: nothing here works it out, and nothing here closes a finding.
 *
 * TWO WRITES, each sent once and as the person (server/assurance-records.ts `write`). Their form is
 * checked here; who may write a plan or say yes to one is the backend's alone to decide, by what the
 * person is there and not by their role on this console, and its refusal is passed on in its words.
 * An answer that does not come is "not known", never "refused".
 *
 * IT TAKES NO ACCESS BACK: that an access was taken back is a person's word, recorded.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read is answered 504 at the
 * read deadline laid on every `/api/assurance` read (server/routes.ts): the backend is given longer
 * than that, so the deadline is what ends it. No file a stop goes through imports this one
 * (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import { z } from "zod";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayText, relayWhole } from "./economics";

/** Longer than the read deadline, which then answers for the read. */
const WITHIN_MS = 30_000;
/** The largest body the backend takes for a record (api.py MAX_BODY_BYTES). */
const BODY_MOST = 64 * 1024;

// Registered in server/routes.ts, behind its guards and its read deadline.
export const repairPlansHandler = asyncHandler((req, res) => relayWhole(req, res, "the plans of the repairs", () => {
  const query = filtersOf(req, { finding: UUID });
  return { path: `/api/assurance/deployments/${deployment(req)}/repair-plans/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const repairPlanTextHandler = asyncHandler((req, res) => relayText(req, res, "the plan of a repair as text", () => {
  if (!UUID.test(req.params.plan)) throw new Refused("a plan is one uuid, lowercase");
  return { path: `/api/assurance/deployments/${deployment(req)}/repair-plans/${req.params.plan}/text/`, withinMs: WITHIN_MS };
}));
export const repairTriesHandler = asyncHandler((req, res) => relayWhole(req, res, "what was tried after the repairs", () => {
  const query = filtersOf(req, { finding: UUID });
  return { path: `/api/assurance/deployments/${deployment(req)}/repair-tries/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const stageCoverageHandler = asyncHandler((req, res) => relayWhole(req, res, "what was looked at", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/stage-coverage/`, asked: { withinMs: WITHIN_MS } })));

const words = z.string().trim().min(1).max(1000), line = z.string().trim().min(1).max(500), most = 30;
const account = z.string().regex(/^user:[1-9][0-9]{0,17}$/);
const planBody = z.object({
  finding: z.string().regex(UUID), supersedes: z.string().regex(RECORD_DIGEST).nullable(), why: words.nullable(),
  changes: z.array(z.object({ what: words, how: words }).strict()).min(1).max(most),
  repairs_by: account, answers_by: account,
  before: z.array(words).max(most), access: z.array(z.object({ what: words, held_by: words }).strict()).max(most),
  attack: line, ordinary_work: z.array(line).min(1).max(most), way_back: words,
}).strict().refine((one) => (one.supersedes === null) === (one.why === null));

const said = words.nullable(), digest = z.string().regex(RECORD_DIGEST), item = z.number().int().min(1).max(most);
/** A yes is to the whole version; the other two name one thing of it by its place. */
const actBody = z.discriminatedUnion("act", [
  z.object({ act: z.literal("approve"), plan: digest, said }).strict(),
  z.object({ act: z.literal("holds"), plan: digest, item, said }).strict(),
  z.object({ act: z.literal("taken_back"), plan: digest, item, said }).strict(),
]);

/** The body without what is null, so the backend reads it as not given. */
const given = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

export const writePlanHandler = asyncHandler(async (req, res) => {
  const read = planBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not a plan as this console writes one");
  const body = given(read.data);
  if (Buffer.byteLength(JSON.stringify(body)) > BODY_MOST) return malformed(res, "a plan is at most 64 KB");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/repair-plans/`, body,
    { action: "repair_plan_recorded", details: { finding: read.data.finding, supersedes: read.data.supersedes }, quote: true });
});

export const writePlanActHandler = asyncHandler(async (req, res) => {
  const read = actBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !UUID.test(req.params.plan) || !read.success) return malformed(res, "this is not a word on a plan as this console sends one");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/repair-plans/${req.params.plan}/acts/`, given(read.data),
    { action: "repair_plan_act_recorded", details: { plan: req.params.plan, act: read.data.act, digest: read.data.plan, ...("item" in read.data ? { item: read.data.item } : {}) }, quote: true });
});
