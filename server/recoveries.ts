/**
 * The dashboard's way to an incident's way back to service, and to the retests that are owed
 * (athena-backend assurance/records/recoveries.py, recovery_reads.py and result_parts.py). Each
 * path below is under /api/assurance/deployments/<d>/, here and there:
 *
 *   GET  recoveries[?finding=&offset=]       the eight gates of each incident, whether service is back,
 *                                            whether remote control is trusted, and the steps of the work
 *   GET  recoveries/<f>/text                 one incident as a page of plain text, to read or print
 *   GET  result-parts                        which part each result rests on, and the retests that are owed
 *   POST recoveries                          one person's word on one part of one incident
 *   POST recoveries/<f>/acts                 a gate that is not open is accepted, or a step was done
 *   POST result-parts/owners                 who does a retest, and by which day
 *
 * READ AS SERVED: an answer goes to the browser as the backend's bytes, whole or not at all, as the
 * signed-in person (server/economics.ts `relayWhole`, `relayText`). Whether service may be called back
 * is the backend's alone to say: nothing here works it out.
 *
 * THREE WRITES, each sent once and as the person (server/assurance-records.ts `write`). Their form is
 * checked here; who may write, and that whoever wrote a word does not accept its gate, is the backend's
 * alone to decide, and its refusal is passed on in its words. An answer that does not come is "not
 * known", never "refused".
 *
 * IT BRINGS NOTHING BACK: no service, no access and no remote control. A record says what people decided.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read has a time of its own that
 * ends before the read deadline laid on every `/api/assurance` read (server/routes.ts), which ends it
 * in any case. No file a stop goes through imports this one
 * (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import { z } from "zod";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayText, relayWhole } from "./economics";

/** How long the backend may take to begin its answer: less than the read deadline (READ_DEADLINE_MS). */
const WITHIN_MS = 12_000;
/** The largest body the backend takes for a record (api.py MAX_BODY_BYTES). */
const BODY_MOST = 64 * 1024;

// Registered in server/routes.ts, behind its guards and its read deadline.
export const recoveriesHandler = asyncHandler((req, res) => relayWhole(req, res, "the way back to service", () => {
  const query = filtersOf(req, { finding: UUID });
  return { path: `/api/assurance/deployments/${deployment(req)}/recoveries/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const recoveryTextHandler = asyncHandler((req, res) => relayText(req, res, "the way back to service as text", () => {
  if (!UUID.test(req.params.finding)) throw new Refused("an incident is one uuid, lowercase");
  return { path: `/api/assurance/deployments/${deployment(req)}/recoveries/${req.params.finding}/text/`, withinMs: WITHIN_MS };
}));
export const resultPartsHandler = asyncHandler((req, res) => relayWhole(req, res, "the retests that are owed", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/result-parts/`, asked: { withinMs: WITHIN_MS } })));

const words = z.string().trim().min(1).max(1000), most = 30;
const account = z.string().regex(/^user:[1-9][0-9]{0,17}$/);
const GATES = ["authority", "preservation", "scope", "explanation", "repair_plan", "validation", "execution", "restoration"] as const;
/** What a word rests on: a record of the backend's by its kind and number, or a thing held elsewhere, in words. */
const rests = z.array(z.object({ kind: z.string().regex(/^[a-z_]{1,40}$/), ref: z.string().trim().min(1).max(300) }).strict()).min(1).max(10);
const texts = (least: number) => z.array(words).min(least).max(most);
const documents = z.union([
  z.object({ in_charge: account, may: texts(1), may_not: texts(0), stops_when: texts(1) }).strict(),
  z.object({ kept: z.array(z.object({ what: words, where: words }).strict()).min(1).max(most), not_kept: z.array(z.object({ what: words, why: words }).strict()).max(most) }).strict(),
  z.object({ facts: z.array(z.object({ text: words, rests_on: rests }).strict()).min(1).max(most), guesses: z.array(z.object({ text: words, would_settle: words }).strict()).max(most) }).strict(),
  z.object({ steps: z.array(z.object({ what: z.string().trim().min(1).max(200), gate: z.enum(GATES).nullable() }).strict()).min(1).max(most) }).strict(),
]);
const wordBody = z.object({
  finding: z.string().regex(UUID), part: z.enum([...GATES, "service", "remote_control", "runbook"]),
  says: z.enum(["open", "not_open", "not_known", "back", "not_back", "trusted", "not_trusted", "none", "in_order"]),
  why: words.nullable(), supersedes: z.string().regex(RECORD_DIGEST).nullable(), document: documents.nullable(), rests_on: rests.nullable(), owner: account.nullable(),
}).strict();
const actBody = z.discriminatedUnion("act", [
  z.object({ act: z.literal("accept_gate"), subject: z.enum(GATES), why: words, until: z.string().datetime() }).strict(),
  z.object({ act: z.literal("step_done"), subject: z.string().min(1).max(200), said: words.nullable() }).strict(),
]);
const ownerBody = z.object({
  owed: z.string().regex(/^[a-z_]{1,40}$/), ref: z.string().regex(UUID), owner: account, due_on: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/), why: words.nullable(),
}).strict();

/** The body without what is null, so the backend reads it as not given. */
const given = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

export const writeWordHandler = asyncHandler(async (req, res) => {
  const read = wordBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not a word on a recovery as this console writes one");
  const body = given(read.data);
  if (Buffer.byteLength(JSON.stringify(body)) > BODY_MOST) return malformed(res, "a word is at most 64 KB");
  const { finding, part, says, supersedes } = read.data;
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/recoveries/`, body, { action: "recovery_word_recorded", details: { finding, part, says, supersedes }, quote: true });
});

export const writeRecoveryActHandler = asyncHandler(async (req, res) => {
  const read = actBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !UUID.test(req.params.finding) || !read.success) return malformed(res, "this is neither the acceptance of a gate nor a step as this console sends one");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/recoveries/${req.params.finding}/acts/`, given(read.data),
    { action: "recovery_act_recorded", details: { finding: req.params.finding, act: read.data.act, subject: read.data.subject }, quote: true });
});

export const writeRetestOwnerHandler = asyncHandler(async (req, res) => {
  const read = ownerBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this does not name who does a retest, and by which day");
  const { owed, ref, owner, due_on } = read.data;
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/result-parts/owners/`, given(read.data), { action: "retest_owner_recorded", details: { owed, ref, owner, due_on }, quote: true });
});
