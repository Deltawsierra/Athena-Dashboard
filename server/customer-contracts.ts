/**
 * The dashboard's way to the register of customers' signed contracts (athena-backend assurance/contracts/api.py), as the
 * signed-in person:
 *
 *   GET  /api/assurance/contracts/               every record, and what it covers now
 *   POST /api/assurance/contracts/               one signed record, as it was signed
 *   POST /api/assurance/contracts/take-back/     what a customer takes back, in force with the answer
 *   GET  /api/assurance/contracts/engagements/   what the records say of each engagement
 *
 * Athena-Backend checks the signatures, keeps the records and decides. Nobody at the customer is asked for anything here.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. A taking back stops no test: the answer names those that
 * still run, and Stop on each is as it was.
 */
import { z } from "zod";
import { contractsPageSchema, coversSchema, takenAnswerSchema, type ContractsAnswer, type CoversAnswer, type TakenAnswer } from "@shared/customer-contracts";
import { actor } from "./auth";
import { Refused, sent } from "./permissions-relay";
import { answered } from "./scan-permissions";
import { storage } from "./storage-unified";

const ROOT = "/api/assurance/contracts/";
const names = z.array(z.string().trim().min(1).max(253)).max(200);
const takeBack = z.object({
  customer: z.string().trim().min(1).max(200), everything: z.boolean().optional(), boxes: names.optional(), operations: names.optional(), hosts: names.optional(),
  way: z.string().max(40).optional(), words: z.string().max(500).optional(),
}).strict();

export const contractsHandler = answered(async () => ({ served: true, ...(await sent(ROOT, contractsPageSchema)) }) satisfies ContractsAnswer);
export const coversHandler = answered(async () => ({ served: true, ...(await sent(`${ROOT}engagements/`, coversSchema)) }) satisfies CoversAnswer);

export const recordContractHandler = answered(async (req) => {
  const read = z.object({ record: z.record(z.string(), z.unknown()) }).strict().safeParse(req.body);
  if (!read.success) throw new Refused(400, "malformed", "This is not a signed record. Nothing was sent.");
  const page = await sent(ROOT, contractsPageSchema, read.data, "POST");
  await storage.createActivityLog({ action: "contract_recorded", entityType: "contract", entityId: null, details: {}, ...actor(req) });
  return { served: true, ...page } satisfies ContractsAnswer;
}, true);

export const takeBackHandler = answered(async (req) => {
  const read = takeBack.safeParse(req.body);
  if (!read.success) throw new Refused(400, "malformed", "Say which customer, and what is taken back. Nothing was sent.");
  const taken: TakenAnswer = await sent(`${ROOT}take-back/`, takenAnswerSchema, read.data, "POST");
  // It is in force at Athena-Backend whatever becomes of the line here.
  storage.createActivityLog({ action: "contract_taken_back", entityType: "contract", entityId: null, details: { customer: read.data.customer, everything: read.data.everything === true }, ...actor(req) })
    .catch((cause: unknown) => console.error("[contracts] a taking back is in force, and the line of it here was not written:", cause));
  return taken;
}, true);
