/**
 * The dashboard's way to the records of Athena-Backend that are read once something has happened (athena-backend
 * assurance/records/incident_records.py, dependents.py, repair_objects.py, advisory_updates.py and outages.py).
 * Each path is under /api/assurance/deployments/<d>/, here and there:
 *
 *   GET  incident-records[?finding=|?own_incident=][&offset=]   what happened, who did it and what it did, each by itself
 *   GET  dependents[?kind=][&offset=]                           what hangs on a key or a DNS name before it is turned off
 *   GET  dependents/<ref>/text                                  one of them as plain text
 *   GET  incident-keys[?finding=|?own_incident=][&offset=]      the keys of an incident, those their issuer still accepts first
 *   GET  repair-objects, outages[?offset=]                      what a repair touched, and what was done by hand meanwhile
 *   GET  advisory-updates                                       which advisories an update closed, and which it left open
 *   POST incident-records, dependents                           one word of a record, by an administrator there
 *
 * READ AS SERVED, as the signed-in person: the backend's bytes, whole or not at all (server/economics.ts
 * `relayWhole`). EACH WRITE is sent once and as the person (server/assurance-records.ts `write`). Its frame is
 * checked here; the document and who may write it are the backend's to judge, and its refusal is passed on in its
 * words. An answer that does not come is "not known", never "refused".
 *
 * NO KEY IS TURNED OFF OR TRIED HERE. Nothing that turns one off reads this, waits for it or is refused by it. A value the
 * backend takes for a key is refused there, and no document is written to this console's own log.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read has a time of its own that ends before
 * the read deadline laid on every `/api/assurance` read. No file a stop goes through imports this one.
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

const reading = (list: string, what: string, filters: Record<string, RegExp>) => asyncHandler((req, res) => relayWhole(req, res, what, () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/${list}/${filtersOf(req, filters)}`, asked: { withinMs: WITHIN_MS } })));
export const incidentRecordsHandler = reading("incident-records", "what is on record of an incident", { finding: UUID, own_incident: UUID });
export const dependentsHandler = reading("dependents", "what hangs on each key", { kind: /^(key|dns_name)$/ });
export const incidentKeysHandler = reading("incident-keys", "the keys of an incident", { finding: UUID, own_incident: UUID });
export const repairObjectsHandler = reading("repair-objects", "what each repair touched", { finding: UUID });
export const outagesHandler = reading("outages", "the outages", {});
export const advisoryUpdatesHandler = asyncHandler((req, res) => relayWhole(req, res, "what the updates closed", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/advisory-updates/`, asked: { withinMs: WITHIN_MS } })));
export const dependentsTextHandler = asyncHandler((req, res) => relayText(req, res, "the key as text", () => {
  if (!UUID.test(req.params.ref)) throw new Refused("a key is named by one uuid, lowercase");
  return { path: `/api/assurance/deployments/${deployment(req)}/dependents/${req.params.ref}/text/`, withinMs: WITHIN_MS };
}));

const uuid = z.string().regex(UUID), document = z.record(z.unknown());
const again = { why: z.string().trim().min(1).max(1000).optional(), supersedes: z.string().regex(RECORD_DIGEST).optional() };
const incidentBody = z.object({
  subject: z.object({ kind: z.enum(["finding", "own_incident"]), ref: uuid }).strict(), part: z.literal("record"), document, ...again,
}).strict();
const dependentsBody = z.object({
  subject: uuid.optional(), part: z.enum(["what_it_is", "uses", "new_one_made", "both_work", "old_one_refused", "old_one_gone", "record", "resolver", "certificate", "in_an_incident", "our_side", "issuer_answer"]),
  says: z.enum(["opened", "whole", "not_whole", "yes", "no", "not_known", "as_meant", "not_as_meant", "named", "done", "refused", "still_accepted", "not_tried", "taken_back"]), document: document.optional(), ...again,
}).strict();

const writing = (list: string, body: z.ZodTypeAny, wants: string, action: string) => asyncHandler(async (req, res) => {
  const read = body.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, wants);
  if (Buffer.byteLength(JSON.stringify(read.data)) > BODY_MOST) return malformed(res, "a word is at most 64 KB");
  const { subject, part, says, supersedes } = read.data as Record<string, unknown>;
  // Which record and which part, and nothing of what was written: that stands in the backend's own record.
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/${list}/`, read.data as Record<string, unknown>, { action, details: { subject, part, says, supersedes }, quote: true });
});
export const writeIncidentRecordHandler = writing("incident-records", incidentBody, "this is not the record of one incident as this console writes it", "incident_record_word_recorded");
export const writeDependentsHandler = writing("dependents", dependentsBody, "this is neither a new key nor one word about one", "dependents_word_recorded");
