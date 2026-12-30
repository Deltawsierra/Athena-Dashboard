/**
 * Guards of Athena's own that somebody turned off, lowered or paused, as Athena-Backend serves them (athena-backend
 * assurance/weakened/api.py), and what of it this console could not tell the backend yet. The shapes only.
 */
import { z } from "zod";

const looked = z.object({ by: z.string(), at: z.string() });
export const weakenedSchema = z.object({
  id: z.string(), said: z.string(), detail: z.string(), why: z.string(), at: z.string(), days: z.number().int(),
  by: z.array(z.string()), by_said: z.string(), page: z.string(), needs: z.number().int(), yours: z.boolean(),
  seen: z.array(looked), seen_by_you: z.boolean().default(false),
  put_back: z.object({ by: z.array(z.string()), at: z.string() }).nullable(),
});
export const weakenedPageSchema = z.object({ waiting: z.array(weakenedSchema), over: z.array(weakenedSchema), over_in_all: z.number().int(), began: z.string() });

/** What this console does to a guard elsewhere, in the words of the list. Its name is the backend's. */
export const WEAKENED_HERE = {
  kill_switch_let_go: "The kill switch was let go",
  alert_table_changed: "What Athena does about an alert was changed",
  alert_table_left: "The table of what Athena does about alerts was taken out of use",
  acting_alone_down: "What Athena may do alone was lowered by a step",
  acting_alone_left: "Athena was set back to act less by herself",
  acting_alone_risk: "A remaining risk was accepted, so that Athena may act alone",
  acting_alone_numbers: "How often Athena may be wrong before she acts alone was changed",
  detector_off: "A detector was turned off",
  detector_removed: "A detector was removed",
  detector_on: "A detector was turned on",
  assistant_known: "An AI assistant was named as known, so using it raises no alert",
  assistant_unknown: "An AI assistant is no longer named as known",
  approver_added: "Somebody was given the right to approve in the console",
  approver_removed: "Somebody lost the right to approve in the console",
} as const;
export type WeakenedAct = keyof typeof WEAKENED_HERE;

export type WeakenedGuard = z.infer<typeof weakenedSchema>;
export interface NotTold { said: string; detail: string; at: string; by: string }
/** `not_told`: made here and not on the backend's list yet. */
export type WeakenedAnswer = { served: false } | ({ served: true; not_told: NotTold[] } & z.infer<typeof weakenedPageSchema>);
