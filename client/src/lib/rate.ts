/**
 * A share computed from counts, said with the counts it is a share of.
 *
 * A percentage on its own is a claim nobody can check: "50%" of two sites and
 * "50%" of two thousand read the same, and "0%" of nothing reads as measured.
 * So every share this console computes from counts goes through here, and is
 * drawn with its numerator, its denominator and the count of what is not known
 * (components/Rate.tsx). With no denominator, a zero one, or counts that cannot
 * be a share (a numerator above its denominator, a negative or a fraction), the
 * share is "not known": never 0%, never 100%.
 *
 * Rounding never reaches a whole score that is not one: a share short of all
 * is never drawn as 100%, and a share above none never as 0%.
 *
 * tests/every-percentage-on-screen-shows-its-counts.test.ts finds every place
 * the client draws a percentage and fails for one that does not come from here
 * or from its short, reasoned allow-list.
 */

/** The counts a share is read from. Null where the count is not in hand. */
export interface RateCounts {
  numerator: number | null;
  denominator: number | null;
  /**
   * How many of the population could not be read, or are in no state the
   * share counts: shown beside it. Null when nobody reported such a count.
   */
  unknown: number | null;
}

/** A share as drawn: the figure, and the counts it rests on, in words. */
export interface RateReading {
  /** Whether the counts give a share. */
  known: boolean;
  /** "42%", "<1%", ">99%", or NOT_KNOWN_RATE. */
  percent: string;
  /** "5 of 12", with "not known" for a count not in hand. */
  counts: string;
  /** "1 not known", or that no such count was reported. */
  unknown: string;
}

/** Said in place of a share the counts do not give. */
export const NOT_KNOWN_RATE = "not known";

/** Said when nothing reported how many could not be read. */
export const UNKNOWN_NOT_REPORTED = "count of unknowns not reported";

const isCount = (value: number | null): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** A share, to a whole percent, never rounded to a whole score it is not. */
export function percentOf(numerator: number, denominator: number): string {
  const shown = Math.round((numerator / denominator) * 100);
  if (numerator < denominator && shown >= 100) return ">99%";
  if (numerator > 0 && shown <= 0) return "<1%";
  return `${shown}%`;
}

/** The share the counts give, and the counts, in words. */
export function rateOf({ numerator, denominator, unknown }: RateCounts): RateReading {
  const known = isCount(numerator) && isCount(denominator) && denominator > 0 && numerator <= denominator;
  const count = (value: number | null) => (isCount(value) ? String(value) : NOT_KNOWN_RATE);
  return {
    known,
    percent: known ? percentOf(numerator as number, denominator as number) : NOT_KNOWN_RATE,
    counts: `${count(numerator)} of ${count(denominator)}`,
    unknown: isCount(unknown) ? `${unknown} not known` : UNKNOWN_NOT_REPORTED,
  };
}

/** Said beside a ratio the backend serves without the counts it computed it from. */
export const COUNTS_NOT_SERVED = "its counts are not served";

/** Said beside a ratio whose counts the backend served in a shape that cannot be read. */
export const COUNTS_UNREADABLE = "its counts could not be read";

/**
 * The counts the backend served beside a ratio (Athena-Backend #249, `<name>_basis`;
 * shared/ratio-basis.ts), in words: "3 of 4", "1 not known" only where that count is
 * not 0 (or is itself not known), and the backend's `why` only where the ratio is
 * null. `undefined`: not served (an older backend); null: served and unreadable. A
 * count that cannot be read is "not known", never 0.
 */
export interface ServedBasisWords {
  counts: string;
  unknown: string | null;
  why: string | null;
}

export function servedBasisWords(
  ratio: number | null,
  basis: { numerator: number | null; denominator: number | null; unknown: number | null; why: string | null },
): ServedBasisWords {
  const count = (value: number | null) => (isCount(value) ? String(value) : NOT_KNOWN_RATE);
  return {
    counts: `${count(basis.numerator)} of ${count(basis.denominator)}`,
    unknown: basis.unknown === 0 ? null : isCount(basis.unknown) ? `${basis.unknown} not known` : "count of unknowns not known",
    why: ratio === null ? basis.why : null,
  };
}

/**
 * A ratio the backend served, to a whole percent, by the same rounding: "not
 * known" for null, and for anything that is not a share (below 0, above 1, not
 * a number). Its counts are not in hand, and components/Rate.tsx ServedRate
 * says so beside it.
 */
export function servedPercent(ratio: number | null): string {
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio < 0 || ratio > 1) return NOT_KNOWN_RATE;
  const shown = Math.round(ratio * 100);
  if (ratio < 1 && shown >= 100) return ">99%";
  if (ratio > 0 && shown <= 0) return "<1%";
  return `${shown}%`;
}
