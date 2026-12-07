/**
 * What a claim move's answer says of the release decision, in words (Athena-Backend
 * #249).
 *
 * A take-down (revoke, contradict) is a stop. The backend commits it with the
 * decision HELD in one write and answers at once: `decision_recomputed: false`,
 * `decision_pending_recompute: true`, the decision it is held at and its sentence.
 * That is the normal answer, not an error: the console says the decision is held at
 * that decision, pending its recompute, and reads the decision again (the first
 * publishing read recomputes it). It never shows the decision as it stood before the
 * move.
 *
 * The other answers, each said as what it is:
 *   - pending its recompute with no decision: the backend could not hold it with the
 *     take-down, and the stored decision stands as it was (a failure, said so);
 *   - not recomputed and not pending (an older backend's failure): said as before,
 *     a failure, with the backend's sentence;
 *   - recomputed: the decision it now reads;
 *   - no decision fields (every other move, and an older backend): the move alone.
 * A field served in a shape this console cannot read is null, and an answer whose
 * fields do not fit together reads not known, never as recomputed.
 */
import { decisionLabel } from "@/components/authority/parts";

/** The decision fields of a move's answer, as this console's server relays them (server/assurance.ts). */
export interface ClaimMoveAnswer {
  decisionRecomputed?: boolean | null;
  decisionPendingRecompute?: boolean | null;
  decision?: string | null;
  decisionUnrecomputed?: string | null;
}

export type DecisionAfterMove =
  | { kind: "not_served" }
  | { kind: "recomputed"; decision: string | null }
  | { kind: "held"; decision: string; sentence: string | null }
  | { kind: "not_held"; sentence: string | null }
  | { kind: "not_recomputed"; decision: string | null; sentence: string | null }
  | { kind: "not_known"; sentence: string | null };

const DECISION_FIELDS = ["decisionRecomputed", "decisionPendingRecompute", "decision", "decisionUnrecomputed"] as const;

export function decisionAfterMove(answer: ClaimMoveAnswer | null | undefined): DecisionAfterMove {
  if (!answer || !DECISION_FIELDS.some((field) => Object.hasOwn(answer, field))) return { kind: "not_served" };
  const sentence = answer.decisionUnrecomputed ?? null;
  const decision = answer.decision ?? null;
  if (answer.decisionPendingRecompute === true && answer.decisionRecomputed !== true) {
    return decision === null ? { kind: "not_held", sentence } : { kind: "held", decision, sentence };
  }
  if (answer.decisionRecomputed === true && answer.decisionPendingRecompute !== true) return { kind: "recomputed", decision };
  if (answer.decisionRecomputed === false && answer.decisionPendingRecompute !== true) {
    return { kind: "not_recomputed", decision, sentence };
  }
  return { kind: "not_known", sentence };
}

/** How a move's outcome is said: a title, the words beneath it, and whether it is a failure. */
export interface MoveSaid {
  title: string;
  description: string | null;
  failure: boolean;
}

const words = (decision: string) => decisionLabel(decision);

export function moveSaid(answer: ClaimMoveAnswer | null | undefined): MoveSaid {
  const after = decisionAfterMove(answer);
  const served = (sentence: string | null) => (sentence ? ` The backend says: ${sentence}` : "");
  switch (after.kind) {
    case "not_served":
      return { title: "Claim transitioned", description: null, failure: false };
    case "recomputed":
      return {
        title: "Claim transitioned",
        description:
          after.decision === null
            ? "The decision was recomputed; the answer did not say what it now is."
            : `The decision was recomputed: ${words(after.decision)}.`,
        failure: false,
      };
    case "held":
      return {
        title: "Claim moved; the decision is held pending its recompute",
        description:
          `Held at ${words(after.decision)}, pending its recompute. The decision is read again now; ` +
          `that read recomputes it.${served(after.sentence)}`,
        failure: false,
      };
    case "not_held":
      return {
        title: "Claim moved; the decision could not be held with it",
        description: `The stored decision stands as it was until it is recomputed.${served(after.sentence)}`,
        failure: true,
      };
    case "not_recomputed":
      return {
        title: "Claim moved; the decision could not be recomputed",
        description:
          (after.decision === null ? "The decision it stands at was not served." : `It reads ${words(after.decision)}.`) +
          served(after.sentence),
        failure: true,
      };
    case "not_known":
      return {
        title: "Claim moved; what became of the decision is not known",
        description: `The answer about the decision could not be read.${served(after.sentence)}`,
        failure: true,
      };
  }
}
