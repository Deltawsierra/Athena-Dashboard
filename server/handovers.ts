/**
 * The dashboard's way to what Athena and Achilles hand each other about one deployment (athena-backend
 * assurance/handovers/views.py). Each path below is under /api/assurance/deployments/<d>/ here, and under
 * /api/handovers/deployments/<d>/ there:
 *
 *   GET  handovers[?before=]                      the weak spots, the latest first, and how each shared system was read
 *   GET  achilles-scan-results                     the signed results that came in, under /api/assurance/ there too
 *   GET  handovers/offers                         what can be drafted from, and the closed lists for the choosers
 *   GET  handovers/<h>                            one weak spot, with every document
 *   GET  handovers/<h>/words[?document=]          a whole document in words; without one, the draft that stands now
 *   POST handovers/drafts                         {pair, finding[, kind][, place]}
 *   POST handovers/<h>/hand-over                  {draft}: yes to the draft of that number, and to no other
 *   POST handovers/<h>/take-back | take-on        {document}
 *   POST handovers/<h>/not-for-us                 {document, why}
 *   POST handovers/<h>/answer                     {way_in[, finding][, repair_class][, repair_at]}
 *
 * READ AS SERVED, as the signed-in person (server/economics.ts `relayWhole`). EACH STEP is sent once and as the
 * person. Its form is checked here; who may take it, and whether it may be taken now, is Athena-Backend's to say, and
 * its words are passed on. Three things can come of it: done, not done, or not known. "Done" with a weak spot that
 * could not be read back is still done: whoever is told otherwise says yes a second time.
 *
 * IT STARTS NOTHING: no scan, no repair. It closes no finding and moves no release.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read is under the read deadline laid on every
 * `/api/assurance` read. While the kill switch is engaged each step is refused, but for a yes that is taken back: that
 * only takes away (server/routes.ts `killSwitchClass`). No file a stop goes through imports this one
 * (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { UUID, deployment, malformed } from "./assurance-records";
import { actor, asyncHandler } from "./auth";
import { ControlPlaneSignInRequired, ControlPlaneUnanswered, ControlPlaneUnavailable, body as quoted, call, jsonOf } from "./control-plane";
import { Refused, relayWhole } from "./economics";
import { readWithin } from "./read-deadline";
import { storage } from "./storage-unified";

/** How long the backend may take to begin its answer: it asks the engine first. Less than the read deadline (READ_DEADLINE_MS). */
export const WITHIN_MS = 15_000;
/** How long the words of an answer that has begun may take: a step never holds the browser's connection for longer than the two together. */
const WORDS_MS = 5_000;

const handover = (req: Request): string => {
  if (!UUID.test(req.params.handover)) throw new Refused("a weak spot is named by one uuid, lowercase");
  return req.params.handover;
};
/** One query of the request, once and in its form, as the backend takes it. */
function asked(req: Request, name: string, form: RegExp): string {
  const value = req.query[name];
  if (value === undefined) return "";
  if (typeof value !== "string" || !form.test(value)) throw new Refused(`${name} is one that Athena-Backend takes, named once`);
  return `?${name}=${encodeURIComponent(value)}`;
}

export const listHandler = asyncHandler((req, res) => relayWhole(req, res, "what Athena and Achilles handed each other", () => {
  const query = asked(req, "before", /^[0-9]{1,18}$/);
  return { path: `/api/handovers/deployments/${deployment(req)}/${query}`, asked: { withinMs: WITHIN_MS } };
}));
/** The signed results this deployment took in, each with the contract it names (athena-backend assurance/achilles_results.py). */
export const signedResultsHandler = asyncHandler((req, res) => relayWhole(req, res, "the signed results", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/achilles-scan-results/`, asked: { withinMs: WITHIN_MS } })));
export const offersHandler = asyncHandler((req, res) => relayWhole(req, res, "what can be handed over", () =>
  ({ path: `/api/handovers/deployments/${deployment(req)}/offers/`, asked: { withinMs: WITHIN_MS } })));
export const handoverHandler = asyncHandler((req, res) => relayWhole(req, res, "this weak spot", () =>
  ({ path: `/api/handovers/deployments/${deployment(req)}/${handover(req)}/`, asked: { withinMs: WITHIN_MS } })));
export const wordsHandler = asyncHandler((req, res) => relayWhole(req, res, "the document in words", () => {
  const query = asked(req, "document", RECORD_DIGEST);
  return { path: `/api/handovers/deployments/${deployment(req)}/${handover(req)}/words/${query}`, asked: { withinMs: WITHIN_MS } };
}));

const word = z.string().regex(/^[a-z_]{1,60}$/), uuid = z.string().regex(UUID), document = z.string().regex(RECORD_DIGEST);
const STEPS = {
  "hand-over": z.object({ draft: z.number().int().positive() }).strict(),
  "take-back": z.object({ document }).strict(),
  "take-on": z.object({ document }).strict(),
  "not-for-us": z.object({ document, why: word }).strict(),
  answer: z.object({ way_in: word, finding: uuid.optional(), repair_class: word.optional(), repair_at: z.string().datetime({ offset: true }).optional() }).strict(),
} as const;
const draftBody = z.object({ pair: uuid, finding: uuid, kind: word.optional(), place: word.optional() }).strict();

const notKnown = (res: Response, status: number | null) => void res.status(503).json({
  error: `whether it was done is not known (${status === null ? "no answer came" : `Athena-Backend answered ${status}`}): read it again before sending it again`,
  code: "outcome_unknown", done: null, backendStatus: status,
});

type Answer = Record<string, unknown>;
/** What a step is of: which answer can be read back, and what the line of it here names. */
export interface Of { whole: (answer: Answer) => boolean; line: (answer: Answer | null) => { entityType: string; entityId: string | null; details: Record<string, unknown> } }
const threadIn = (answer: Answer | null): Answer | null => (typeof answer?.thread === "object" ? answer.thread as Answer | null : null);
const ofAWeakSpot = (req: Request): Of => ({
  whole: (answer) => threadIn(answer) !== null,
  line: (answer) => {
    const made = threadIn(answer)?.handover;
    return { entityType: "assurance_deployment", entityId: req.params.uuid, details: { handover: req.params.handover ?? (typeof made === "string" ? made : null) } };
  },
});

/** One step, sent once. `done` true, false or null (not known) is in every answer. */
export async function take(req: Request, res: Response, path: string, body: object, step: string, of: Of = ofAWeakSpot(req)): Promise<void> {
  let upstream: globalThis.Response;
  try {
    upstream = await call(path, { method: "POST", body: JSON.stringify(body), timeoutMs: WITHIN_MS });
  } catch (cause) {
    if (cause instanceof ControlPlaneSignInRequired) return void res.status(503).json({ error: cause.message, code: cause.code, done: false });
    // Sent, and no answer came back: it may have been done.
    if (cause instanceof ControlPlaneUnanswered) return notKnown(res, null);
    if (cause instanceof ControlPlaneUnavailable) return void res.status(503).json({ error: cause.message, code: "backend_unavailable", done: false });
    throw cause;
  }
  const { status } = upstream;
  if (status === 200 || status === 201) {
    // Done, whatever becomes of its answer or of the line here.
    const read: unknown = await readWithin(WORDS_MS, () => jsonOf(upstream)).catch(() => null);
    const answer = read !== null && typeof read === "object" && !Array.isArray(read) ? read as Answer : null, { details, ...line } = of.line(answer);
    storage.createActivityLog({ action: "handover_step", ...line, details: { step, ...details }, ...actor(req) })
      .catch((cause: unknown) => console.error(`[handovers] ${step} was done at Athena-Backend, and the line of it here was not written: ${cause instanceof Error ? cause.message : String(cause)}`));
    return void res.status(status).json({ done: true, answer: answer !== null && of.whole(answer) ? answer : null });
  }
  let said: { detail?: unknown; code?: unknown; stopped?: unknown } = {};
  try { said = (JSON.parse(await readWithin(WORDS_MS, () => quoted(upstream))) ?? {}) as typeof said; } catch { said = {}; }
  const detail = typeof said.detail === "string" ? said.detail : null;
  if (status === 401) return void res.status(503).json({ error: "Athena-Backend did not take your sign-in: sign in to it again", code: "backend_sign_in_required", done: false });
  // Its 503 says itself that nothing was done. One without its words is somebody else's, and says nothing.
  if ([400, 403, 404, 409, 422].includes(status) || (status === 503 && detail !== null)) {
    return void res.status(status).json({
      error: `Athena-Backend did not do it: ${detail ?? `it answered ${status} and did not say why`}`, said: detail, done: false, backendStatus: status,
      ...(typeof said.code === "string" ? { code: said.code } : {}), ...("stopped" in said ? { stopped: said.stopped === true ? true : null } : {}),
    });
  }
  notKnown(res, status);
}

export const draftHandler = asyncHandler(async (req, res) => {
  const read = draftBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "a draft names one shared system and one finding");
  await take(req, res, `/api/handovers/deployments/${req.params.uuid}/drafts/`, read.data, "draft");
});
export const stepHandler = asyncHandler(async (req, res) => {
  const { uuid: of, handover: about, step } = req.params;
  if (!Object.hasOwn(STEPS, step)) return void res.status(404).json({ error: "There is no such step", code: "refused_here", done: false });
  const read = STEPS[step as keyof typeof STEPS].safeParse(req.body ?? {});
  if (!UUID.test(of) || !UUID.test(about) || !read.success) return malformed(res, "this is not a step as this console sends one");
  await take(req, res, `/api/handovers/deployments/${of}/${about}/${step}/`, read.data, step);
});
