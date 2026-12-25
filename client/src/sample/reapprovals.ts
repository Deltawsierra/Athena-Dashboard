/**
 * The sample of the approvals a stop cancelled: three entries of a simulated gate, in the
 * console's own shape (shared/reapprovals.ts), so the sample is drawn by exactly the code
 * a real read is drawn by. One of them is not known, as a gate lists one it could not
 * read. Every value here was written for a demonstration; none was recorded anywhere.
 */
import type { Reapproval, Reapprovals } from "@shared/reapprovals";

const NONE = { approval: null, step: null, approver: null, tool: null, effectClass: null, issuedAt: null, expiresAt: null, singleUse: null } as const;
const cancelled = (approval: string, step: string, approver: string, action: string, resource: string): Reapproval => ({
  approval, step, approver, tool: { kind: "tool", identifier: "payments" }, effectClass: "write", grantedFor: { action, resource, destination: "sample-account-7" },
  issuedAt: "2026-11-02T09:40:00.000Z", expiresAt: "2026-11-03T09:40:00.000Z", singleUse: true, status: "cancelled",
});

export const REAPPROVALS_SAMPLE: Reapprovals = {
  entries: [
    cancelled("sample-approval-2", "approval:refund", "sample-approver-1", "refund", "sample claim 7"),
    cancelled("sample-approval-3", "approval:payments", "sample-approver-2", "refund", "sample claim 9"),
    { ...NONE, grantedFor: { action: null, resource: null, destination: null }, status: "not known" },
  ],
  total: 3, returned: 3, truncated: false, notKnown: 1, rowsKept: "ledger file", rowsUnreadable: null, readAt: "2026-11-02T10:06:00.000Z",
};
