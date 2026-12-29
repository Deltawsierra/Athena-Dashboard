/**
 * The dashboard's way to Athena-Backend's record of the last hours (athena-backend assurance/watching/):
 *
 *   GET /api/assurance/last-hours?hours=24      for each deployment the person may read: every change of its
 *                                               decision, when somebody was heard who should have been, and
 *                                               what waits for a person
 *
 * READ AS SERVED, as the signed-in person (server/economics.ts `relayWhole`), whole or not at all. A backend that
 * keeps no such record answers 404 and the page says that it is not recorded; one that cannot read it now is said
 * as that. Neither is ever turned into "nobody was watching".
 *
 * SAFETY: this is no stop and on no stop's path. It has a time of its own that ends before the read deadline laid
 * on every `/api/assurance` read, and the start page lets go of it when it is left.
 */
import { asyncHandler } from "./auth";
import { Refused, relayWhole } from "./economics";

/** How long the backend may take to begin its answer: less than the read deadline (READ_DEADLINE_MS). */
const WITHIN_MS = 12_000;
/** The longest stretch the backend answers for: a week. */
const MOST_HOURS = 168;

export const lastHoursHandler = asyncHandler((req, res) => relayWhole(req, res, "the last hours", () => {
  const hours = req.query.hours === undefined ? "24" : String(req.query.hours);
  if (!/^[1-9][0-9]{0,2}$/.test(hours) || Number(hours) > MOST_HOURS) throw new Refused(`hours is a whole number from 1 to ${MOST_HOURS}`);
  const query = `?hours=${hours}`;
  return { path: `/api/assurance/deployments/last-hours/${query}`, asked: { withinMs: WITHIN_MS } };
}));
