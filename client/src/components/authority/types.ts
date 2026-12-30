/**
 * The shapes the authority screens read, as this console's server maps them from
 * Athena-Backend (server/assurance.ts: ApprovedWorkflows, AuthorityChains,
 * DecisionSupport, AssuranceAsset). camelCase; a null is what the backend served
 * as absent, or did not serve -- never a value filled in here.
 */
import type { ReconciliationReceipt } from "@shared/observed-effect";

export type { ReconciliationReceipt };

/**
 * How many rows of each list the backend served this console's server could not
 * read (a row that is not a record), by the list's name: "tools", "hops", ... Shown
 * as "N rows could not be read" beside the list (parts.tsx UnreadableRows). A list
 * served as something that is not a list at all holds NOT_A_LIST instead: how
 * many rows it held is not known, and it is shown as "The list could not be read".
 */
export type UnreadableRows = Record<string, number | typeof NOT_A_LIST>;

/** `unreadable[list]` for a list served as something that is not a list (server/assurance.ts rowsOf). */
export const NOT_A_LIST = "not a list";

export interface WorkflowComposition {
  signal: string | null;
  ruleDecision: string | null;
  census: Record<string, number>;
  deciding: string[];
  workflowsAssessed: number | null;
  /** null: nobody has recorded the approved set. */
  workflowsExpected: number | null;
  workflowsUnreported: number | null;
  workflowsUnapproved: number | null;
  workflowsUnexercised: number | null;
  unexercised: string[];
  authorizationChecked: string[];
  offRoute: string[];
  explanation: string;
}

export interface ApprovedTool {
  kind: string;
  identifier: string;
  approvedDigest: string | null;
  boundAt: string | null;
  /** null: the tool is no longer registered. */
  currentDigest: string | null;
  superseded: boolean | null;
}

export interface ApprovedWorkflow {
  uuid: string;
  slug: string;
  name: string;
  description: string;
  /** null: the backend names no approver (the approver's account was removed). */
  approvedBy: string | null;
  approvedAt: string | null;
  tools: ApprovedTool[];
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ApprovedWorkflows {
  approved: ApprovedWorkflow[];
  returned: number | null;
  truncated: boolean | null;
  pageSize: number | null;
  approvedCount: number | null;
  composition: WorkflowComposition | null;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ChainNode {
  kind: string;
  ref: string;
  version: string | null;
}

export interface ChainReading {
  verdict: string;
  code: string;
  detail: string;
}

export interface ChainHop {
  index: number | null;
  from: ChainNode;
  relation: string;
  to: ChainNode;
  verdict: string;
  provenBy: ChainReading[];
  reasons: ChainReading[];
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface AuthorityChain {
  uuid: string;
  workflow: string;
  effect: string;
  digest: string;
  standing: boolean | null;
  verdict: string;
  basis: string;
  basisInForce: string;
  signed: boolean | null;
  observerEngine: string | null;
  outcomeId: string | null;
  gateOutcomeId: string | null;
  effectOutcomeId: string | null;
  route: string | null;
  observedAt: string | null;
  recordedAt: string | null;
  recordedBy: string | null;
  source: string;
  note: string;
  unprovenHops: number[];
  brokenHops: number[];
  hops: ChainHop[];
  /** The reconciliation receipts read back into the chain's produces hop. Absent: this backend serves none, which is not "no receipt". */
  reconciliations?: ReconciliationReceipt[];
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ConsequentialEffect {
  digest: string;
  workflow: string | null;
  toolKind: string;
  toolIdentifier: string;
  effectClass: string | null;
  effectKind: string;
  status: string;
  reasons: string[];
  chains: string[];
  toDo: string | null;
}

export interface AuthorityChains {
  chains: AuthorityChain[];
  returned: number | null;
  truncated: boolean | null;
  pageSize: number | null;
  recorded: number | null;
  standing: number | null;
  superseded: number | null;
  verdictCensus: Record<string, number>;
  approvalsInForce: Record<string, string>;
  effects: ConsequentialEffect[];
  effectCensus: Record<string, number>;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ChainBrief {
  uuid: string;
  workflow: string;
  effect: string;
  digest: string;
  verdict: string;
  hops: Array<{ index: number | null; relation: string; from: ChainNode; to: ChainNode; verdict: string; reasons: string[] }>;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface SupersededToolContract {
  subject: string;
  claimFingerprint: string | null;
  workflow: string | null;
  toolKind: string;
  toolIdentifier: string;
  boundDigest: string | null;
  currentDigest: string | null;
}

export interface ClaimBrief {
  uuid: string;
  claimType: string;
  status: string;
  statement: string;
  /** Served only where the backend marked one: "narrowed" on a supporting claim (athena-backend #248); withdrawn, narrowed or superseded on a contradicted, stale or unknown one (#250). */
  standing?: string;
}

export interface DecisionSupport {
  decision: string | null;
  decisionLabel: string | null;
  revision: number | null;
  fromFindings: string | null;
  claimCap: string | null;
  coverageCap: string | null;
  acceptedRiskCap: string | null;
  policyVersion: string | null;
  composition: WorkflowComposition | null;
  paused: boolean;
  claims: {
    hasClaims: boolean;
    retestPending: boolean;
    contradicted: ClaimBrief[];
    stale: ClaimBrief[];
    unknown: ClaimBrief[];
    supporting: ClaimBrief[];
    supersededToolContracts: SupersededToolContract[];
    authorityChainsBroken: ChainBrief[];
    authorityChainsUnproven: ChainBrief[];
    authorityChainsMissing: ConsequentialEffect[];
    effectClassesUnknown: ConsequentialEffect[];
    /** Rows of a list above the server could not read, by list; absent when every row was read. */
    unreadable?: UnreadableRows;
    /** Current claim versions the backend left out as withdrawn (athena-backend #248); absent where none; null when not a count. */
    withdrawnNotCounted?: number | null;
  };
  note: string;
  /** What Achilles got through and is not closed (server/assurance.ts); absent where Athena-Backend does not say. */
  gotThroughElsewhere?: GotThroughElsewhere;
  /** The agreement the system is tested under, as served (server/assurance.ts); absent where Athena-Backend does not say. */
  testedUnder?: { known: boolean; lines: string[]; warning: string | null };
}

/** Beside the decision, and no part of it. `known` false: not known, and never "none"; `count` is then at least so many, or null. */
export interface GotThroughElsewhere {
  known: boolean;
  why: string | null;
  count: number | null;
  threads: Array<{ handover: string; system: string | null; severity: string | null; says: string | null; state: string | null; gotThroughAt: string | null }>;
}

/** The fields of an asset the tool-contract screen reads (server/assurance.ts AssuranceAsset). */
export interface ToolAsset {
  uuid: string;
  deploymentUuid: string | null;
  kind: string;
  kindLabel: string;
  name: string;
  identifier: string;
  classification: string;
  classificationLabel: string;
  metadata: Record<string, unknown>;
  firstSeen: string | null;
  lastSeen: string | null;
}

// ---- the recorded histories (server/assurance.ts: ApprovalHistory, ToolContractHistory,
// ToolContractBindings, DecisionHistory) ----

/** The page every history read answers with: what it was read for, and how much of it this is. */
export interface HistoryPage {
  /** The deployment the backend answered for; null when it named none. */
  deployment: string | null;
  returned: number | null;
  /** true: the history holds more than this page. null: not said. */
  truncated: boolean | null;
  pageSize: number | null;
  offset: number | null;
  /** Rows of the page's list the server could not read, by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ApprovalVersionTool {
  kind: string | null;
  identifier: string | null;
  contractDigest: string | null;
  boundAt: string | null;
  /** null: no binder on record. */
  boundBy: string | null;
  releasedAt: string | null;
  invalidatedAt: string | null;
  invalidationReason: string | null;
}

export interface ApprovalVersion {
  version: string | null;
  workflow: string | null;
  /** null once withdrawn. */
  digest: string | null;
  withdrawn: boolean | null;
  inForceFrom: string | null;
  /** null while no later version is recorded. */
  inForceUntil: string | null;
  recordedAt: string | null;
  /** null: Athena-Backend serves no declarer for the version (the field absent, or null). */
  declaredBy: string | null;
  tools: ApprovalVersionTool[];
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ApprovalHistory extends HistoryPage {
  workflow: string | null;
  versions: ApprovalVersion[];
  versionCount: number | null;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ToolContractRecord {
  kind: string | null;
  identifier: string | null;
  digest: string | null;
  contract: Record<string, unknown> | null;
  recordedAt: string | null;
  /** null while no later contract of the registration is recorded. */
  supersededAt: string | null;
  /** null: the tool is no longer registered. */
  currentDigest: string | null;
  inForce: boolean | null;
}

export interface ToolContractHistory extends HistoryPage {
  kind: string | null;
  identifier: string | null;
  contracts: ToolContractRecord[];
  contractCount: number | null;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ToolContractBindingRecord {
  subject: string | null;
  workflow: string | null;
  claimFingerprint: string | null;
  kind: string | null;
  identifier: string | null;
  contractDigest: string | null;
  currentDigest: string | null;
  live: boolean | null;
  /** null on a released binding, which holds nothing. */
  superseded: boolean | null;
  boundAt: string | null;
  boundBy: string | null;
  releasedAt: string | null;
  invalidatedAt: string | null;
  invalidationReason: string | null;
}

export interface ToolContractBindings extends HistoryPage {
  kind: string | null;
  identifier: string | null;
  bindings: ToolContractBindingRecord[];
  bindingCount: number | null;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface DecisionTransitionRecord {
  revision: number | null;
  /** null: no decision before (the deployment's first). */
  fromDecision: string | null;
  toDecision: string | null;
  /** null: the writer supplied none. */
  basisDigest: string | null;
  createdAt: string | null;
  /** null: not yet confirmed downstream. */
  deliveredAt: string | null;
}

export interface DecisionHistory extends HistoryPage {
  transitions: DecisionTransitionRecord[];
  transitionCount: number | null;
  /** Rows of a list here the server could not read (server/assurance.ts rowsOf), by list; absent when every row was read. */
  unreadable?: UnreadableRows;
}
