/**
 * The dashboard's way to incidents in our own products, to who was behind one, to the connections into a
 * deployment, and to what Athena-Backend's gateway does with a route when it gets no answer (athena-backend
 * assurance/records/own_incidents.py, attribution.py, connections.py and audit/gateway_routes_api.py). Each path
 * is under /api/assurance/deployments/<d>/, here and there, but the last two:
 *
 *   GET  own-incidents[?offset=]             eight stages, each said by itself, and what did not report
 *   GET  own-incidents/<i>/text              one of them as plain text
 *   GET  attributions[?finding=|?own_incident=]   five steps to a person, each on evidence of its own
 *   GET  connections                         the ways in that people listed, and which were looked at
 *   POST own-incidents                       an incident is opened, or one stage of it is said
 *   POST attributions                        one step is named, said to be not known, or withdrawn
 *   POST attributions/yes                    a second person's yes to recording the name of a person
 *   GET  /api/assurance/gateway/routes       -> /api/audit/gateway/routes/
 *   POST /api/assurance/gateway/routes
 *
 * READ AS SERVED: an answer goes to the browser as the backend's bytes, whole or not at all, as the signed-in
 * person (server/economics.ts `relayWhole`). Whether a person's name may be read is the backend's alone to say: it
 * serves one to an administrator there, and only under another person's yes.
 *
 * EACH WRITE is sent once and as the person (server/assurance-records.ts `write`). Its form is checked here; who
 * may write, whether evidence is fresh, and that the second person is a second one, is the backend's to decide,
 * and its refusal is passed on in its words. An answer that does not come is "not known", never "refused".
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read has a time of its own that ends before
 * the read deadline laid on every `/api/assurance` read. A choice for a route is never one for a route with a stop
 * on it: the backend takes none. No file a stop goes through imports this one.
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

export const gatewayRoutesHandler = asyncHandler((req, res) => relayWhole(req, res, "what each route does without an answer", () =>
  ({ path: "/api/audit/gateway/routes/", asked: { withinMs: WITHIN_MS } })));
export const ownIncidentsHandler = asyncHandler((req, res) => relayWhole(req, res, "the incidents in our own products", () => {
  const query = filtersOf(req, {});
  return { path: `/api/assurance/deployments/${deployment(req)}/own-incidents/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const ownIncidentTextHandler = asyncHandler((req, res) => relayText(req, res, "the incident as text", () => {
  if (!UUID.test(req.params.incident)) throw new Refused("an incident is one uuid, lowercase");
  return { path: `/api/assurance/deployments/${deployment(req)}/own-incidents/${req.params.incident}/text/`, withinMs: WITHIN_MS };
}));
export const attributionsHandler = asyncHandler((req, res) => relayWhole(req, res, "who was behind an incident", () => {
  const query = filtersOf(req, { finding: UUID, own_incident: UUID });
  return { path: `/api/assurance/deployments/${deployment(req)}/attributions/${query}`, asked: { withinMs: WITHIN_MS } };
}));
export const connectionsHandler = asyncHandler((req, res) => relayWhole(req, res, "the connections into this deployment", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/connections/`, asked: { withinMs: WITHIN_MS } })));

const words = z.string().trim().min(1).max(1000), uuid = z.string().regex(UUID), digest = z.string().regex(RECORD_DIGEST).nullable();
const OURS = ["gateway", "backend", "engine", "worker", "console", "collector", "signing_key", "library", "other"] as const;
const STAGES = ["suspected", "seen", "attempted", "done", "stopped", "contained", "checked", "back_in_service"] as const;
const evidence = z.object({
  what: words, operation: z.string().min(1).max(200), generation: z.number().int().min(0),
  observed_at: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/), from_cache: z.boolean(),
}).strict();
const incidentBody = z.union([
  z.object({ incident: z.null(), part: z.literal("incident"), says: z.literal("opened"), document: z.object({ title: z.string().trim().min(1).max(200), ours: z.enum(OURS), name: z.string().trim().min(1).max(200) }).strict(), why: z.literal(""), supersedes: z.null() }).strict(),
  z.object({ incident: uuid, part: z.enum(STAGES), says: z.literal("reached"), document: z.object({ what: words, at: z.string().datetime().nullable(), evidence: z.array(evidence).max(10) }).strict(), why: z.string().max(1000), supersedes: digest }).strict(),
  z.object({ incident: uuid, part: z.enum(STAGES), says: z.enum(["not_reached", "not_known"]), why: words, supersedes: digest }).strict(),
]);
const subject = z.object({ kind: z.enum(["finding", "own_incident"]), ref: uuid }).strict();
const stepBody = z.object({
  subject, step: z.enum(["address", "account", "tool", "group", "person"]), says: z.enum(["named", "not_known", "withdrawn"]), value: z.string().trim().min(1).max(300).optional(),
  evidence: z.array(z.object({ needs: z.string().regex(/^[a-z_]{1,40}$/), kind: z.literal("elsewhere"), ref: z.string().trim().min(1).max(300) }).strict()).max(5).optional(), why: z.string().trim().max(1000), supersedes: digest,
}).strict();
const yesBody = z.object({ subject, to: z.literal("name_a_person"), why: words, until: z.string().datetime() }).strict();
/** The body without what is null or empty, so the backend reads it as not given. */
const given = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null && value !== ""));
const routeBody = z.object({ route: z.string().trim().min(1).max(200), method: z.string().regex(/^[A-Z]{3,10}$/), choice: z.enum(["go_on", "wait"]), why: z.string().trim().min(1).max(500) }).strict();

export const chooseRouteHandler = asyncHandler(async (req, res) => {
  const read = routeBody.safeParse(req.body ?? {});
  if (!read.success) return malformed(res, "a choice is one route, one method, whether it goes on or waits, and why, in 1 to 500 characters");
  await write(req, res, "/api/audit/gateway/routes/", read.data, { action: "gateway_route_chosen", details: read.data, entity: { type: "gateway", id: read.data.route }, quote: true });
});

export const writeOwnIncidentHandler = asyncHandler(async (req, res) => {
  const read = incidentBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is neither a new incident nor one stage of one, as this console writes them");
  if (Buffer.byteLength(JSON.stringify(read.data)) > BODY_MOST) return malformed(res, "a word is at most 64 KB");
  const { incident, part, says, supersedes } = read.data;
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/own-incidents/`, given(read.data), { action: "own_incident_word_recorded", details: { incident, part, says, supersedes }, quote: true });
});

export const writeAttributionHandler = asyncHandler(async (req, res) => {
  const read = stepBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success || (read.data.says === "named") !== (read.data.value !== undefined)) return malformed(res, "this is not one step of an incident as this console writes one");
  const { step, says } = read.data;
  // The value stays out of this console's own log: it may be a person's name.
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/attributions/`, given(read.data), { action: "attribution_step_recorded", details: { subject: read.data.subject, step, says }, quote: true });
});

export const sayYesHandler = asyncHandler(async (req, res) => {
  const read = yesBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "a yes says to which incident, why, and until when");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/attributions/yes/`, read.data, { action: "attribution_yes_recorded", details: { subject: read.data.subject, until: read.data.until }, quote: true });
});
