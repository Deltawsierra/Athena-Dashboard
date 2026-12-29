/**
 * The dashboard's way to who can read what an AI was asked and answered (athena-backend
 * assurance/records/trace_stores.py). Under /api/assurance/deployments/<d>/, here and there:
 *
 *   GET  trace-stores                             each store with every question answered
 *   GET  trace-stores/<s>[?question=&version=&offset=]   the rows handed in for one
 *   POST trace-stores                             {said, file?}: the next version of one store, by an administrator
 *   POST trace-store-findings                     make findings of what the lists say, by an administrator
 *
 * READ AS SERVED, as the signed-in person. No answer is worked out or changed here. A WRITE is sent once, as the
 * person. A list with a file goes as the form the backend takes; its frame and size are checked here and every row
 * is the backend's to judge, and its refusal is passed on in its words.
 *
 * A KEY MAY BE PASTED WHERE A NAME BELONGS. Nothing of a list or of what is said of a store is written to this
 * console's own log or output, or quoted back by this server: its line of a hand-in names no field of it.
 *
 * SAFETY: none of this is a stop or on a stop's path. No file a stop goes through imports this one.
 */
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { TRACE_FILE_BYTES, TRACE_SAMPLE, TRACE_SAMPLE_NAME } from "@shared/trace-stores";
import { UUID, deployment, filtersOf, malformed, write } from "./assurance-records";
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

/** Less than the read deadline (READ_DEADLINE_MS). */
const WITHIN_MS = 12_000;
/** The backend reads the whole file, or every list, before it records. */
const RECORD_WITHIN_MS = 30_000;
const STORE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const QUESTION = /^[a-z0-9_]{1,64}$/;

export const storesHandler = asyncHandler((req, res) => relayWhole(req, res, "who can read what the AI was asked", () =>
  ({ path: `/api/assurance/deployments/${deployment(req)}/trace-stores/`, asked: { withinMs: WITHIN_MS } })));

export const storeRowsHandler = asyncHandler((req, res) => relayWhole(req, res, "the rows of this list", () => {
  if (!STORE.test(req.params.store)) throw new Refused("a store is named by a-z, 0-9, dot, dash and underscore");
  const query = filtersOf(req, { question: QUESTION, version: /^[0-9]{1,6}$/ });
  return { path: `/api/assurance/deployments/${deployment(req)}/trace-stores/${req.params.store}/${query}`, asked: { withinMs: WITHIN_MS } };
}));

const handedIn = z.object({ said: z.record(z.unknown()), file: z.string().min(1).optional() }).strict();

export const handInStoreHandler = asyncHandler(async (req, res) => {
  const read = handedIn.safeParse(req.body ?? {});
  if (!UUID.test(req.params.uuid) || !read.success) return malformed(res, "this is not a list as this console writes it");
  const { said, file } = read.data, stated = JSON.stringify(said);
  if (Buffer.byteLength(stated) > 64 * 1024) return malformed(res, "what is said of a store is at most 64 KB");
  if (file !== undefined && Buffer.byteLength(file) > TRACE_FILE_BYTES) return malformed(res, "a list is a file of at most 512 KiB");
  const boundary = `athena-${randomUUID()}`;
  const part = (head: string, body: string) => `--${boundary}\r\nContent-Disposition: form-data; ${head}\r\n\r\n${body}\r\n`;
  const sent = file === undefined ? undefined : {
    type: `multipart/form-data; boundary=${boundary}`,
    text: `${part('name="said"', stated)}${part('name="file"; filename="who.csv"\r\nContent-Type: text/csv', file)}--${boundary}--\r\n`,
  };
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/trace-stores/`, said,
    { action: "trace_store_recorded", quote: true, withinMs: RECORD_WITHIN_MS, ...(sent === undefined ? {} : { sent }) });
});

export const makeFindingsHandler = asyncHandler(async (req, res) => {
  if (!UUID.test(req.params.uuid)) return malformed(res, "a deployment is one uuid, lowercase");
  await write(req, res, `/api/assurance/deployments/${req.params.uuid}/trace-store-findings/`, {},
    { action: "trace_store_findings_made", quote: true, same: true, answered: true, withinMs: RECORD_WITHIN_MS });
});

/** The sample file: made up, the same for everybody, read from nowhere. */
export const traceSampleHandler = (_req: Request, res: Response) => void res.attachment(TRACE_SAMPLE_NAME).send(TRACE_SAMPLE);
