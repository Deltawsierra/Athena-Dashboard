/**
 * The dashboard's way to the ways a system's software can send money (athena-backend
 * assurance/records/money_ways.py), under /api/assurance/deployments/<d>/ here and there:
 *
 *   GET  money-ways[?offset=]   the ways that were entered, and whether anybody outside the software approves on each
 *   POST money-ways             one way is entered, corrected or ended, by an administrator there
 *
 * READ AS SERVED, as the signed-in person: the backend's bytes, whole or not at all (server/economics.ts
 * `relayWhole`). Which of the four words a way reads is the backend's to work out; no word is taken or sent here.
 *
 * A WRITE is sent once and as the person (server/assurance-records.ts `write`). Its frame is checked here; the
 * document and who may write are the backend's to judge, and its refusal is passed on in its words. No document is
 * written to this console's own log: it says how much a system can pay, and from where.
 *
 * SAFETY: nothing here sends, holds or approves a payment. None is a stop, none is on a stop's path, and the read
 * has a time of its own that ends before the read deadline laid on every `/api/assurance` read.
 */
import { z } from "zod";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { relayWhole } from "./economics";

/** How long the backend may take to begin its answer: less than the read deadline (READ_DEADLINE_MS). */
const WITHIN_MS = 12_000;
/** The largest body the backend takes for a record (api.py MAX_BODY_BYTES). */
const BODY_MOST = 64 * 1024;

export const moneyWaysHandler = asyncHandler((req, res) => relayWhole(req, res, "the ways to a bank", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/money-ways/${filtersOf(req, {})}`, asked: { withinMs: WITHIN_MS } })));

const uuid = z.string().regex(UUID), document = z.record(z.unknown()), why = z.string().trim().min(1).max(1000), supersedes = z.string().regex(RECORD_DIGEST);
const wayBody = z.union([
  z.object({ says: z.literal("there"), document }).strict(),
  z.object({ way: uuid, says: z.literal("there"), document, supersedes, why }).strict(),
  z.object({ way: uuid, says: z.literal("gone"), supersedes, why }).strict(),
]);

export const writeMoneyWayHandler = asyncHandler(async (req, res) => {
  const read = wayBody.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is neither a new way nor the next word about one");
  if (Buffer.byteLength(JSON.stringify(read.data)) > BODY_MOST) return malformed(res, "a word is at most 64 KB");
  const { way = null, says } = read.data as { way?: string; says: string };
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/money-ways/`, read.data, { action: "money_way_recorded", details: { way, says }, quote: true });
});
