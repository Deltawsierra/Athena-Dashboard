/**
 * The decision's claims as served since athena-backend #248 (assurance/decision.py):
 * a supporting claim that holds only narrowed is marked `"standing": "narrowed"`, and
 * the claims block names how many current claim versions it left out as withdrawn
 * (`withdrawn_not_counted`), each only where there is one. Drawn as served: the
 * decision's note is the backend's sentence, and this console computes no count of
 * the decision's claims.
 */

/** The withdrawn count where served. Absent: nothing is drawn; served as something that is not a count: said. */
export function WithdrawnNotCounted({ count, testId = "decision-withdrawn-not-counted" }: { count: number | null | undefined; testId?: string }) {
  if (count === undefined) return null;
  return (
    <p className="text-[11px] text-amber-400" data-testid={testId}>
      {count === null
        ? "A count of claims left out as withdrawn was served in a shape this console cannot read: how many there are is not known."
        : `${count} current claim version${count === 1 ? "" : "s"} left out as withdrawn: ${count === 1 ? "it supports" : "they support"} nothing, and the backend counts ${count === 1 ? "it" : "them"} in no support for this decision.`}
    </p>
  );
}

/** A supporting claim's mark where the backend served one: narrowed, or a word this console does not know. */
export function SupportingStandingMark({ standing }: { standing: string | undefined }) {
  if (standing === undefined) return null;
  return (
    <span className="ml-1 text-amber-400" data-testid="decision-supporting-standing" data-standing={standing}>
      {standing === "narrowed"
        ? "· narrowed: it holds for only part of what it ran on"
        : `· standing not known: "${standing}"`}
    </span>
  );
}

/** Beside a count of claims the backend lists without their standing, where it says some are withdrawn. */
export const WITHDRAWN_NOT_MARKED =
  "The backend does not mark which claims here are withdrawn: this count may include one it left out of the decision's support.";
