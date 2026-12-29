/**
 * The dashboard's way to what Athena learned from the weak spots that were handed over and answered (athena-backend
 * assurance/handovers/learned.py):
 *
 *   GET  /api/assurance/learned                                       the lessons, what is held, and whether it helped
 *   POST /api/assurance/learned/set-aside | count-again               {reason}, or {reason, kind, place, name} for one.
 *                                                                     Its first is the backend's `hold`
 *   GET  /api/assurance/deployments/<d>/handovers/learned             this system's own counts, and its customer's yes
 *   POST /api/assurance/deployments/<d>/handovers/learned/allow       {contract}
 *   POST /api/assurance/deployments/<d>/handovers/learned/take-back   {}
 *   GET  /api/assurance/deployments/<d>/handovers/proposed?kind=&place=
 *
 * READ AS SERVED, whole or not at all, as the signed-in person; each step is sent once (server/handovers.ts `take`).
 * Who may read and who may write is Athena-Backend's to say, and its words are passed on, those of a 503 too.
 *
 * IT STARTS NOTHING: no check, no repair. A lesson changes an order in which things are proposed, and nothing else.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. The reads are under the read deadline laid on every
 * `/api/assurance` read. While the kill switch is engaged each step is refused, but for a customer's yes that is
 * taken back: that only takes away (server/routes.ts `killSwitchClass`).
 */
import { z } from "zod";
import { UUID, deployment, malformed } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";
import { WITHIN_MS, take, type Of } from "./handovers";

const asked = { withinMs: WITHIN_MS, itsWords: true };
const WORD = /^[a-z_]{1,60}$/;
/** The weak spot that is asked for. A word that is left out is left out there too: Athena-Backend reads it as not known. */
function weakSpot(query: Record<string, unknown>): string {
  const words = (["kind", "place"] as const).flatMap((name) => {
    const value = query[name];
    if (value === undefined) return [];
    if (typeof value !== "string" || !WORD.test(value)) throw new Refused(`${name} is one word of Athena-Backend's list, named once`);
    return [`${name}=${value}`];
  });
  return words.length === 0 ? "" : `?${words.join("&")}`;
}

export const lessonsHandler = asyncHandler((req, res) => relayWhole(req, res, "what was learned", () => ({ path: "/api/handovers/learned/", asked })));
export const ofTheSystemHandler = asyncHandler((req, res) => relayWhole(req, res, "what this system's own tries came to", () =>
  ({ path: `/api/handovers/deployments/${deployment(req)}/learned/`, asked })));
export const proposedHandler = asyncHandler((req, res) => relayWhole(req, res, "the proposed order", () => {
  const query = weakSpot(req.query);
  return { path: `/api/handovers/deployments/${deployment(req)}/proposed/${query}`, asked };
}));

// How long a reason or a contract's name may be is Athena-Backend's to say, in its own words. These bounds only keep a book out.
const reason = z.string().max(2_000), word = z.string().regex(WORD);
const note = z.union([z.object({ reason }).strict(), z.object({ reason, kind: word, place: word, name: word }).strict()]);
const NOTES = { "set-aside": "/api/handovers/learned/hold/", "count-again": "/api/handovers/learned/count-again/" } as const;
const YES = { allow: z.object({ contract: z.string().max(500) }).strict(), "take-back": z.object({}).strict() } as const;

export const noteHandler = asyncHandler(async (req, res) => {
  const { step } = req.params;
  if (!Object.hasOwn(NOTES, step)) return void res.status(404).json({ error: "There is no such step", code: "refused_here", done: false });
  const read = note.safeParse(req.body ?? {});
  if (!read.success) return malformed(res, "a step on a lesson has a reason, and names one lesson whole or none");
  const { reason: _why, ...lesson } = read.data;
  const of: Of = { whole: (answer) => Array.isArray(answer.lessons), line: () => ({ entityType: "lessons", entityId: null, details: { lesson: Object.keys(lesson).length === 0 ? "all" : lesson } }) };
  await take(req, res, NOTES[step as keyof typeof NOTES], read.data, step, of);
});

export const yesHandler = asyncHandler(async (req, res) => {
  const { uuid, step } = req.params;
  if (!Object.hasOwn(YES, step)) return void res.status(404).json({ error: "There is no such step", code: "refused_here", done: false });
  const read = YES[step as keyof typeof YES].safeParse(req.body ?? {});
  if (!UUID.test(uuid) || !read.success) return malformed(res, "a yes names its contract, and taking it back names nothing");
  const of: Of = { whole: (answer) => "allowed" in answer, line: () => ({ entityType: "assurance_deployment", entityId: uuid, details: { learning: true } }) };
  await take(req, res, `/api/handovers/deployments/${uuid}/learned/${step}/`, read.data, step, of);
});
