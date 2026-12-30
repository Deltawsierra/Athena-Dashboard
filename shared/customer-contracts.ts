/**
 * The register of customers' signed contracts, as Athena-Backend serves it (athena-backend assurance/contracts/api.py).
 * The shapes only: the backend checks the signatures and decides what a contract covers.
 */
import { z } from "zod";

export const contractSchema = z.object({
  uuid: z.string(), digest: z.string(), customer: z.string(), state: z.string(), says: z.string(), from: z.string(), until: z.string(),
  hosts: z.array(z.string()), added: z.array(z.object({ hosts: z.array(z.string()), day: z.string() })), hosts_taken_back: z.array(z.string()),
  operations: z.record(z.string(), z.array(z.string())), operations_taken_back: z.array(z.string()),
  boxes: z.array(z.object({ id: z.string(), title: z.string(), given: z.boolean(), now: z.string(), agreed: z.string(), taken_back_at: z.string().nullable() })),
  contract: z.object({ digest: z.string(), signed_on: z.string(), signed_by: z.string() }),
  proof: z.string().nullable(), read_by: z.string(), checked_by: z.string(), urgent_contact: z.string(),
  recorded: z.object({ at: z.string(), by: z.string() }),
});
export const takenBackSchema = z.object({
  uuid: z.string(), digest: z.string(), customer: z.string(), everything: z.boolean(), boxes: z.array(z.string()), operations: z.array(z.string()),
  hosts: z.array(z.string()), way: z.string(), words: z.string(), signed: z.boolean(), at: z.string(), by: z.string(),
});
export const contractsPageSchema = z.object({
  contracts: z.array(contractSchema), taken_back: z.array(takenBackSchema), cannot: z.string().nullable(),
  words: z.object({ boxes: z.record(z.string(), z.string()), ways: z.record(z.string(), z.string()) }),
  you: z.object({ may_enter: z.boolean(), may_take_back: z.boolean() }),
  /** Whom Athena learns from now, and why the engine is not told, where it is not. An older backend says neither. */
  learning: z.object({ says: z.string(), engine: z.string().nullable() }).optional(),
});
export const takenAnswerSchema = z.object({
  taken_back: takenBackSchema, still_running: z.array(z.object({ uuid: z.string(), target: z.string() })).nullable(), page: contractsPageSchema.nullable(),
  /** What becomes of what was learned before, where learning was taken back. */
  learned_before: z.string().nullish(),
});
export const coverSchema = z.object({
  covered: z.boolean(), named: z.number().int(), of: z.number().int(), not_named: z.array(z.string()), customers: z.array(z.string()),
  until: z.string().nullable(), says: z.string(),
});
export const coversSchema = z.object({ engagements: z.record(z.string(), coverSchema) });

export type CustomerContract = z.infer<typeof contractSchema>;
export type ContractsPage = z.infer<typeof contractsPageSchema>;
export type ContractsAnswer = { served: false } | ({ served: true } & ContractsPage);
export type TakenAnswer = z.infer<typeof takenAnswerSchema>;
export type CoversAnswer = { served: false } | ({ served: true } & z.infer<typeof coversSchema>);
