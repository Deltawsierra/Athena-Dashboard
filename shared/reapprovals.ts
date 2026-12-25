/**
 * The approvals a stop cancelled, as the action gate (Achilles) lists them for their
 * approvers to sign again: `GET /action-gate/reapprovals` there (achilles/reapprovals.py),
 * relayed by server/action-gate.ts and drawn by
 * client/src/components/authority/Reapprovals.tsx.
 *
 * A pause, a stand-down or a terminate cancels every approval granted before it, and a
 * resume revives none. This list approves nothing: each approver signs again, one at a
 * time, outside this console.
 *
 * NOT KNOWN IS NEVER NONE. The gate lists an entry it could not read in full as "not
 * known" and counts it, and says when it could not read its rows at all. Both are carried
 * as they are; so is a row this console could not read (`unreadable`).
 */
import type { UnreadableRows } from "./unreadable-rows";

/** This console's code for each way the list is not in hand. */
export const GATE_NOT_CONFIGURED = "action_gate_not_configured";
export const GATE_REFUSED_KEY = "action_gate_refused_key";
export const GATE_NOT_SERVED = "action_gate_list_not_served";
/** Not reached, or its answer stopped before its end. */
export const GATE_NO_ANSWER = "action_gate_no_answer";
/** Not answered within this console's time: a gate with several readers at once can be slower than that, and is not down. */
export const GATE_LATE = "action_gate_late";
export const GATE_TOO_LONG = "action_gate_answer_too_long";
export const GATE_UNREADABLE = "action_gate_answer_unreadable";

/** The gate's words for where an entry stands. */
export const REAPPROVAL_CANCELLED = "cancelled";
export const REAPPROVAL_NOT_KNOWN = "not known";

/** The gate's words for where it keeps what it lists. */
export const KEPT_IN_LEDGER = "ledger file";
export const KEPT_IN_MEMORY = "memory since start";

export interface Reapproval {
  /** The approval's id. */
  approval: string | null;
  /** What it approved: its obligation. */
  step: string | null;
  approver: string | null;
  /** The tool as the gate's registry names it: its kind ("tool", "mcp_server", "skill") and its identifier. */
  tool: { kind: string | null; identifier: string | null } | null;
  effectClass: string | null;
  grantedFor: { action: string | null; resource: string | null; destination: string | null };
  /** ISO instants; null where the gate names none. */
  issuedAt: string | null;
  expiresAt: string | null;
  singleUse: boolean | null;
  /** REAPPROVAL_CANCELLED, REAPPROVAL_NOT_KNOWN, or a word this console does not know; null: none served. */
  status: string | null;
  /** The fields served as something that could not be read. */
  unreadableFields?: string[];
}

export interface Reapprovals {
  entries: Reapproval[];
  /**
   * How many there are in all; null: not said, or its rows could not be read. Only a total
   * of 0 says there are none: `returned` is 0 for rows that were not read, too.
   */
  total: number | null;
  /** How many of them this answer holds, the newest, and whether that is fewer; null: not said. */
  returned: number | null;
  truncated: boolean | null;
  /** How many of the total it could not read in full: it can be more than this answer holds. Null: not said, or its rows could not be read at all. */
  notKnown: number | null;
  /** Where the gate keeps the rows it reads: KEPT_IN_LEDGER, KEPT_IN_MEMORY, or a word this console does not know; null: not said. */
  rowsKept: string | null;
  /** The gate's sentence when it could not read its rows: which approvals a stop cancelled is then not known. */
  rowsUnreadable: string | null;
  /** When this server read the gate's answer. */
  readAt: string;
  unreadable?: UnreadableRows;
}
