/**
 * The dashboard's way to two things Athena-Backend works out (athena-backend assurance/records/outage_orders.py
 * and defense_numbers.py). Each path is under /api/assurance/deployments/<d>/, here and there:
 *
 *   POST outages                          {document} a new outage, or with {outage, supersedes, why} its next version
 *   GET  outages/<o>/orders[?offset=]     the counted hours handed in for one outage
 *   POST outages/<o>/orders               {said, file}: hand them in, by an administrator
 *   GET  defense-numbers[?from=&to=]      how well the defenses worked, figure by figure
 *
 * The outages themselves, each with what its orders say, are read by server/incident-questions.ts.
 *
 * READ AS SERVED, as the signed-in person. No number is made, rounded or added here. THE WRITE is sent once, as the
 * person, as the form the backend takes: the file as it was handed in and what is said of it. Its frame and size are
 * checked here; every line of the file is the backend's to judge, and its refusal is passed on in its words. An
 * answer that does not come is "not known", never "refused". No order is written to this console's own log.
 *
 * SAFETY: none of this is a stop or on a stop's path. No file a stop goes through imports this one.
 */
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { RECORD_DIGEST } from "@shared/acceptance-criteria";
import { ORDERS_FILE_BYTES, ORDERS_SAMPLE, ORDERS_SAMPLE_NAME } from "@shared/own-orders";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

/** Less than the read deadline (READ_DEADLINE_MS). */
const WITHIN_MS = 12_000;
/** The backend reads the whole file and works out the answer before it records. */
const HAND_IN_WITHIN_MS = 30_000;
/** The one path whose body may be larger than this console's other bodies, and how large as JSON (server/app.ts). */
export const ORDERS_PATH = "/api/assurance/deployments/:uuid/outages/:outage/orders";
export const ORDERS_READ_LIMIT = "2300kb";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const outage = (uuid: string): string => {
  if (!UUID.test(uuid)) throw new Refused("an outage is named by one uuid, lowercase");
  return uuid;
};

export const ordersHandler = asyncHandler((req, res) => relayWhole(req, res, "the counted orders", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/outages/${outage(req.params.outage)}/orders/${filtersOf(req, {})}`, asked: { withinMs: WITHIN_MS } })));

export const defenseNumbersHandler = asyncHandler((req, res) => relayWhole(req, res, "how well the defenses worked", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/defense-numbers/${filtersOf(req, { from: DAY, to: DAY })}`, asked: { withinMs: WITHIN_MS } })));

const stated = z.object({
  document: z.object({
    system: z.string().min(1).max(200), began_at: z.string().max(40).nullable(), ended_at: z.string().max(40).nullable(), source: z.string().min(1).max(300),
    counts: z.array(z.object({
      id: z.string().max(200), process: z.string().max(200), unit: z.string().max(200), method: z.string().max(40), done: z.number().int().min(0),
      from: z.string().max(40), to: z.string().max(40), basis: z.string().max(40),
    }).strict()).max(200),
  }).strict(),
  // A next version names the outage, the version it replaces and why: all three, or none for a new outage.
  outage: z.string().regex(UUID).optional(), supersedes: z.string().regex(RECORD_DIGEST).optional(), why: z.string().trim().min(1).max(1000).optional(),
}).strict().refine((one) => (one.outage === undefined) === (one.supersedes === undefined) && (one.outage === undefined) === (one.why === undefined));

/** A new outage, or the next version of one: the backend keeps what stood before, and its orders. */
export const writeOutageHandler = asyncHandler(async (req, res) => {
  const read = stated.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not an outage as this console writes it");
  if (Buffer.byteLength(JSON.stringify(read.data)) > 64 * 1024) return malformed(res, "an outage is at most 64 KB");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/outages/`, read.data, {
    action: "outage_recorded", details: { outage: read.data.outage, supersedes: read.data.supersedes, counts: read.data.document.counts.length }, quote: true, numbered: "outage",
  });
});

/** The sample file: made up, the same for everybody, read from nowhere. */
export const ordersSampleHandler = (_req: Request, res: Response) => void res.attachment(ORDERS_SAMPLE_NAME).send(ORDERS_SAMPLE);

const handedIn = z.object({
  said: z.object({
    time_zone: z.string().max(100), why: z.string().trim().min(1).max(1000), supersedes: z.string().regex(RECORD_DIGEST),
    not_ordinary: z.array(z.string().max(10)).max(100).optional(),
    value_per_order: z.object({ amount: z.string().max(40), currency: z.string().max(10) }).strict().optional(),
  }).strict(),
  file: z.string().min(1),
}).strict();

export const handInOrdersHandler = asyncHandler(async (req, res) => {
  const read = handedIn.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !UUID.test(req.params.outage) || !read.success) return malformed(res, "these are not counted orders as this console writes them");
  const { said, file } = read.data;
  if (Buffer.byteLength(file) > ORDERS_FILE_BYTES) return malformed(res, "a file of orders is at most 1 MiB");
  const boundary = `athena-${randomUUID()}`;
  const part = (head: string, body: string) => `--${boundary}\r\nContent-Disposition: form-data; ${head}\r\n\r\n${body}\r\n`;
  const text = `${part('name="said"', JSON.stringify(said))}${part('name="file"; filename="orders.csv"\r\nContent-Type: text/csv', file)}--${boundary}--\r\n`;
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/outages/${req.params.outage}/orders/`, {}, {
    action: "outage_orders_recorded", details: { outage: req.params.outage, supersedes: said.supersedes }, quote: true,
    withinMs: HAND_IN_WITHIN_MS, sent: { type: `multipart/form-data; boundary=${boundary}`, text },
  });
});
