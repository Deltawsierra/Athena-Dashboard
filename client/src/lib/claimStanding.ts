/**
 * A claim's standing in words (athena-backend #248, assurance/claim_footing.py), as
 * the relay carries it (shared/repair-and-standing.ts). The standing is the
 * backend's, read at every read and never stored: nothing here computes one.
 *
 *   - withdrawn and superseded are drawn as that, with why; they support nothing and
 *     are in no count on the page;
 *   - narrowed says what it still holds for;
 *   - a claim with no standing served is drawn as before with "standing not served",
 *     never as current; a standing this console does not know is not known, with the
 *     word as served.
 */
import type { ClaimStanding } from "@shared/repair-and-standing";

/** The standings that support nothing: a claim in one is counted nowhere. */
const GONE = new Set(["withdrawn", "superseded"]);

/** Whether the claim is withdrawn or superseded: it supports nothing, shows no strength and is counted nowhere. */
export function claimGone(standing: ClaimStanding | null | undefined): boolean {
  return !!standing && standing.standing !== null && GONE.has(standing.standing);
}

/** One of the backend's reasons in words; one this console does not know, as served. */
export function standingReasonWords(reason: string): string {
  const [head, ...rest] = reason.split(":");
  const subject = rest.join(":");
  if (reason === "revoked") return "a person revoked it";
  if (reason === "superseded") return "a newer version of it replaces it";
  if (subject !== "") {
    if (head === "route_changed") return `the route of ${subject}, which it ran on, has changed`;
    if (head === "not_run_on") return `${subject} now serves, and it never ran on it`;
    if (head === "rests_on") return `it rests on ${subject}, which is corrected or withdrawn since`;
    if (head === "rests_on_narrowed") return `it rests on ${subject}, which is narrowed`;
  }
  // The core's provenance codes (rests_on_<code>): what it rests on could not be read.
  if (head.startsWith("rests_on_") && subject === "") return `what it rests on cannot be read (${head.slice("rests_on_".length)})`;
  return `"${reason}"`;
}

export interface StandingView {
  /** What the claim's standing is, in words. */
  words: string;
  /** Why, each reason in words; empty where none was served. */
  why: string[];
  /** For a narrowed claim, what it still holds for, in words. */
  holdsFor: string | null;
  tone: "gone" | "narrowed" | "current" | "unknown";
}

/** A claim's standing in words. */
export function standingView(standing: ClaimStanding | null | undefined): StandingView {
  if (standing === undefined || standing === null) {
    return { words: "Standing not served", why: [], holdsFor: null, tone: "unknown" };
  }
  const why = standing.reasons.map(standingReasonWords);
  switch (standing.standing) {
    case "current":
      return { words: "Standing: current", why, holdsFor: null, tone: "current" };
    case "narrowed":
      return {
        words: "Narrowed",
        why,
        holdsFor: standing.narrowedTo === null
          ? "What it still holds for is not served."
          : standing.narrowedTo.length === 0
            ? "It still holds for nothing it ran on."
            : `It still holds for: ${standing.narrowedTo.join(", ")}.`,
        tone: "narrowed",
      };
    case "withdrawn":
      return { words: "Withdrawn: it supports nothing and is counted nowhere", why, holdsFor: null, tone: "gone" };
    case "superseded":
      return { words: "Superseded: a newer version replaces it; it supports nothing and is counted nowhere", why, holdsFor: null, tone: "gone" };
    case null:
      return { words: "Standing not known: served without one this console can read", why, holdsFor: null, tone: "unknown" };
    default:
      return { words: `Standing not known: "${standing.standing}" is not one this console knows`, why, holdsFor: null, tone: "unknown" };
  }
}
