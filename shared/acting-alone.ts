/** What this console's server and its page share of what Athena may do alone (server/acting-alone.ts). */
export const ACT_KINDS = ["slow_down", "hold_address", "refuse_request"] as const;
export type ActKind = (typeof ACT_KINDS)[number];
/** What the engine takes: the most cases that can be agreed, and the last step. */
export const AGREED_MOST = 3000;
export const LAST_STEP = 3;
/** The writes that are one address under /api/engine/acting-alone each. `down` needs the kind alone. */
export const ACT_WRITES = ["beside", "take", "leave", "numbers", "way-back", "risk", "up", "down"] as const;
export type ActWrite = (typeof ACT_WRITES)[number];
export const CASE_WRITES = ["judge", "do", "take-back"] as const;
export type CaseWrite = (typeof CASE_WRITES)[number];
export const WAS = ["right", "wrong", "cannot tell"] as const;
export const ACTING_ALONE_REFUSED = "Only administrators and operators change what Athena may do alone. Nothing was changed.";
