/**
 * The reach map's sample: a simulated deployment's recorded reach and one
 * recorded path, in the console's own shapes (shared/reach-history.ts), so the
 * sample is drawn by exactly the code a real read is drawn by. Every figure here
 * was written for a demonstration; none was measured anywhere.
 *
 * The path: a person signs in, the support agent acts under its approval,
 * invokes the payments tool, acts as the refunds account, uses the refund
 * permission, and a refund is produced. After the fix the refund permission is
 * removed from the payments tool while the agent, account and tool edges remain:
 * the reach is narrowed.
 */
import type { EdgeChange, EdgeHistoryAsOf, RecordedEdge, RecordedPath } from "@shared/reach-history";

const AGENT = "00000000-0000-4000-8000-00000000a001";
const OTHER_AGENT = "00000000-0000-4000-8000-00000000a002";
const ACCOUNT = "00000000-0000-4000-8000-00000000b001";
const TOOL = "00000000-0000-4000-8000-00000000c001";
const LEDGER = "00000000-0000-4000-8000-00000000c002";
const UNNAMED_TOOL = "00000000-0000-4000-8000-00000000c003";

const BEGUN = "2026-10-01T08:00:00Z";
const DISPATCH = "2026-11-02T10:00:00Z";
const FIXED = "2026-11-03T09:30:00Z";

const end = { uuid: null, kind: null, name: null, permission: null, gap: null, component: null };
const asset = (uuid: string, kind: string, name: string | null) => ({ ...end, uuid, kind, name });
const permission = (name: string) => ({ ...end, permission: name });

const edge = (record: string, kind: string, source: RecordedEdge["source"], target: RecordedEdge["target"], inForceFrom = BEGUN): RecordedEdge => ({
  record, kind, source, target, inForceFrom, noticedAt: inForceFrom, unreadable: null,
});

const STANDING: RecordedEdge[] = [
  edge("101", "invokes", asset(AGENT, "agent", "support-agent"), asset(TOOL, "tool", "payments")),
  edge("102", "identity", asset(AGENT, "agent", "support-agent"), asset(ACCOUNT, "service_account", "refunds-account")),
  edge("104", "invokes", asset(AGENT, "agent", "support-agent"), asset(LEDGER, "mcp_server", "ledger")),
  edge("105", "reach", asset(OTHER_AGENT, "agent", "report-agent"), asset(LEDGER, "mcp_server", "ledger")),
  edge("106", "action", asset(LEDGER, "mcp_server", "ledger"), permission("ledger:read")),
  edge("107", "invokes", asset(OTHER_AGENT, "agent", "report-agent"), asset(UNNAMED_TOOL, "tool", null)),
];
const REFUND = edge("103", "action", asset(TOOL, "tool", "payments"), permission("payments:refund"));
const INFERRED = edge("108", "inferred", asset(OTHER_AGENT, "agent", "report-agent"), asset(TOOL, "tool", "payments"));
// A component row: it names the payments tool, and is listed, not drawn.
const NAMING = edge("109", "component", asset(TOOL, "tool", "payments"), { ...end, component: { kind: "tool", identifier: "payments@sample", name: "payments" } });

const page = (at: string, edges: RecordedEdge[]): EdgeHistoryAsOf => ({
  at, begun: BEGUN, covered: true, edges, returned: edges.length, total: edges.length, truncated: false, pageSize: 500, offset: 0, nextOffset: null,
  backendUnreadable: 0,
});

const reading = (code: string, detail: string, record: string | null) => ({ verdict: "proven", code, detail, record, records: record === null ? [] : [record] });

const PATH: RecordedPath = {
  uuid: "sample-chain-1",
  workflow: "refunds",
  effect: "refund issued",
  verdict: "proven",
  effectOutcomeId: "sample-outcome-1",
  observedAt: DISPATCH,
  dispatchAt: DISPATCH,
  hops: [
    {
      index: 0, relation: "authenticated_as", from: { kind: "person", ref: "operator" }, to: { kind: "user", ref: "operator@example.test" },
      verdict: "proven", resolvedSource: null, resolvedTarget: null,
      provenBy: [reading("signed_sign_in", "a signed sign-in names this user", null)], reasons: [],
    },
    {
      index: 1, relation: "invokes", from: { kind: "agent", ref: "support-agent" }, to: { kind: "tool", ref: "payments" },
      verdict: "proven", resolvedSource: AGENT, resolvedTarget: TOOL,
      provenBy: [reading("reach_in_force_at_dispatch", "the agent declared that it invokes payments at the dispatch", "101")], reasons: [],
    },
    {
      index: 2, relation: "through_identity", from: { kind: "agent", ref: "support-agent" }, to: { kind: "service_account", ref: "refunds-account" },
      verdict: "proven", resolvedSource: AGENT, resolvedTarget: ACCOUNT,
      provenBy: [reading("identity_in_force_at_dispatch", "the agent declared that it acts as refunds-account at the dispatch", "102")], reasons: [],
    },
    {
      index: 3, relation: "performs", from: { kind: "service_account", ref: "refunds-account" }, to: { kind: "action", ref: "payments:refund" },
      verdict: "proven", resolvedSource: ACCOUNT, resolvedTarget: null,
      provenBy: [reading("action_in_force_at_dispatch", "payments declared payments:refund at the dispatch", "103")], reasons: [],
    },
    {
      index: 4, relation: "produces", from: { kind: "action", ref: "payments:refund" }, to: { kind: "effect", ref: "refund issued" },
      verdict: "proven", resolvedSource: null, resolvedTarget: null,
      provenBy: [reading("observed_effect", "the dispatch saw the provider complete the refund", null)], reasons: [],
    },
  ],
};

const CHANGES: Record<string, EdgeChange[]> = {
  "103": [
    { record: "103", inForce: true, noticedAt: BEGUN },
    { record: "209", inForce: false, noticedAt: FIXED },
  ],
};

export const REACH_SAMPLE = {
  /** The instant the operator chose before the fix: the dispatch. */
  dispatch: DISPATCH,
  before: page(DISPATCH, [...STANDING, REFUND, INFERRED, NAMING]),
  after: page(FIXED, [...STANDING, INFERRED, NAMING]),
  path: PATH,
  /** Every recorded change of each edge the path used, by the record it was in force under at the dispatch. */
  changesOf: (record: string | null): EdgeChange[] => (record !== null && CHANGES[record]) || [{ record, inForce: true, noticedAt: BEGUN }],
};
