/**
 * What the server and the pages both say of the emergency accounts
 * (server/emergency.ts): a use no administrator has acknowledged, and the answer
 * to anything an emergency session asks that is not a stop.
 */
export interface EmergencyNotice {
  /** The account's id. */
  id: string;
  /** Whose account it is. */
  holder: string;
  at: string;
  /** The address it came from; null when it is not known. */
  from: string | null;
  drill: boolean;
}

/** The code of the answer to an emergency session's request that is not a stop. Never a 401: that would take the page, and its kill switch, away. */
export const EMERGENCY_STOPS_ONLY = "emergency_stops_only";

/** How long after its last drill an account is said to be due another. */
export const DRILL_EVERY_DAYS = 90;
