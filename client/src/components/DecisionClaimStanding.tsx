/**
 * The decision's claims as served since athena-backend #248 (assurance/decision.py):
 * a supporting claim that holds only narrowed is marked `"standing": "narrowed"`; since
 * #250 a contradicted, stale or unknown claim carries its standing where it is not plain
 * current; and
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

/**
 * The revalidation plan's withdrawn count where served (athena-backend #250): claim
 * versions supported or verified on their rows that the plan leaves out of still
 * current. Absent: nothing is drawn, never 0; served as something that is not a count: said.
 */
export function PlanWithdrawnNotCounted({ count }: { count: number | null | undefined }) {
  if (count === undefined) return null;
  return (
    <p className="mb-2 text-[11px] text-amber-400" data-testid="revalidation-withdrawn-not-counted">
      {count === null
        ? "A count of claims left out of still current as withdrawn was served in a shape this console cannot read: how many there are is not known."
        : `${count} claim version${count === 1 ? "" : "s"} supported or verified on ${count === 1 ? "its row is" : "their rows are"} left out of still current as withdrawn: what ${count === 1 ? "it" : "they"} ran on no longer serves, or ${count === 1 ? "it rests" : "they rest"} on a claim corrected since.`}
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

/**
 * The standing of a claim the decision lists as contradicted, stale or unknown, as the
 * backend serves it since athena-backend #250 (assurance/decision.py `_standing_brief`:
 * withdrawn, narrowed or superseded, marked only where the claim does not stand plain
 * current). A claim served with no standing says "standing not served": it is never
 * drawn as current. A word this console does not know is drawn as itself.
 */
export function holdingStandingWords(standing: string | undefined): string {
  switch (standing) {
    case undefined:
      return "standing not served";
    case "withdrawn":
      return "withdrawn: it supports nothing, and the backend counts it in no support for this decision";
    case "superseded":
      return "superseded: a newer version replaces it, and it supports nothing";
    case "narrowed":
      return "narrowed: it holds for only part of what it ran on";
    case "current":
      return "current";
    default:
      return `standing not known: "${standing}"`;
  }
}

/** The standing beside a contradicted, stale or unknown claim, in words. */
export function HoldingStandingMark({ standing }: { standing: string | undefined }) {
  return (
    <span
      className={standing === undefined ? "ml-1 text-muted-foreground" : "ml-1 text-amber-400"}
      data-testid="decision-claim-standing"
      data-standing={standing ?? ""}
    >
      {`· ${holdingStandingWords(standing)}`}
    </span>
  );
}
