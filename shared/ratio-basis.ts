/**
 * The counts behind a ratio Athena-Backend serves (#249, piece 2): every assurance
 * ratio has a `<name>_basis` beside it, `{numerator, denominator, unknown, why}`
 * (assurance/roi.py `ratio_basis`):
 *
 *   - `numerator` over `denominator`: the counts the ratio was computed from;
 *   - `unknown`: how many of the denominator's items could not be read (a value
 *     outside its vocabulary, a timestamp never recorded). The backend counts them
 *     where it always did; `unknown` says how many that is;
 *   - `why`: why the ratio is null (no denominator), else null.
 *
 * HOW IT IS CARRIED. camelCase, each count only where it is a count (a whole number,
 * not below 0), else null: a count that cannot be read is never 0. A basis served as
 * something that is not a record is null; one not served at all is absent where it is
 * carried, so a screen can tell "not served" (an older backend) from "served and
 * unreadable".
 */
export interface RatioBasis {
  numerator: number | null;
  denominator: number | null;
  unknown: number | null;
  why: string | null;
}

const countOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;

/** A served basis, read; null when it is not a record. */
export function ratioBasisOf(raw: unknown): RatioBasis | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return {
    numerator: countOrNull(r.numerator),
    denominator: countOrNull(r.denominator),
    unknown: countOrNull(r.unknown),
    why: typeof r.why === "string" && r.why !== "" ? r.why : null,
  };
}

/**
 * `{ [key]: basis }` when `source` serves `<field>`, else nothing: spread beside the
 * ratio it belongs to, so an answer from an older backend keeps the shape it had.
 */
export function basisBeside<K extends string>(
  source: Record<string, unknown>,
  field: string,
  key: K,
): { [P in K]?: RatioBasis | null } {
  if (!Object.hasOwn(source, field)) return {};
  return { [key]: ratioBasisOf(source[field]) } as { [P in K]?: RatioBasis | null };
}
