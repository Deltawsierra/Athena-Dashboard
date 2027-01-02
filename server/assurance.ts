/**
 * The dashboard's read/disposition client for the Athena assurance system of
 * record (Athena-Backend, /api/assurance/).
 *
 * The engine tests and the backend records; this is where the desktop console
 * reads what the backend concluded — the deployments under assurance, their
 * findings graded by *how strongly each is known*, the six-state deployment
 * decision, and the Unknowns Register (the gaps the evidence could not close).
 * The browser keeps calling this server same-origin with its session cookie;
 * this server reaches the backend as the signed-in person, with their own
 * backend sign-in (server/person-credential.ts), so the backend's tenant
 * scoping and role checks apply to them; only a stop goes as the stop
 * credential (see server/control-plane.ts). So a screen never learns a second
 * origin or a second auth scheme, and this file is the only place the two
 * vocabularies meet: snake_case from Django is mapped to camelCase here, once.
 *
 * Nothing here decides anything. It surfaces the backend's own conclusions;
 * a release decision stays a human's to make from them.
 */

import {
  call, body, baseUrl, isConfigured, ControlPlaneUnavailable, ControlPlaneUnanswered, ControlPlaneRefused,
  ControlPlaneAnswerTooLarge, ControlPlaneSignInRequired, jsonOf, readStop,
} from "./control-plane";
import { currentPersonState } from "./person-credential";
import { IDEMPOTENCY_HEADER, REPLAYED_HEADER, keyRecordOf, refusesTheKey } from "@shared/idempotency";
import { NOT_A_LIST, readEach, rowsOf, textsOf, withUnreadable, type ListRead, type UnreadableRows } from "@shared/unreadable-rows";
import { retestVerdictOf } from "@shared/scan-verdict";
import type { ClaimStanding, FindingRepair, RepairProperty, RepairRetest } from "@shared/repair-and-standing";
import type { FindingStandard, FindingStandards, StandardReading } from "@shared/finding-standards";
import { basisBeside, type RatioBasis } from "@shared/ratio-basis";
import { MAX_ERROR_ANSWER_BYTES, bodyOf } from "./answer-body";
import { withoutServiceToken } from "./failsafe-service-token";
import type { PauseAnswer, PauseOwed } from "./owed-pauses";
export { NOT_A_LIST, type UnreadableRows };
import { runIdFrom } from "@shared/engine-record";
import type { RetestCheckView } from "@shared/backend-record";
import { FOLLOW_THROUGH_ANSWERS } from "@shared/recovery-record";
import type {
  CoverageGap, CoverageInterval, CoverageSource, FindingRecoveryRecord, FollowThrough, FollowThroughList, RecoveryCondition, RecoveryCoverage,
  RecoveryIncident, RecoveryRecords, RecoveryStep, ResidualUncertainty,
} from "@shared/recovery-record";
import type {
  FindingScope, IncidentScope, ScopeAddedItem, ScopeEvidence, ScopeItem, ScopeItemRef, ScopeRecorded, ScopeRemovedItem,
  ScopeRevision, StepScope,
} from "@shared/incident-scope";
import {
  REFUSAL_CODE, SLUG_REF, UUID_REF, type DeclareScopeBody, type ScopeAssetChoice, type ScopeChoices, type ScopeCurrent,
  type ScopeEvidenceChoice, type ScopeWorkflowChoice,
} from "@shared/scope-declaration";
import {
  KEYED_REFERENCE, MAX_CURSOR_CHARS, RECORDED_AS_OBSERVED_EFFECT, WITHHELD_PREFIX, type ApprovalRecipient, type BindingApproval, type BindingFinding, type ChainOutcomeRow, type ChainOutcomes,
  type EffectExecution, type EffectReading, type EffectReadingAsServed, type EffectReference, type KeyedUnder,
  type ReconciliationReceipt, type ToolBinding, type WindowCount,
} from "@shared/observed-effect";
import { readRetestCheck } from "./backend-scans";

export { ControlPlaneUnavailable, ControlPlaneRefused, ControlPlaneSignInRequired, isConfigured };

// ==== Typed views (camelCase; snake_case stays on the wire) ====

export interface AssuranceEvidence {
  classification: string;
  classificationLabel: string;
  summary: string;
  source: string;
}

export interface AssuranceFinding {
  uuid: string;
  deploymentUuid: string | null;
  findingType: string;
  title: string;
  severity: string;
  /**
   * The finding's confidence, or null when the backend has none. A backend null
   * means nothing computed a confidence for this finding -- it must never be
   * laundered into a number, because a fabricated 0.5 is indistinguishable on
   * screen from a measured 0.5. `Finding.confidence` is nullable with no default
   * for exactly this reason (athena-backend migration 0016).
   */
  confidence: number | null;
  /**
   * The finding's security disposition: its slug, the backend's own label for it,
   * and what that disposition must NOT be read as, where it has a wrong reading
   * worth naming. All three are served rather than derived here: the backend
   * carries the caveat as data (assurance/models.py MUST_NOT_IMPLY) precisely so
   * the API and this console cannot each invent their own wording for it.
   */
  status: string;
  statusLabel: string;
  statusMustNotImply: string | null;
  owner: string | null;
  impact: string;
  businessImpact: string;
  recommendation: string;
  location: string;
  retestRequired: boolean;
  /** The finding's honest evidence class: the weakest link among its evidence. */
  evidenceClass: string;
  evidence: AssuranceEvidence[];
  /** The asset this finding is about, when the backend attributed it to one. */
  assetUuid: string | null;
  assetName: string | null;
  /**
   * Change intelligence (spine): the finding's state vs the deployment's latest
   * scan — "new" | "recurring" | "cleared" (cleared = no longer reported, NOT
   * fixed) — its label, and whether its evidence has gone stale (a retest is due).
   */
  changeStatus: string;
  changeLabel: string;
  ageDays: number | null;
  stale: boolean;
  /**
   * The finding's assurance receipt (spine): a recomputable digest binding it to
   * its evidence hashes. Unsigned: it lets a reader detect a change against a
   * copy obtained independently, and on its own attests nothing -- least of all
   * that the conclusion is true.
   */
  receipt: AssuranceReceipt;
  firstSeen: string | null;
  lastSeen: string | null;
  /**
   * The remediation workflow (Phase 2.3): who the finding is assigned to, and
   * which of the six workflow states it is in. Both READ-ONLY on the finding
   * serializer — moved with the dedicated remediation endpoints. This is the
   * *human process* of fixing, NOT the security disposition: `remediationState`
   * "resolved" means the workflow closed it, never that the finding is fixed in
   * the security sense (see `status`).
   */
  assignee: string | null;
  remediationState: string;
  /**
   * What a closure of this finding stands on: the backend closure gate's own
   * verdict, per finding (athena-backend assurance/retest_closure.py
   * closure_standing). Null when the backend did not serve one -- an older
   * backend, or a shape this server cannot read -- which is "not said", never
   * "verified".
   */
  closure: AssuranceClosure | null;
  /**
   * The scan this finding was ingested from (athena-backend #188,
   * FindingSerializer `scan_uuid` and `engine_run_id` via `Finding.scan`): the
   * backend's scan uuid -- what this dashboard's rows name as `backendScanId`
   * -- and the engine run it names, read by the one rule every run id is
   * (shared/engine-record.ts runIdFrom). Null when the backend served none: a
   * finding filed another way, or an older backend. That is "not said", never
   * "no scan".
   */
  scanUuid: string | null;
  engineRunId: string | null;
  /**
   * The engine's retest verdicts the backend pulled and recorded against this
   * finding as RETEST CHECKS (athena-backend #189, `FindingSerializer.retest_checks`:
   * the latest ten, newest first), each read by its fields (server/backend-scans.ts
   * readRetestCheck). Checks, never closure evidence: `closure` above is what a
   * closure stands on, and no check moves it. Empty when the backend served none.
   */
  retestChecks: RetestCheckView[];
  /**
   * What the finding's repair stands on (athena-backend #248, `FindingSerializer.repair`,
   * assurance/repair_states.py `repair_of`), every word as served (shared/repair-and-standing.ts).
   * Absent when the backend served no `repair` (an older backend); null when it served one
   * this server cannot read as an object. Either is "not said", never a state.
   */
  repair?: FindingRepair | null;
  /** Where its type falls in three published lists (shared/finding-standards.ts); absent from an older backend. */
  standards?: FindingStandards;
  /** How many rows of `evidence` and of `retestChecks` could not be read, by the list's name; absent when every one was. */
  unreadable?: UnreadableRows;
}

/** The closure standings the backend serves, closed. Anything else reads "unknown". */
export const CLOSURE_STANDINGS = [
  "verified_closed",
  "closable",
  "not_closable",
  "closed_without_retest",
  "not_retest_gated",
  // Accepted as residual risk, or a false positive: a human decision, not a
  // closure, so the backend claims no closure standing for it.
  "not_a_closure",
] as const;
export type ClosureStanding = (typeof CLOSURE_STANDINGS)[number] | "unknown";

export interface ClosureRun {
  /** Whether it ran; null when the backend could not read the run. */
  ran: boolean | null;
  /** "passed" | "failed" | "errored" when it ran; "unreadable"; or null when it did not run. */
  outcome: string | null;
}

export interface AssuranceClosure {
  /**
   * "verified_closed" is the only standing that says a closure is effect-backed.
   * "closed_without_retest" is a disposition, never a verified closure;
   * "not_a_closure" is an accepted risk or a false positive; and
   * "unknown" is a standing this server does not know, never read as either.
   */
  standing: ClosureStanding;
  retestRequired: boolean;
  /** Every reason the gate would refuse a closure now; empty when it would stand. */
  reasons: string[];
  /** The latest closure evidence the gate reads, or null when there is none. */
  evidence: {
    uuid: string;
    origin: string;
    contentDigest: string;
    recordedAt: string | null;
    fixtures: {
      vulnerable: ClosureRun;
      repaired: ClosureRun;
      benign: ClosureRun;
      incompleteRepair: Record<string, ClosureRun>;
    };
  } | null;
}

export interface AssuranceReceipt {
  algorithm: string;
  digest: string;
  /** Present on a finding receipt; a deployment receipt reports findingCount. */
  evidenceCount?: number;
  findingCount?: number;
  computedAt: string | null;
}

// The full, versioned Assurance Receipt standard (spine): the roadmap tuple —
// system, receipt version, policy, evidence root, result, per-assessment digests
// — as one deterministic, portable, signable payload (backend RECEIPT_SCHEMA,
// mythos.assurance.receipt/1.0). Its digests let a reader detect a change
// against a copy obtained independently, or one a verified signature covers;
// this copy says itself whether it is signed (`signed`, `unsigned_reason`), and
// the backend's assurance-receipt route always answers unsigned. Never that the
// conclusions are true or the system is secure. Every field is carried at its
// true strength; an undeclared policy reads as declared:false, never invented.
export interface AssuranceReceiptStandard {
  receiptVersion: string;
  system: { name: string; uuid: string; environment: string; environmentLabel: string };
  // A six-state deployment decision, or null when none has been computed yet
  // (never silently read as ready).
  result: { decision: string | null; decisionLabel: string | null };
  // The declared data boundary the receipt is assessed against, honestly: when no
  // boundary was ever approved this is { declared: false } and nothing else — an
  // undeclared boundary is a gap, never a policy we invent to look complete.
  policy:
    | { declared: false }
    | {
        declared: true;
        allowedRegions: string[];
        trainingAllowed: boolean;
        thirdPartySharingAllowed: boolean;
      };
  // The evidence set reduced to its Merkle-style root, with the finding count and
  // hash algorithm alongside.
  evidence: { algorithm: string; root: string; findingCount: number };
  // A digest per computed assessment — it shows a change against an
  // independently held copy, never that the assessment passes.
  assessments: { compliance: string; capabilities: string; boundary: string; bom: string };
  algorithm: string;
  // The top-level deterministic digest over the stable content (the value a
  // signature is taken over). Kept verbatim.
  digest: string;
  // Metadata only, OUTSIDE the hash.
  computedAt: string | null;
  // Whether this copy carries a signature, as the backend says -- outside the
  // digest, like computedAt. null when the backend did not say, which is not
  // the same as false: the page must not print "unsigned" for a silence any
  // more than "signed".
  signed: boolean | null;
  // The backend's own reason this copy is unsigned, verbatim; null when none.
  unsignedReason: string | null;
}

// AI System Capability Map (Phase 1.3): the ground truth of what a deployment
// can *do*, derived from its asset graph and declared tool permissions.
export interface CapabilitySource {
  assetName: string;
  kind: string;
  kindLabel: string;
  classification: string;
  classificationLabel: string;
  managed: boolean;
  detail: string;
}
export interface Capability {
  key: string;
  label: string;
  category: string;
  description: string;
  /** "high" | "elevated" | "baseline". */
  risk: string;
  /** A managed/declared component grants this power. */
  declared: boolean;
  /** Only unmanaged components grant it — a power nobody approved. */
  shadow: boolean;
  sources: CapabilitySource[];
}
export interface CapabilityCategory {
  category: string;
  count: number;
  maxRisk: string;
}
export interface AssuranceCapabilityMap {
  capabilities: Capability[];
  categories: CapabilityCategory[];
  summary: { total: number; highRisk: number; elevated: number; baseline: number; declared: number; shadow: number };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// System / Route Map (Phase 1.6): the layered data-flow graph, app → gateway →
// model → data → tools → logs.
export interface RouteNode {
  uuid: string;
  name: string;
  kind: string;
  kindLabel: string;
  classification: string;
  classificationLabel: string;
  layer: string;
  shadow: boolean;
  providerName: string | null;
}
export interface RouteEdge {
  source: string;
  target: string;
  kind: string;
  label: string;
  /** Declared: the inventory attests it. Inferred: the reference pipeline spine. */
  declared: boolean;
}
export interface RouteLayer {
  key: string;
  label: string;
  nodes: RouteNode[];
}
/**
 * A reference the inventory declares and discovery could not place. The backend
 * resolves every asset-to-asset edge at read time from strings in the asset's
 * metadata, and BOTH readers of that graph -- the reach assessment and the route
 * map -- now report a miss in this one shape, so the console describes the same
 * gap the same way wherever it surfaces it.
 *
 * `mechanism` says which kind of declaration failed: "tools" is an agent naming a
 * tool it cannot reach, "server" is a component naming a backend that is not
 * there, "identity" is an agent naming the account it acts as. They are different
 * conversations and the wording follows the mechanism.
 *
 * `reason` says HOW it failed, and the three are different findings: "not_found"
 * names nothing discovery placed; "ambiguous" names more than one component, and
 * the backend followed it to every one; "names_a_principal" names an agent or a
 * service account where a tool or backend belongs; "superseded_identity" was
 * followed, to or from a component recorded under identity rules no scan has
 * re-recorded since, and a rescan is what confirms it; "legacy_unnamed_agent"
 * was declared by the one row the old identity rules wrote for every unnamed
 * agent at once, which a rescan does not re-record: it records each unnamed
 * agent under a row of its own. Null when the control plane did not
 * say -- it predates the field -- which is none of these.
 *
 * `reasons` is every reason the reference is reported for, `reason` first. One
 * reference is one row however many hold -- an ambiguous reference with a
 * superseded candidate is both -- because a row per reason counted one reference
 * twice in every total built on the list. A control plane that predates the list
 * sends `reason` alone, and its list is that one reason, or empty when it sent
 * none.
 */
export interface UnresolvedReference {
  source: string;
  sourceKind: string;
  reference: string;
  mechanism: string;
  reason: string | null;
  reasons: string[];
}
export interface AssuranceRouteMap {
  layers: RouteLayer[];
  nodes: RouteNode[];
  edges: RouteEdge[];
  unresolved: UnresolvedReference[] | null;
  summary: {
    nodeCount: number;
    edgeCount: number;
    declaredEdges: number;
    inferredEdges: number;
    shadowNodes: number;
    // Nullable for the same reason as the list. Counted by the control plane, so
    // a 0 here is its statement that it placed everything -- not this console's
    // guess when it was told nothing.
    unresolvedEdges: number | null;
    unresolvedToolReferences: number | null;
    unresolvedServerReferences: number | null;
    unresolvedIdentityReferences: number | null;
    layersPresent: string[];
    logsObserved: boolean;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// AI-BOM (Phase 1.7): the AI supply-chain bill of materials — an exportable
// inventory of components and the providers behind them, with the backend's
// (unsigned) digest over it.
export interface BomComponent {
  uuid: string;
  name: string;
  kind: string;
  kindLabel: string;
  identifier: string;
  classification: string;
  classificationLabel: string;
  shadow: boolean;
  providerUuid: string | null;
  providerName: string | null;
  facts: Record<string, unknown>;
  firstSeen: string | null;
  lastSeen: string | null;
}
export interface BomProviderFact {
  field: string;
  fieldLabel: string;
  value: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  source: string;
  sourceLabel: string;
}
export interface BomProvider {
  uuid: string;
  name: string;
  kind: string;
  kindLabel: string;
  region: string;
  declaredFacts: BomProviderFact[];
  declaredFieldCount: number;
  weakestEvidence: string | null;
}
export interface AssuranceAiBom {
  format: string;
  version: string;
  deployment: { uuid: string; name: string };
  components: BomComponent[];
  providers: BomProvider[];
  summary: {
    componentCount: number;
    providerCount: number;
    shadowComponents: number;
    componentsByKind: Record<string, number>;
    componentsByClassification: Record<string, number>;
    declaredFactCount: number;
    weakestEvidence: string | null;
  };
  receipt: { algorithm: string; digest: string };
  generatedAt: string | null;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface AssuranceDeployment {
  uuid: string;
  name: string;
  environment: string;
  /** One of the six decision states, or null when nothing has been assessed. */
  decision: string | null;
  decisionLabel: string;
  description: string;
  findingCount: number;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * The backend engagement this deployment was ingested under (athena-backend
   * #188, DeploymentSerializer `engagement_id`): what a dashboard client's
   * `backendEngagementId` names, so a client's deployments are read by it. Null
   * when the backend served none.
   */
  engagementId: number | null;
}

export interface AssuranceAsset {
  uuid: string;
  deploymentUuid: string | null;
  kind: string;
  kindLabel: string;
  name: string;
  identifier: string;
  classification: string;
  classificationLabel: string;
  provider: number | null;
  /** The provider this asset resolves to, by uuid — the join key to its profile. */
  providerUuid: string | null;
  providerName: string | null;
  findingCount: number;
  metadata: Record<string, unknown>;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface AssuranceProviderAssertion {
  uuid: string;
  field: string;
  fieldLabel: string;
  value: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  source: string;
  sourceLabel: string;
  notes: string;
  updatedAt: string | null;
}

export interface AssuranceProvider {
  uuid: string;
  name: string;
  kind: string;
  kindLabel: string;
  region: string;
  notes: string;
  evidenceClass: string;
  assertions: AssuranceProviderAssertion[];
  /**
   * The vendor's declared assurance profile: how many facts it has declared, and
   * the WEAKEST evidence class among them (null when nothing is declared).
   */
  profile: { declaredFields: number; weakestEvidence: string | null };
}

export interface AssuranceUnknown {
  uuid: string;
  deploymentUuid: string | null;
  findingUuid: string | null;
  question: string;
  whyItMatters: string;
  evidenceNeeded: string;
  deploymentImpact: string;
  impactLabel: string;
  status: string;
  statusLabel: string;
  source: string;
  owner: string | null;
  notes: string;
  reviewBy: string | null;
  firstSeen: string | null;
  lastSeen: string | null;
}

// ==== Remediation workflow (Phase 2.3) ====
//
// A finding's remediation workflow is the *human process* of getting it fixed —
// who owns it and where it is in the six-state pipeline (new → triaged →
// in_progress → in_review → resolved, with wont_fix off to the side). It is
// tracked and audited separately from the security disposition: a workflow move
// never changes the finding's severity, status or the deployment's decision, and
// `resolved` here means the process closed the ticket, NOT that the finding is
// fixed in the security sense. Every move is recorded as an event.

export interface RemediationEvent {
  fromState: string | null;
  toState: string;
  actor: string | null;
  note: string;
  createdAt: string | null;
}
export interface AssuranceRemediation {
  state: string;
  stateLabel: string;
  assignee: string | null;
  events: RemediationEvent[];
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

/** One user a remediation assignment may target (Phase 2.3 assignable-users
 *  picker). `display` is the user's full name when set, the username otherwise. */
export interface AssuranceAssignableUser {
  username: string;
  display: string;
}
/** The scoped set of users a finding's remediation work may be assigned to,
 *  plus the current assignee. Mirrors the backend `assignable` action: active
 *  users only, ordered by username — the exact set the assign action accepts. */
export interface AssuranceAssignable {
  assignable: AssuranceAssignableUser[];
  current: string | null;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface AssuranceStatus {
  configured: boolean;
  /** Whether the backend answered. null = not known: nothing was sent (the person has no sign-in it takes). */
  reachable: boolean | null;
  /** Whether the backend accepted the signed-in person's own sign-in. null = could not tell. */
  authorized: boolean | null;
  url: string | null;
  detail: string;
  /**
   * "backend_sign_in_required" when the person has no sign-in the backend takes
   * (nothing was sent): the view offers to sign in to Athena-Backend. Absent otherwise.
   */
  code?: string;
  /** The backend username the person is signed in as, when they are. */
  signedInAs?: string | null;
}

// ==== Data Boundary Assessment (Phase 1.4) ====

export interface DataBoundaryPosture {
  value: string;
  evidenceClass: string;
}
export interface DataBoundaryFlow {
  providerUuid: string;
  providerName: string;
  kind: string;
  kindLabel: string;
  assets: string[];
  region: DataBoundaryPosture | null;
  training: DataBoundaryPosture | null;
  /** "approved" | "violation" | "unknown". */
  status: string;
  violations: string[];
  unknowns: string[];
}
export interface DataBoundaryShadow {
  assetName: string;
  kind: string;
  kindLabel: string;
  identifier: string;
}
export interface DataBoundaryPolicy {
  allowedRegions: string[];
  trainingAllowed: boolean;
  thirdPartySharingAllowed: boolean;
  notes: string;
  updatedAt: string | null;
}
export interface AssuranceDataBoundary {
  /** Whether an approved boundary has been declared. */
  declared: boolean;
  policy: DataBoundaryPolicy | null;
  flows: DataBoundaryFlow[];
  shadowDestinations: DataBoundaryShadow[];
  summary: { approved: number; violations: number; unknowns: number; shadowDestinations: number };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}
/** The approved boundary a human declares (the PUT body). */
export interface DataBoundaryInput {
  allowedRegions: string[];
  trainingAllowed: boolean;
  thirdPartySharingAllowed: boolean;
  notes?: string;
}

// ==== Compliance Map (Phase 2.1) ====
//
// An HONEST gap map of a deployment's findings against the compliance
// frameworks, not a certificate. A "touched" control is a control with an open
// finding against it — its `activeFindingCount` and `worstSeverity` are the gap
// signal, never a claim the control is met. Finding types no framework claims
// (`unmapped`) and the raw engine taxonomy the engine cited (`engineReferences`,
// CWE/OWASP-by-id) ride alongside, surfaced rather than hidden.

export interface ComplianceControl {
  controlId: string;
  name: string | null;
  family: string | null;
  familyName: string | null;
  /** Whether the control is in the catalogue, or only referenced by a finding. */
  catalogued: boolean;
  activeFindingCount: number;
  resolvedFindingCount: number;
  /** The worst severity among this control's findings, or null when none. */
  worstSeverity: string | null;
  findingTypes: string[];
}
export interface ComplianceFramework {
  key: string;
  name: string;
  controls: ComplianceControl[];
  summary: { controlsTouched: number; controlsWithActiveFindings: number; worstSeverity: string | null };
  /** Of an edition read from a published map: who assigned its items, and the finding types without one. Absent where the backend serves none. */
  assigned?: string | null;
  withoutAnItem?: { findingType: string; reads: string; why: string | null; activeFindingCount: number }[];
}
export interface ComplianceUnmapped {
  findingType: string;
  activeFindingCount: number;
  resolvedFindingCount: number;
  worstSeverity: string | null;
}
export interface ComplianceEngineReference {
  taxonomy: string;
  id: string;
  /** The code as a reader sees it: one of the LLM list with its year, or that none was stated. */
  shown: string;
  findingCount: number;
  findingTypes: string[];
}
export interface AssuranceCompliance {
  frameworks: ComplianceFramework[];
  unmapped: ComplianceUnmapped[];
  engineReferences: ComplianceEngineReference[];
  summary: {
    totalFindings: number;
    activeFindings: number;
    resolvedFindings: number;
    mappedFindingTypes: number;
    unmappedFindingTypes: number;
    frameworks: number;
    controlsTouched: number;
    controlsWithActiveFindings: number;
    worstSeverity: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Business-impact Map (Phase 2.4) ====
//
// An HONEST map of a deployment's findings onto the business-impact dimensions
// they implicate — inferred *potential* exposure, never a realized loss or a
// dollar figure. A dimension is implicated only by its ACTIVE findings; its
// `exposureBand` (elevated/moderate/low) is an ORDINAL signal of how much is at
// stake, not a quantity, and is null when nothing is active — read as "no active
// exposure", never "safe". The finding types no dimension claims (`unmapped`)
// ride alongside, surfaced rather than hidden.

export interface BusinessImpactDimension {
  key: string;
  label: string;
  description: string;
  activeFindingCount: number;
  resolvedFindingCount: number;
  /** The worst severity among this dimension's ACTIVE findings, or null when none. */
  worstSeverity: string | null;
  /** Ordinal exposure signal (elevated/moderate/low), or null when nothing is active. */
  exposureBand: string | null;
  findingTypes: string[];
}
export interface BusinessImpactUnmapped {
  findingType: string;
  activeFindingCount: number;
  resolvedFindingCount: number;
  worstSeverity: string | null;
}
export interface AssuranceBusinessImpact {
  dimensions: BusinessImpactDimension[];
  unmapped: BusinessImpactUnmapped[];
  summary: {
    totalFindings: number;
    activeFindings: number;
    resolvedFindings: number;
    mappedFindingTypes: number;
    unmappedFindingTypes: number;
    dimensions: number;
    dimensionsTouched: number;
    dimensionsWithActiveExposure: number;
    worstSeverity: string | null;
    worstExposureBand: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Third-Party Vendor Assurance (commercial spine) ====
//
// The posture of the vendors a deployment leans on. It runs no scan: it
// reconciles each vendor's graded assertions (the Provider Assurance Profile),
// the components that depend on it, and the ungoverned dependencies, into a
// per-vendor posture a procurement/third-party-risk reader can act on. HONEST by
// construction: a vendor claim reads as a vendor claim — an assertion is
// `independentlyEvidenced` only when backed by evidence stronger than a bare
// vendor claim AND from a non-self-declared source, otherwise it is carried at
// its true (vendor-asserted / self-attested) strength and counted a gap. Nothing
// is claimed secure: `postureBand` is an ordinal risk band (high/elevated/
// baseline) derived from the WEAKEST evidence, a concern signal, never a grade.

/** One declared vendor fact, evidence-graded, with its honest independence flag. */
export interface VendorAssertion {
  field: string;
  fieldLabel: string;
  value: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  source: string;
  sourceLabel: string;
  /**
   * True ONLY when backed by evidence stronger than a bare vendor claim and from
   * a source that is not the vendor's own say-so. A vendor_asserted (or weaker)
   * class, or a self_declared source, is never independently evidenced.
   */
  independentlyEvidenced: boolean;
  /** A weak or self-attested fact is a gap — the profile's soft spot, surfaced. */
  gap: boolean;
}
/** A component that depends on a vendor. */
export interface VendorDependentAsset {
  assetName: string;
  kind: string;
  kindLabel: string;
  classification: string;
  classificationLabel: string;
  managed: boolean;
}
export interface Vendor {
  providerUuid: string;
  providerName: string;
  kind: string;
  kindLabel: string;
  region: string;
  assertions: VendorAssertion[];
  dependentAssets: VendorDependentAsset[];
  /** Human-readable gaps: weak/self-attested claims, unmanaged dependencies. */
  gaps: string[];
  /** The softest evidence class among the assertions, or null when none. */
  weakestEvidence: string | null;
  /** Ordinal risk band (high/elevated/baseline); a concern signal, never "secure". */
  postureBand: string;
  summary: {
    assertionCount: number;
    independentlyEvidenced: number;
    /** Assertions read as vendor-asserted / self-attested (a gap). */
    vendorAsserted: number;
    gapCount: number;
    dependentAssetCount: number;
    unmanagedDependencies: number;
  };
}
/** A dependency with no vendor behind it and/or an unmanaged (shadow) component. */
export interface UngovernedDependency {
  assetName: string;
  kind: string;
  kindLabel: string;
  classification: string;
  classificationLabel: string;
  /** "no_provider" | "no_provider_and_unmanaged" | "unmanaged". */
  reason: string;
}
export interface AssuranceVendorAssurance {
  vendors: Vendor[];
  ungovernedDependencies: UngovernedDependency[];
  summary: {
    vendors: number;
    assertionsTotal: number;
    assertionsByEvidenceStrength: Record<string, number>;
    independentlyEvidenced: number;
    vendorAsserted: number;
    gaps: number;
    providerLessDependencies: number;
    unmanagedDependencies: number;
    /** Most concerning band across vendors, or null when no vendors. */
    worstPostureBand: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Executive Summary (commercial spine) ====
//
// The assurance graph rolled up for a leadership reader — asset coverage,
// evidence distribution, finding posture by severity, remediation velocity, the
// six-state decision, an ordinal posture and assurance-maturity band, and a
// headline from each sibling assessment. Every value is a real count, a TRUE
// ratio of two real counts, or an ordinal band. There is NO dollar figure, ROI
// amount, or realized-loss number anywhere, by design; a ratio the backend could
// not compute (a zero denominator) is carried as `null`, never a fake 0%. A
// resolved *remediation* is a process claim (someone called the work done),
// never the security disposition; nothing here says the system is secure.
export interface ExecutiveAssetCoverage {
  totalAssets: number;
  classified: number;
  managed: number;
  unknown: number;
  shadow: number;
  highRisk: number;
  byClassification: Record<string, number>;
  /** classified / total, or null when there are no assets (never a fake 0). */
  coverageRatio: number | null;
  /** managed / total, or null when there are no assets (never a fake 0). */
  managedRatio: number | null;
  /** The counts behind each ratio (shared/ratio-basis.ts); absent from a backend that serves none. */
  coverageRatioBasis?: RatioBasis | null;
  managedRatioBasis?: RatioBasis | null;
}
export interface ExecutiveEvidence {
  byClass: Record<string, number>;
  independentlyEvidenced: number;
  unverified: number;
  findingCount: number;
}
export interface ExecutiveFindings {
  total: number;
  active: number;
  resolved: number;
  activeBySeverity: Record<string, number>;
  worstActiveSeverity: string | null;
}
export interface ExecutiveRemediation {
  open: number;
  resolved: number;
  wontFix: number;
  byState: Record<string, number>;
  statesReached: string[];
  eventCount: number;
  /**
   * A PROCESS claim: resolved-in-workflow over all findings, or null when there
   * are no findings. NOT a security closure rate — a finding is securely closed
   * only through its status, which the decision already reflects.
   */
  resolutionRatio: number | null;
  /** The counts behind it (shared/ratio-basis.ts); absent from a backend that serves none. */
  resolutionRatioBasis?: RatioBasis | null;
}
export interface ExecutiveAssessments {
  compliance: { controlsWithActiveFindings: number; worstSeverity: string | null };
  businessImpact: { dimensionsWithActiveExposure: number; worstExposureBand: string | null };
  capabilities: { highRisk: number; shadow: number };
  boundary: { declared: boolean; violations: number; unknowns: number; shadowDestinations: number };
  vendors: {
    vendors: number;
    gaps: number;
    worstPostureBand: string | null;
    independentlyEvidenced: number;
    vendorAsserted: number;
  };
}
export interface AssuranceExecutiveSummary {
  system: { name: string; uuid: string; environment: string; environmentLabel: string };
  /** The standing six-state decision, or null when none has been computed. */
  decision: { decision: string | null; decisionLabel: string | null };
  assetCoverage: ExecutiveAssetCoverage;
  evidence: ExecutiveEvidence;
  findings: ExecutiveFindings;
  remediation: ExecutiveRemediation;
  assessments: ExecutiveAssessments;
  /** Ordinal risk posture (high/elevated/baseline); never "secure". */
  posture: string;
  /** Ordinal assurance-maturity band; describes evidence coverage, never security. */
  assuranceMaturity: string;
}

// ==== Operational / continuous-assurance roll-up (commercial spine) ====
//
// Where a deployment sits in the continuous-assurance loop (Discover → Assess →
// Remediate → Retest → Monitor-change → Reassess), tying together the signals the
// rest of the spine already computes — evidence freshness/staleness, the change
// backlog needing reassessment, remediation velocity, and the standing six-state
// decision — under one ordinal readiness band. A REUSE-ONLY read: it re-derives
// nothing. HONEST by construction and never green-by-default: the readiness band
// is ordinal and weakest-wins (steady > attention > stale), an unassessed or empty
// deployment lands honestly in `stale` (never a clean pass), every ratio is `null`
// when there is no basis to compute it (never a fake 0%), the six-state decision is
// None-safe, and a resolved remediation is a PROCESS claim, never a security
// closure. There is no dollar figure or realized-loss number anywhere.
export interface AssuranceOperationalAssurance {
  system: { name: string; uuid: string; environment: string; environmentLabel: string };
  /** The standing six-state decision, or null when none has been computed. */
  decision: { decision: string | null; decisionLabel: string | null };
  evidenceFreshness: {
    total: number;
    /** Findings whose evidence was re-observed within the TTL. */
    current: number;
    /** Findings whose evidence has aged past the TTL — a retest is due. */
    stale: number;
    ttlDays: number | null;
    /** current / total, or null when there are no findings to age (never a fake 0). */
    freshnessRatio: number | null;
    /** The counts behind it (shared/ratio-basis.ts); absent from a backend that serves none. */
    freshnessRatioBasis?: RatioBasis | null;
  };
  changeBacklog: {
    total: number;
    new: number;
    recurring: number;
    cleared: number;
    byStatus: Record<string, number>;
    /** new + cleared: what moved and so needs a fresh look (recurring is steady state). */
    needsReassessment: number;
    /** needsReassessment / total, or null when there are no findings (never a fake 0). */
    needsReassessmentRatio: number | null;
    /** The counts behind it (shared/ratio-basis.ts); absent from a backend that serves none. */
    needsReassessmentRatioBasis?: RatioBasis | null;
  };
  /** Remediation velocity, reused wholesale from the workflow roll-up — same shape
   *  as the executive summary's. A resolved state is a PROCESS claim (work called
   *  done), never a security closure. */
  remediation: ExecutiveRemediation;
  /** Ordinal operational-readiness band (steady/attention/stale), weakest-wins.
   *  Describes the assurance loop, never that the system is healthy or secure. */
  readiness: string;
  summary: {
    totalFindings: number;
    currentEvidence: number;
    staleEvidence: number;
    freshnessRatio: number | null;
    freshnessRatioBasis?: RatioBasis | null;
    needsReassessment: number;
    needsReassessmentRatio: number | null;
    needsReassessmentRatioBasis?: RatioBasis | null;
    openRemediation: number;
    resolvedRemediation: number;
    decision: string | null;
    readiness: string;
  };
}

// ==== Vertical Assurance Packs (commercial spine) ====
//
// A pack is a curated, code-only catalog entry read through an industry lens: the
// control frameworks it emphasizes (identifiers the compliance map already
// defines), the regulatory regimes it targets, and the evidence a buyer in that
// vertical expects. Applying a pack filters the compliance map to those
// frameworks — it computes no new controls. HONEST about the difference between a
// framework we compute and a regime we do not: a pack's `regulatoryRegimes` are
// carried as CONTEXT, each with a note that Athena holds no control catalog for
// it, and never as scored coverage; and a touched control is an open gap, never
// "passed" or "compliant".

/** The catalog view of one pack (identity, emphasized frameworks, regimes). */
export interface AssurancePack {
  key: string;
  name: string;
  vertical: string;
  description: string;
  /** The framework identifiers this pack emphasizes (kept verbatim). */
  frameworks: string[];
  /** Framework id → display name, for the emphasized frameworks. */
  frameworkNames: Record<string, string>;
  /** The regulatory regimes this vertical answers to — context, not coverage. */
  regulatoryRegimes: string[];
  evidenceExpectations: string[];
}
export interface AssurancePacksCatalog {
  packs: AssurancePack[];
  summary: { packs: number };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}
/**
 * A regulatory regime carried as CONTEXT, never computed coverage. The note is
 * kept verbatim — it is the "not computed coverage" disclaimer that must be
 * rendered so a reader never mistakes the regime for scored/passing coverage.
 */
export interface RegulatoryRegime {
  name: string;
  note: string;
}
export interface AssurancePackApplied {
  pack: AssurancePack;
  /** The emphasized frameworks' compliance slices, verbatim (a touched control
   *  is an open gap, carried through unchanged — never "passed"). */
  frameworks: ComplianceFramework[];
  regulatoryRegimes: RegulatoryRegime[];
  summary: {
    frameworksEmphasized: number;
    controlsTouched: number;
    controlsWithActiveFindings: number;
    worstSeverity: string | null;
    totalFindings: number;
    activeFindings: number;
    resolvedFindings: number;
    unmappedFindingTypes: number;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Identity Assurance & Effective Access (Phase 3.1) ====
//
// The honest inventory of a deployment's PRINCIPALS — the identities that can act
// (service accounts, agents, and the app/model surface itself) — and what each can
// effectively REACH, by direct and transitive paths through the asset graph. A
// computed read, never stored. It never claims least privilege is satisfied or an
// identity is secure: it reports powers, transitive reach, and gaps only. A shadow
// (unmanaged) principal reads as shadow with its risk raised; a transitive path is
// reported only where a declared edge evidences every hop, never invented.

/** One source that grants a principal a held capability: the component and the
 *  declared permission string that attests it. */
export interface AccessCapabilitySource {
  assetName: string;
  permission: string;
}
/** A sensitive capability a principal wields, via its own or a reached tool's
 *  declared permissions. `risk` is the capability's ordinal band. */
export interface AccessCapability {
  key: string;
  label: string;
  category: string;
  risk: string;
  sources: AccessCapabilitySource[];
}
/**
 * One thing a principal can effectively reach: a concrete component (a data store,
 * an MCP server, a tool) or a capability-power. `via` is the declared path the
 * reach followed, hop by hop — evidenced, never invented. `targetClassification`
 * is null for a capability-power reach.
 */
export interface AccessReach {
  target: string;
  targetKind: string;
  targetKindLabel: string;
  targetClassification: string | null;
  targetManaged: boolean;
  via: string[];
  capability: string;
  risk: string;
}
/** An identity-assurance gap surfaced on a principal (privileged access, over-broad
 *  reach, shadow identity, ungoverned reach, orphaned). Its ordinal `risk`, a human
 *  `detail`, and the type-specific arrays the backend carried. */
export interface AccessGap {
  type: string;
  risk: string;
  detail: string;
  capabilities?: string[];
  categories?: string[];
  targets?: string[];
}
/** One principal: an identity that can act, its held capabilities, effective reach,
 *  identity-assurance gaps, and an honest risk band. `classification` is null for
 *  the deployment's own app/model base principal. */
export interface AccessPrincipal {
  key: string;
  name: string;
  kind: string;
  kindLabel: string;
  classification: string | null;
  classificationLabel: string | null;
  managed: boolean;
  shadow: boolean;
  /** "high" | "elevated" | "standard" — derived from the sensitive powers held. */
  privilegeLevel: string;
  capabilities: AccessCapability[];
  effectiveReach: AccessReach[];
  gaps: AccessGap[];
  risk: string;
  // Convenience flags the summary rolls up (concern signals, never a "pass").
  privileged: boolean;
  overBroad: boolean;
  orphaned: boolean;
}
export interface AssuranceEffectiveAccess {
  principals: AccessPrincipal[];
  /**
   * Declared references this assessment could not place. A reach computed over a
   * graph with dangling references is a reach over an incomplete graph, and a
   * reader is entitled to know that before treating "no high-risk reach" as
   * reassurance.
   */
  unresolved: UnresolvedReference[] | null;
  summary: {
    principals: number;
    privileged: number;
    shadow: number;
    orphaned: number;
    overBroad: number;
    highRiskReach: number;
    unresolvedReferences: number | null;
    /** Most concerning risk across principals, or null when there are none. */
    worstRisk: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Ripple Effect / blast radius (Phase 2.5) ====
//
// For each origin worth tracing — an active high/critical finding tied to a
// component, or a privileged / high-risk principal — a FEW WELL-SUPPORTED
// downstream consequences a compromise of it could have, each tied to the evidenced
// path that supports it. Reads only the effective-access reach graph and the data
// boundary, so it re-derives no reachability. Every consequence is potential and
// evidence-based, never a realized harm or a monetary figure; the list is ranked
// and bounded to the well-supported core, and the full evidenced count is reported
// so the bounding is visible. An origin with no evidenced downstream reach reads
// honestly as such, never as safe or contained.

export interface RippleFinding {
  uuid: string;
  findingType: string;
  severity: string;
  title: string;
}
export interface RippleOrigin {
  key: string;
  origin: string;
  originTypes: string[];
  reasons: string[];
  risk: string;
  findings: RippleFinding[];
  // Present when the origin is (also) a principal.
  principalKind?: string;
  principalKindLabel?: string;
  privilegeLevel?: string;
  /** Whether the origin has any evidenced downstream reach. False is NOT "safe". */
  evidencedReach: boolean;
  consequenceCount: number;
  /** The honest note carried when there is no evidenced downstream reach. */
  note: string | null;
}
export interface RippleConsequence {
  origin: string;
  originKey: string;
  consequence: string;
  category: string;
  categoryLabel: string;
  target: string;
  targets: string[];
  via: string[];
  risk: string;
  /** Always true — a potential effect, never a realized harm. */
  potential: boolean;
  evidenceBasis: string[];
}
export interface AssuranceRippleEffect {
  origins: RippleOrigin[];
  consequences: RippleConsequence[];
  summary: {
    origins: number;
    originsWithReach: number;
    consequences: number;
    /** The full evidenced count before bounding — the bounding is visible. */
    evidencedConsequences: number;
    bounded: boolean | null;
    byCategory: Record<string, number>;
    worstRisk: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Credential-gated posture (Phase 3.2 / 3.3 / 3.4) ====
//
// The three posture domains — cloud, secrets, repo — read a customer's cloud
// account, secret store, or source-control/CI through credentials the customer
// grants. INERT BY DEFAULT: with no configured credentials a domain makes no fetch
// and returns `{connected: false, ...}` with the catalog of checks it WOULD run.
// An inert domain reads as "not connected", never "all clear". When connected, a
// `pass` is the observed absence of one gap, never a claim the system is secure.

/** The posture catalog: which domains exist and whether each is configured. */
export interface PostureDomainRef {
  name: string;
  label: string;
  configured: boolean;
  /** How much of it was read the last time; null where the backend did not say. No source is asked for it. */
  reading: { standing: string; standingWords: string; lastReadAt: string | null; resources: PostureReadingRow[] } | null;
}
/** How much of one part of a source was read, in the backend's words. */
export interface PostureReadingRow {
  resource: string;
  /** "whole" | "must_be_read_anew" | "not_known". */
  standing: string;
  standingWords: string;
  readAnewSince: string | null;
  /** Why the reading ended where it did; null where it was not said. */
  why: string | null;
  pages: number | null;
}
export interface AssurancePostureCatalog {
  domains: PostureDomainRef[];
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}
/** One curated check as it appears in the catalog (no result — safe to show even
 *  when the domain is inert). */
export interface PostureCheckCatalog {
  check: string;
  title: string;
  severity: string;
  category: string;
  resource: string;
  description: string;
}
/** The honest answer to one check over observed data. `evidenceClass` reflects HOW
 *  it was determined (configuration- vs technically-verified). */
export interface PostureFinding {
  check: string;
  title: string;
  /** "pass" | "gap" | "unknown". */
  status: string;
  severity: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  detail: string;
  resource: string;
  category: string;
  /** What became of the field the check reads, in the backend's words; null where it did not say. */
  fieldStateWords: string | null;
}
export interface AssurancePostureDomain {
  domain: string;
  domainLabel: string;
  connected: boolean;
  /** The "not configured" reason on an inert domain; null when connected. */
  detail: string | null;
  checks: PostureCheckCatalog[];
  findings: PostureFinding[];
  /** How much of each part was read; null where the backend did not say, as in a report stored before it did. */
  reading: PostureReadingRow[] | null;
  summary: {
    connected: boolean;
    planned: number;
    total: number;
    pass: number;
    gap: number;
    unknown: number;
    gapsBySeverity: Record<string, number>;
    maxRisk: string;
    /** The weakest evidence behind any finding — present only when connected. */
    weakestEvidence: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Personal Context Exposure (Phase 3.5) ====
//
// What personal / customer data the deployment holds, in which data-bearing
// components, and which principals can reach it. Reuses the effective-access reach
// graph and the data boundary. An UNCLASSIFIED data store reads as UNKNOWN
// (personal-data exposure cannot be ruled out), never "no PII". No data value is
// ever emitted.

/** A principal that can reach a data store, read from the evidenced reach graph. */
export interface PersonalReader {
  principal: string;
  principalKind: string;
  principalKindLabel: string;
  privilegeLevel: string;
  shadow: boolean;
  overBroad: boolean;
  risk: string;
  via: string[];
}
/** A personal-context gap. The roll-up variant also carries `assetName`. */
export interface PersonalGap {
  type: string;
  risk: string;
  detail: string;
  principals?: string[];
  assetName?: string;
}
export interface PersonalStore {
  assetName: string;
  kind: string;
  kindLabel: string;
  identifier: string;
  classification: string;
  classificationLabel: string;
  managed: boolean;
  providerName: string | null;
  /** "personal" | "unknown" | ... — "unknown" is not "no PII". */
  dataSensitivity: string;
  personalData: boolean;
  signals: string[];
  evidenceClass: string;
  evidenceClassLabel: string;
  reachableBy: PersonalReader[];
  readerCount: number;
  gaps: PersonalGap[];
  risk: string;
}
export interface AssurancePersonalContext {
  stores: PersonalStore[];
  gaps: PersonalGap[];
  summary: {
    dataBearingComponents: number;
    personalDataComponents: number;
    unclassifiedComponents: number;
    reachableByShadow: number;
    reachableByOverBroad: number;
    crossingBoundary: number;
    gaps: number;
    worstRisk: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Data Lifecycle Review (Phase 3.5) ====
//
// The lifecycle stages evidenced in the graph — collected, transmitted, processed,
// logged, retained, reused, deleted — the components that evidence each (at their
// true evidence strength), and the gaps where a stage has no evidenced control. An
// UNEVIDENCED stage reads "not evidenced", never "compliant"; a weakly-evidenced
// (vendor-asserted) control is still a gap.

export interface LifecycleComponent {
  name: string;
  kindLabel: string;
  how: string;
  evidenceClass: string;
  evidenceClassLabel: string;
}
export interface LifecycleStage {
  stage: string;
  stageLabel: string;
  /** A control stage (logged/retained/reused/deleted) vs a flow stage. */
  controlStage: boolean;
  evidenced: boolean;
  components: LifecycleComponent[];
  /** The weakest evidence behind the stage, or null when unevidenced. */
  weakestEvidence: string | null;
  weakestEvidenceLabel: string | null;
  gap: boolean | null;
  gapDetail: string | null;
  risk: string;
}
export interface LifecycleGap {
  stage: string;
  stageLabel: string;
  risk: string;
  detail: string;
}
export interface AssuranceDataLifecycle {
  stages: LifecycleStage[];
  gaps: LifecycleGap[];
  summary: {
    stagesTotal: number | null;
    evidenced: number | null;
    notEvidenced: number;
    controlGaps: number;
    worstRisk: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Training / Reuse Review (Phase 3.5) ====
//
// Whether customer / internal data is reused for training, sharing or retention —
// VERIFIED vs merely ASSERTED — per provider, each posture carried at its true
// evidence class. A vendor_asserted "we don't train on your data" reads as
// vendor-asserted, never verified; an unstated reuse policy is a gap (reuse cannot
// be ruled out), never "safe".

export interface ReusePosture {
  field: string;
  fieldLabel: string;
  concern: string;
  value: string;
  /** "reused" | "not_reused" | "unknown". */
  posture: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  source: string;
  sourceLabel: string;
  /** True ONLY when independently evidenced — a vendor claim never upgrades. */
  verified: boolean;
}
export interface TrainingDependentAsset {
  assetName: string;
  kind: string;
  kindLabel: string;
  classification: string;
  classificationLabel: string;
  managed: boolean;
}
export interface TrainingGap {
  type: string;
  field: string;
  risk: string;
  detail: string;
  providerName?: string;
}
export interface TrainingProvider {
  providerUuid: string;
  providerName: string;
  kind: string;
  kindLabel: string;
  dependentAssets: TrainingDependentAsset[];
  postures: ReusePosture[];
  reusePossible: boolean;
  reuseDeclared: boolean;
  gaps: TrainingGap[];
  risk: string;
}
export interface AssuranceTrainingReuse {
  providers: TrainingProvider[];
  gaps: TrainingGap[];
  summary: {
    providers: number;
    reuseDeclared: number;
    reusePossible: number;
    verifiedNoReuse: number;
    gaps: number;
    worstRisk: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Metadata & Logging Risk (Phase 3.5) ====
//
// Where prompts / traces / embeddings / metadata get logged, what sensitive
// categories could reach those sinks, and the gaps where sensitive data is logged
// with no evidenced control. NO sensitive value is ever emitted — only the presence
// of a category and its lineage; an unknown reads unknown.

export interface LogCategory {
  category: string;
  label: string;
  basis: string;
}
export interface MetadataGap {
  type: string;
  risk: string;
  detail: string;
  assetName?: string;
}
export interface LogSink {
  assetName: string;
  kind: string;
  kindLabel: string;
  identifier: string;
  classification: string;
  classificationLabel: string;
  managed: boolean;
  providerName: string | null;
  basis: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  sensitiveCategories: LogCategory[];
  controlEvidenced: boolean;
  controlDetail: string | null;
  gaps: MetadataGap[];
  risk: string;
}
export interface HandledCategory {
  category: string;
  basis: string;
  label: string;
}
export interface AssuranceMetadataLogging {
  sinks: LogSink[];
  sensitiveCategoriesHandled: HandledCategory[];
  gaps: MetadataGap[];
  summary: {
    sinks: number;
    shadowSinks: number;
    sinksWithoutControl: number;
    sensitiveCategoriesHandled: number;
    gaps: number;
    worstRisk: string | null;
  };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

// ==== Mappers ====

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown, fallback = 0): number => (typeof v === "number" ? v : fallback);
/**
 * A number carried as a number, or null when the backend emitted null. Distinct
 * from `num`: a ratio the backend reports as `null` means "no basis to compute"
 * (a zero denominator), and must never be laundered into a fake 0 (0%). Anything
 * that is not a number becomes null.
 */
const numOrNull = (v: unknown): number | null => (typeof v === "number" ? v : null);
const bool = (v: unknown): boolean => v === true;
/**
 * A boolean carried as a boolean, or null when the backend said nothing.
 * Distinct from `bool`, which answers "did the backend say true" -- the right
 * question for a flag meaningful only when set, and the wrong one for a
 * finding. An absent `gap` is not "no gap", it is "we were not told", and
 * collapsing the two is the silent zero this console exists to refuse.
 */
const boolOrNull = (v: unknown): boolean | null =>
  typeof v === "boolean" ? v : null;

function evidence(raw: Record<string, unknown>): AssuranceEvidence {
  return {
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    summary: str(raw.summary),
    source: str(raw.source),
  };
}

function finding(raw: Record<string, unknown>): AssuranceFinding {
  const unreadable: UnreadableRows = {};
  return {
    uuid: str(raw.uuid),
    deploymentUuid: strOrNull(raw.deployment_uuid),
    findingType: str(raw.finding_type),
    title: str(raw.title),
    severity: str(raw.severity),
    confidence: numOrNull(raw.confidence),
    status: str(raw.status),
    statusLabel: str(raw.status_label),
    statusMustNotImply: strOrNull(raw.status_must_not_imply),
    owner: raw.owner == null ? null : String(raw.owner),
    impact: str(raw.impact),
    businessImpact: str(raw.business_impact),
    recommendation: str(raw.recommendation),
    location: str(raw.location),
    retestRequired: bool(raw.retest_required),
    evidenceClass: str(raw.evidence_class),
    evidence: rowsOf(raw.evidence, unreadable, "evidence").map(evidence),
    assetUuid: strOrNull(raw.asset_uuid),
    assetName: strOrNull(raw.asset_name),
    changeStatus: str(raw.change_status),
    changeLabel: str(raw.change_label),
    ageDays: typeof raw.age_days === "number" ? raw.age_days : null,
    stale: bool(raw.stale),
    receipt: receipt(raw.receipt),
    firstSeen: strOrNull(raw.first_seen),
    lastSeen: strOrNull(raw.last_seen),
    assignee: raw.assignee == null ? null : String(raw.assignee),
    remediationState: str(raw.remediation_state),
    closure: closure(raw.closure),
    scanUuid: strOrNull(raw.scan_uuid),
    engineRunId: runIdFrom(raw.engine_run_id),
    retestChecks: readEach(raw.retest_checks, unreadable, "retestChecks", readRetestCheck),
    // Additive, and only where served: a finding from an older backend keeps the shape it had.
    ...(Object.hasOwn(raw, "repair") ? { repair: findingRepair(raw.repair) } : {}),
    ...(Object.hasOwn(raw, "standards") ? { standards: findingStandards(raw.standards) } : {}),
    ...withUnreadable(unreadable),
  };
}

/** The backend's words for a reading. "not mapped" is an older backend's, which could not tell the two gaps apart. */
const STANDARD_READINGS: Record<string, StandardReading> = {
  mapped: "mapped", "fits none": "fits_none", "not mapped yet": "not_mapped_yet", "not mapped": "not_mapped_yet",
};

function findingStandard(raw: Record<string, unknown>): FindingStandard {
  const unread: UnreadableRows = {};
  const tags = rowsOf(raw.tags, unread, "tags").map((tag) => ({
    label: str(tag.label), id: str(tag.id), title: str(tag.title), checked: bool(tag.checked),
  }));
  const said = Object.hasOwn(STANDARD_READINGS, str(raw.reads)) ? STANDARD_READINGS[str(raw.reads)] : "not_known";
  // An item without its code or title names nothing, and a mapped type with no item left reads as not known.
  const whole = tags.length > 0 && tags.every((tag) => tag.id !== "" && tag.title !== "") && Object.keys(unread).length === 0;
  const reads = said === "mapped" && !whole ? "not_known" : said;
  return {
    family: str(raw.family), title: strOrNull(raw.title), edition: strOrNull(raw.edition), draft: raw.standing === "draft",
    reads, why: strOrNull(raw.why), tags: reads === "mapped" ? tags : [],
  };
}

export function findingStandards(raw: unknown): FindingStandards {
  const held = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const unread: UnreadableRows = {};
  const read = rowsOf(held.lists, unread, "lists").map(findingStandard);
  return { says: str(held.says), lists: read.length === 0 || Object.keys(unread).length > 0 ? null : read };
}

/** Text as served, or null: an id the backend may serve as a number is kept as its digits. */
const idOrNull = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : null;

function repairProperty(raw: Record<string, unknown>): RepairProperty {
  return {
    property: str(raw.property),
    state: strOrNull(raw.state),
    kind: strOrNull(raw.kind),
    compensatingControl: boolOrNull(raw.compensating_control),
    attackRetest: strOrNull(raw.attack_retest),
    legitimateControl: strOrNull(raw.legitimate_control),
    reason: strOrNull(raw.reason),
    recordedBy: strOrNull(raw.recorded_by),
    recordedAt: strOrNull(raw.recorded_at),
    ref: strOrNull(raw.ref),
  };
}

function repairRetest(raw: unknown): RepairRetest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return {
    engineRunId: idOrNull(r.engine_run_id),
    verdict: strOrNull(r.verdict),
    result: strOrNull(r.result),
    scanVerdict: retestVerdictOf(r.scan_verdict, strOrNull(r.verdict)),
    closes: boolOrNull(r.closes),
    collectedAt: strOrNull(r.collected_at),
  };
}

/**
 * A finding's repair as served (athena-backend assurance/repair_states.py `repair_of`):
 * its state, basis, the backend's `verified`, every property's latest record, and the
 * engine's latest retest check. Every word is carried as served: which ones a page
 * knows is the page's, and the finding's state is the backend's, never computed here.
 * A property row that is not a record is counted (rowsOf), never dropped silently.
 */
function findingRepair(raw: unknown): FindingRepair | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const unreadable: UnreadableRows = {};
  return {
    state: strOrNull(r.state),
    basis: strOrNull(r.basis),
    verified: boolOrNull(r.verified),
    properties: rowsOf(r.properties, unreadable, "properties").map(repairProperty),
    retest: repairRetest(r.retest),
    ...withUnreadable(unreadable),
  };
}

function closureRun(raw: unknown): ClosureRun {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!r) return { ran: null, outcome: "unreadable" };
  return { ran: boolOrNull(r.ran), outcome: strOrNull(r.outcome) };
}

/**
 * A finding's closure standing, as the backend served it -- or null when it served
 * none it could be read as. A standing outside CLOSURE_STANDINGS reads "unknown":
 * never promoted to "verified_closed", and never to a disposition.
 */
function closure(raw: unknown): AssuranceClosure | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const reasons = Array.isArray(r.reasons) ? r.reasons.map((reason) => String(reason)) : [];
  const known = (CLOSURE_STANDINGS as readonly string[]).includes(String(r.standing))
    ? (r.standing as ClosureStanding)
    : "unknown";
  // Never better than the answer itself says: a "verified_closed" that also names
  // reasons the gate would refuse is not one this console can read as verified.
  const standing: ClosureStanding = known === "verified_closed" && reasons.length > 0 ? "unknown" : known;
  const e = r.evidence && typeof r.evidence === "object" && !Array.isArray(r.evidence)
    ? (r.evidence as Record<string, unknown>)
    : null;
  const fixtures = e && e.fixtures && typeof e.fixtures === "object" && !Array.isArray(e.fixtures)
    ? (e.fixtures as Record<string, unknown>)
    : {};
  const patterns = fixtures.incomplete_repair && typeof fixtures.incomplete_repair === "object"
    && !Array.isArray(fixtures.incomplete_repair)
    ? (fixtures.incomplete_repair as Record<string, unknown>)
    : {};
  return {
    standing,
    retestRequired: bool(r.retest_required),
    reasons,
    evidence: e === null ? null : {
      uuid: str(e.uuid),
      origin: str(e.origin),
      contentDigest: str(e.content_digest),
      recordedAt: strOrNull(e.recorded_at),
      fixtures: {
        vulnerable: closureRun(fixtures.vulnerable),
        repaired: closureRun(fixtures.repaired),
        benign: closureRun(fixtures.benign),
        incompleteRepair: Object.fromEntries(Object.entries(patterns).map(([name, run]) => [name, closureRun(run)])),
      },
    },
  };
}

function receipt(raw: unknown): AssuranceReceipt {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    algorithm: str(r.algorithm),
    digest: str(r.digest),
    evidenceCount: typeof r.evidence_count === "number" ? r.evidence_count : undefined,
    findingCount: typeof r.finding_count === "number" ? r.finding_count : undefined,
    computedAt: strOrNull(r.computed_at),
  };
}

function capabilitySource(raw: Record<string, unknown>): CapabilitySource {
  return {
    assetName: str(raw.asset_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    managed: bool(raw.managed),
    detail: str(raw.detail),
  };
}

function capabilityMap(raw: Record<string, unknown>): AssuranceCapabilityMap {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    capabilities: rowsOf(raw.capabilities, unreadable, "capabilities").map((c) => ({
      key: str(c.key),
      label: str(c.label),
      category: str(c.category),
      description: str(c.description),
      risk: str(c.risk),
      declared: bool(c.declared),
      shadow: bool(c.shadow),
      sources: rowsOf(c.sources, unreadable, "capabilities.sources").map(capabilitySource),
    })),
    categories: rowsOf(raw.categories, unreadable, "categories").map((c) => ({
      category: str(c.category),
      count: num(c.count, 0),
      maxRisk: str(c.max_risk),
    })),
    summary: {
      total: num(rawSummary.total, 0),
      highRisk: num(rawSummary.high_risk, 0),
      elevated: num(rawSummary.elevated, 0),
      baseline: num(rawSummary.baseline, 0),
      declared: num(rawSummary.declared, 0),
      shadow: num(rawSummary.shadow, 0),
    },
    ...withUnreadable(unreadable),
  };
}

function routeNode(raw: Record<string, unknown>): RouteNode {
  return {
    uuid: str(raw.uuid),
    name: str(raw.name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    layer: str(raw.layer),
    shadow: bool(raw.shadow),
    providerName: strOrNull(raw.provider_name),
  };
}

function mapRouteMap(raw: Record<string, unknown>): AssuranceRouteMap {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    layers: rowsOf(raw.layers, unreadable, "layers").map((l) => ({
      key: str(l.key),
      label: str(l.label),
      nodes: rowsOf(l.nodes, unreadable, "layers.nodes").map(routeNode),
    })),
    nodes: rowsOf(raw.nodes, unreadable, "nodes").map(routeNode),
    edges: rowsOf(raw.edges, unreadable, "edges").map((e) => ({
      source: str(e.source),
      target: str(e.target),
      kind: str(e.kind),
      label: str(e.label),
      declared: bool(e.declared),
    })),
    unresolved: unresolvedReferences(raw.unresolved, unreadable),
    summary: {
      nodeCount: num(rawSummary.node_count, 0),
      edgeCount: num(rawSummary.edge_count, 0),
      declaredEdges: num(rawSummary.declared_edges, 0),
      inferredEdges: num(rawSummary.inferred_edges, 0),
      shadowNodes: num(rawSummary.shadow_nodes, 0),
      unresolvedEdges: numOrNull(rawSummary.unresolved_edges),
      unresolvedToolReferences: numOrNull(rawSummary.unresolved_tool_references),
      unresolvedServerReferences: numOrNull(rawSummary.unresolved_server_references),
      unresolvedIdentityReferences: numOrNull(rawSummary.unresolved_identity_references),
      layersPresent: strList(rawSummary.layers_present),
      logsObserved: bool(rawSummary.logs_observed),
    },
    ...withUnreadable(unreadable),
  };
}

/**
 * The backend's unresolved-reference rows, mapped. One function for both readers
 * of the asset graph: they emit the same shape on purpose, and mapping them in
 * two places is how the two ends drift apart again.
 *
 * A row whose `reference` is empty is dropped. An unresolved reference is
 * supposed to be a string an operator can go and look for; a blank one is noise
 * from whatever wrote the metadata, and counting it would inflate the gap list
 * with nothing anybody can act on.
 */
function unresolvedReferences(raw: unknown, unreadable: UnreadableRows): UnresolvedReference[] | null {
  // NULL, not []. A backend with no channel for this question and a backend
  // reporting a graph that resolved cleanly are different answers, and an empty
  // array says the second. This console ships independently of the control
  // plane, so a deployment where one is ahead of the other is the ordinary case
  // -- and the whole point of the change this reads is that an unplaceable
  // reference stops being invisible, which it would not if a control plane
  // that cannot answer produced a response identical to a clean one.
  if (!Array.isArray(raw)) return null;
  return rowsOf(raw, unreadable, "unresolved")
    .map((u) => {
      const reason = strOrNull(typeof u.reason === "string" ? u.reason.trim() : null);
      return {
        source: str(u.source),
        sourceKind: str(u.source_kind),
        // Trimmed here rather than trusted: the backend strips these before it
        // sends them, but this console is a separate deployable and a whitespace
        // reference renders as a gap with no name.
        reference: str(u.reference).trim(),
        mechanism: str(u.mechanism),
        reason,
        reasons: referenceReasons(reason, u.reasons),
      };
    })
    .filter((u) => u.reference !== "");
}

/**
 * Every reason one unresolved reference is reported for, `reason` first, each
 * once. A blank or non-string entry is the control plane not saying, never a
 * reason -- the same rule `reason` itself is read under -- and a `reason` the
 * list leaves out is still carried, so no reason the control plane gave is
 * dropped on the way to the page.
 */
function referenceReasons(reason: string | null, raw: unknown): string[] {
  const listed = Array.isArray(raw)
    ? raw.filter((r): r is string => typeof r === "string").map((r) => r.trim()).filter((r) => r !== "")
    : [];
  const out: string[] = [];
  for (const r of reason === null ? listed : [reason, ...listed]) {
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

/** A passthrough object of {string: number}, filtered to numeric values. */
function numRecord(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number") out[k] = v;
  }
  return out;
}

function bomComponent(raw: Record<string, unknown>): BomComponent {
  return {
    uuid: str(raw.uuid),
    name: str(raw.name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    identifier: str(raw.identifier),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    shadow: bool(raw.shadow),
    providerUuid: strOrNull(raw.provider_uuid),
    providerName: strOrNull(raw.provider_name),
    facts:
      raw.facts && typeof raw.facts === "object" && !Array.isArray(raw.facts)
        ? (raw.facts as Record<string, unknown>)
        : {},
    firstSeen: strOrNull(raw.first_seen),
    lastSeen: strOrNull(raw.last_seen),
  };
}

function bomProvider(raw: Record<string, unknown>, unreadable: UnreadableRows): BomProvider {
  return {
    uuid: str(raw.uuid),
    name: str(raw.name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    region: str(raw.region),
    declaredFacts: rowsOf(raw.declared_facts, unreadable, "providers.declaredFacts").map((f) => ({
      field: str(f.field),
      fieldLabel: str(f.field_label),
      value: str(f.value),
      evidenceClass: str(f.evidence_class),
      evidenceClassLabel: str(f.evidence_class_label),
      source: str(f.source),
      sourceLabel: str(f.source_label),
    })),
    declaredFieldCount: num(raw.declared_field_count, 0),
    weakestEvidence: strOrNull(raw.weakest_evidence),
  };
}

function mapAiBom(raw: Record<string, unknown>): AssuranceAiBom {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  const rawDeployment =
    raw.deployment && typeof raw.deployment === "object" && !Array.isArray(raw.deployment)
      ? (raw.deployment as Record<string, unknown>)
      : {};
  const rawReceipt =
    raw.receipt && typeof raw.receipt === "object" && !Array.isArray(raw.receipt)
      ? (raw.receipt as Record<string, unknown>)
      : {};
  return {
    format: str(raw.format),
    version: str(raw.version),
    deployment: { uuid: str(rawDeployment.uuid), name: str(rawDeployment.name) },
    components: rowsOf(raw.components, unreadable, "components").map(bomComponent),
    providers: rowsOf(raw.providers, unreadable, "providers").map((one) => bomProvider(one, unreadable)),
    summary: {
      componentCount: num(rawSummary.component_count, 0),
      providerCount: num(rawSummary.provider_count, 0),
      shadowComponents: num(rawSummary.shadow_components, 0),
      componentsByKind: numRecord(rawSummary.components_by_kind),
      componentsByClassification: numRecord(rawSummary.components_by_classification),
      declaredFactCount: num(rawSummary.declared_fact_count, 0),
      weakestEvidence: strOrNull(rawSummary.weakest_evidence),
    },
    receipt: { algorithm: str(rawReceipt.algorithm), digest: str(rawReceipt.digest) },
    generatedAt: strOrNull(raw.generated_at),
    ...withUnreadable(unreadable),
  };
}

function posture(raw: unknown): DataBoundaryPosture | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  return { value: str(p.value), evidenceClass: str(p.evidence_class) };
}

/** A map of name -> string list, dropping anything that is not one. */
function strListRecord(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const list = strList(value);
    if (list.length > 0) out[key] = list;
  }
  return out;
}

function strList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
}

function dataBoundaryFlow(raw: Record<string, unknown>): DataBoundaryFlow {
  return {
    providerUuid: str(raw.provider_uuid),
    providerName: str(raw.provider_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    assets: strList(raw.assets),
    region: posture(raw.region),
    training: posture(raw.training),
    status: str(raw.status),
    violations: strList(raw.violations),
    unknowns: strList(raw.unknowns),
  };
}

function dataBoundaryAssessment(raw: Record<string, unknown>): AssuranceDataBoundary {
  const unreadable: UnreadableRows = {};
  const rawPolicy =
    raw.policy && typeof raw.policy === "object" && !Array.isArray(raw.policy)
      ? (raw.policy as Record<string, unknown>)
      : null;
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    declared: bool(raw.declared),
    policy: rawPolicy
      ? {
          allowedRegions: strList(rawPolicy.allowed_regions),
          trainingAllowed: bool(rawPolicy.training_allowed),
          thirdPartySharingAllowed: bool(rawPolicy.third_party_sharing_allowed),
          notes: str(rawPolicy.notes),
          updatedAt: strOrNull(rawPolicy.updated_at),
        }
      : null,
    flows: rowsOf(raw.flows, unreadable, "flows").map(dataBoundaryFlow),
    shadowDestinations: rowsOf(raw.shadow_destinations, unreadable, "shadowDestinations").map((s) => ({
      assetName: str(s.asset_name),
      kind: str(s.kind),
      kindLabel: str(s.kind_label),
      identifier: str(s.identifier),
    })),
    summary: {
      approved: num(rawSummary.approved, 0),
      violations: num(rawSummary.violations, 0),
      unknowns: num(rawSummary.unknowns, 0),
      shadowDestinations: num(rawSummary.shadow_destinations, 0),
    },
    ...withUnreadable(unreadable),
  };
}

function complianceControl(raw: Record<string, unknown>): ComplianceControl {
  return {
    controlId: str(raw.control_id),
    name: strOrNull(raw.name),
    family: strOrNull(raw.family),
    familyName: strOrNull(raw.family_name),
    catalogued: bool(raw.catalogued),
    activeFindingCount: num(raw.active_finding_count, 0),
    resolvedFindingCount: num(raw.resolved_finding_count, 0),
    worstSeverity: strOrNull(raw.worst_severity),
    findingTypes: strList(raw.finding_types),
  };
}

function mapCompliance(raw: Record<string, unknown>): AssuranceCompliance {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    frameworks: rowsOf(raw.frameworks, unreadable, "frameworks").map((one) => complianceFrameworkSlice(one, unreadable)),
    unmapped: rowsOf(raw.unmapped, unreadable, "unmapped").map((u) => ({
      findingType: str(u.finding_type),
      activeFindingCount: num(u.active_finding_count, 0),
      resolvedFindingCount: num(u.resolved_finding_count, 0),
      worstSeverity: strOrNull(u.worst_severity),
    })),
    engineReferences: rowsOf(raw.engine_references, unreadable, "engineReferences").map((e) => ({
      taxonomy: str(e.taxonomy),
      id: str(e.id),
      shown: str(e.shown) || str(e.id),
      findingCount: num(e.finding_count, 0),
      findingTypes: strList(e.finding_types),
    })),
    summary: {
      totalFindings: num(rawSummary.total_findings, 0),
      activeFindings: num(rawSummary.active_findings, 0),
      resolvedFindings: num(rawSummary.resolved_findings, 0),
      mappedFindingTypes: num(rawSummary.mapped_finding_types, 0),
      unmappedFindingTypes: num(rawSummary.unmapped_finding_types, 0),
      frameworks: num(rawSummary.frameworks, 0),
      controlsTouched: num(rawSummary.controls_touched, 0),
      controlsWithActiveFindings: num(rawSummary.controls_with_active_findings, 0),
      worstSeverity: strOrNull(rawSummary.worst_severity),
    },
    ...withUnreadable(unreadable),
  };
}

function businessImpactDimension(raw: Record<string, unknown>): BusinessImpactDimension {
  return {
    key: str(raw.key),
    label: str(raw.label),
    description: str(raw.description),
    activeFindingCount: num(raw.active_finding_count, 0),
    resolvedFindingCount: num(raw.resolved_finding_count, 0),
    worstSeverity: strOrNull(raw.worst_severity),
    exposureBand: strOrNull(raw.exposure_band),
    findingTypes: strList(raw.finding_types),
  };
}

function mapBusinessImpact(raw: Record<string, unknown>): AssuranceBusinessImpact {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    dimensions: rowsOf(raw.dimensions, unreadable, "dimensions").map(businessImpactDimension),
    unmapped: rowsOf(raw.unmapped, unreadable, "unmapped").map((u) => ({
      findingType: str(u.finding_type),
      activeFindingCount: num(u.active_finding_count, 0),
      resolvedFindingCount: num(u.resolved_finding_count, 0),
      worstSeverity: strOrNull(u.worst_severity),
    })),
    summary: {
      totalFindings: num(rawSummary.total_findings, 0),
      activeFindings: num(rawSummary.active_findings, 0),
      resolvedFindings: num(rawSummary.resolved_findings, 0),
      mappedFindingTypes: num(rawSummary.mapped_finding_types, 0),
      unmappedFindingTypes: num(rawSummary.unmapped_finding_types, 0),
      dimensions: num(rawSummary.dimensions, 0),
      dimensionsTouched: num(rawSummary.dimensions_touched, 0),
      dimensionsWithActiveExposure: num(rawSummary.dimensions_with_active_exposure, 0),
      worstSeverity: strOrNull(rawSummary.worst_severity),
      worstExposureBand: strOrNull(rawSummary.worst_exposure_band),
    },
    ...withUnreadable(unreadable),
  };
}

/** A {string: number} passthrough. Alias of numRecord, named for the vendor
 *  evidence-strength / by-class / by-state distributions the roll-ups carry. */
const countRecord = numRecord;

function vendorAssertion(raw: Record<string, unknown>): VendorAssertion {
  return {
    field: str(raw.field),
    fieldLabel: str(raw.field_label),
    value: str(raw.value),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    source: str(raw.source),
    sourceLabel: str(raw.source_label),
    // Honesty flags carried at their true strength — never inferred or promoted.
    independentlyEvidenced: bool(raw.independently_evidenced),
    gap: bool(raw.gap),
  };
}

function vendorDependentAsset(raw: Record<string, unknown>): VendorDependentAsset {
  return {
    assetName: str(raw.asset_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    managed: bool(raw.managed),
  };
}

function vendor(raw: Record<string, unknown>, unreadable: UnreadableRows): Vendor {
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    providerUuid: str(raw.provider_uuid),
    providerName: str(raw.provider_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    region: str(raw.region),
    assertions: rowsOf(raw.assertions, unreadable, "vendors.assertions").map(vendorAssertion),
    dependentAssets: rowsOf(raw.dependent_assets, unreadable, "vendors.dependentAssets").map(vendorDependentAsset),
    gaps: strList(raw.gaps),
    // The band string is kept verbatim; a null weakest-evidence carries as null.
    weakestEvidence: strOrNull(raw.weakest_evidence),
    postureBand: str(raw.posture_band),
    summary: {
      assertionCount: num(rawSummary.assertion_count, 0),
      independentlyEvidenced: num(rawSummary.independently_evidenced, 0),
      vendorAsserted: num(rawSummary.vendor_asserted, 0),
      gapCount: num(rawSummary.gap_count, 0),
      dependentAssetCount: num(rawSummary.dependent_asset_count, 0),
      unmanagedDependencies: num(rawSummary.unmanaged_dependencies, 0),
    },
  };
}

function mapVendorAssurance(raw: Record<string, unknown>): AssuranceVendorAssurance {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    vendors: rowsOf(raw.vendors, unreadable, "vendors").map((one) => vendor(one, unreadable)),
    ungovernedDependencies: rowsOf(raw.ungoverned_dependencies, unreadable, "ungovernedDependencies").map((u) => ({
      assetName: str(u.asset_name),
      kind: str(u.kind),
      kindLabel: str(u.kind_label),
      classification: str(u.classification),
      classificationLabel: str(u.classification_label),
      reason: str(u.reason),
    })),
    summary: {
      vendors: num(rawSummary.vendors, 0),
      assertionsTotal: num(rawSummary.assertions_total, 0),
      assertionsByEvidenceStrength: countRecord(rawSummary.assertions_by_evidence_strength),
      independentlyEvidenced: num(rawSummary.independently_evidenced, 0),
      vendorAsserted: num(rawSummary.vendor_asserted, 0),
      gaps: num(rawSummary.gaps, 0),
      providerLessDependencies: num(rawSummary.provider_less_dependencies, 0),
      unmanagedDependencies: num(rawSummary.unmanaged_dependencies, 0),
      // The worst band is null when there are no vendors — carried, not coerced.
      worstPostureBand: strOrNull(rawSummary.worst_posture_band),
    },
    ...withUnreadable(unreadable),
  };
}

function mapExecutiveSummary(raw: Record<string, unknown>): AssuranceExecutiveSummary {
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const system = obj(raw.system);
  const decision = obj(raw.decision);
  const coverage = obj(raw.asset_coverage);
  const evidence = obj(raw.evidence);
  const findings = obj(raw.findings);
  const remediation = obj(raw.remediation);
  const assessments = obj(raw.assessments);
  const aCompliance = obj(assessments.compliance);
  const aImpact = obj(assessments.business_impact);
  const aCapabilities = obj(assessments.capabilities);
  const aBoundary = obj(assessments.boundary);
  const aVendors = obj(assessments.vendors);
  return {
    system: {
      name: str(system.name),
      uuid: str(system.uuid),
      environment: str(system.environment),
      environmentLabel: str(system.environment_label),
    },
    decision: {
      // None-safe: an unassessed deployment has no decision; never read as ready.
      decision: strOrNull(decision.decision),
      decisionLabel: strOrNull(decision.decision_label),
    },
    assetCoverage: {
      totalAssets: num(coverage.total_assets, 0),
      classified: num(coverage.classified, 0),
      managed: num(coverage.managed, 0),
      unknown: num(coverage.unknown, 0),
      shadow: num(coverage.shadow, 0),
      highRisk: num(coverage.high_risk, 0),
      byClassification: countRecord(coverage.by_classification),
      // Ratios carried as null when there is no basis to compute — never a 0.
      coverageRatio: numOrNull(coverage.coverage_ratio),
      managedRatio: numOrNull(coverage.managed_ratio),
      // The counts behind each, where served (#249): never computed here.
      ...basisBeside(coverage, "coverage_ratio_basis", "coverageRatioBasis"),
      ...basisBeside(coverage, "managed_ratio_basis", "managedRatioBasis"),
    },
    evidence: {
      byClass: countRecord(evidence.by_class),
      independentlyEvidenced: num(evidence.independently_evidenced, 0),
      unverified: num(evidence.unverified, 0),
      findingCount: num(evidence.finding_count, 0),
    },
    findings: {
      total: num(findings.total, 0),
      active: num(findings.active, 0),
      resolved: num(findings.resolved, 0),
      activeBySeverity: countRecord(findings.active_by_severity),
      worstActiveSeverity: strOrNull(findings.worst_active_severity),
    },
    remediation: {
      open: num(remediation.open, 0),
      resolved: num(remediation.resolved, 0),
      wontFix: num(remediation.wont_fix, 0),
      byState: countRecord(remediation.by_state),
      statesReached: strList(remediation.states_reached),
      eventCount: num(remediation.event_count, 0),
      // A process claim, null when there are no findings — never a fake rate.
      resolutionRatio: numOrNull(remediation.resolution_ratio),
      ...basisBeside(remediation, "resolution_ratio_basis", "resolutionRatioBasis"),
    },
    assessments: {
      compliance: {
        controlsWithActiveFindings: num(aCompliance.controls_with_active_findings, 0),
        worstSeverity: strOrNull(aCompliance.worst_severity),
      },
      businessImpact: {
        dimensionsWithActiveExposure: num(aImpact.dimensions_with_active_exposure, 0),
        worstExposureBand: strOrNull(aImpact.worst_exposure_band),
      },
      capabilities: {
        highRisk: num(aCapabilities.high_risk, 0),
        shadow: num(aCapabilities.shadow, 0),
      },
      boundary: {
        declared: bool(aBoundary.declared),
        violations: num(aBoundary.violations, 0),
        unknowns: num(aBoundary.unknowns, 0),
        shadowDestinations: num(aBoundary.shadow_destinations, 0),
      },
      vendors: {
        vendors: num(aVendors.vendors, 0),
        gaps: num(aVendors.gaps, 0),
        worstPostureBand: strOrNull(aVendors.worst_posture_band),
        independentlyEvidenced: num(aVendors.independently_evidenced, 0),
        vendorAsserted: num(aVendors.vendor_asserted, 0),
      },
    },
    posture: str(raw.posture),
    assuranceMaturity: str(raw.assurance_maturity),
  };
}

function mapOperationalAssurance(raw: Record<string, unknown>): AssuranceOperationalAssurance {
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const system = obj(raw.system);
  const decision = obj(raw.decision);
  const freshness = obj(raw.evidence_freshness);
  const backlog = obj(raw.change_backlog);
  const remediation = obj(raw.remediation);
  const summary = obj(raw.summary);
  return {
    system: {
      name: str(system.name),
      uuid: str(system.uuid),
      environment: str(system.environment),
      environmentLabel: str(system.environment_label),
    },
    decision: {
      // None-safe: an unassessed deployment has no decision; never read as ready.
      decision: strOrNull(decision.decision),
      decisionLabel: strOrNull(decision.decision_label),
    },
    evidenceFreshness: {
      total: num(freshness.total, 0),
      current: num(freshness.current, 0),
      stale: num(freshness.stale, 0),
      // `numOrNull`, not `num(..., 0)`. A backend that does not report a TTL
      // became a 0, and the console rendered "0-day TTL" -- a claim that this
      // deployment's evidence expires the instant it is written. Nobody
      // measured that; it is a default leaking into a sentence.
      ttlDays: numOrNull(freshness.ttl_days),
      // Null when there are no findings to age — never a fabricated 0%.
      freshnessRatio: numOrNull(freshness.freshness_ratio),
      ...basisBeside(freshness, "freshness_ratio_basis", "freshnessRatioBasis"),
    },
    changeBacklog: {
      total: num(backlog.total, 0),
      new: num(backlog.new, 0),
      recurring: num(backlog.recurring, 0),
      cleared: num(backlog.cleared, 0),
      byStatus: countRecord(backlog.by_status),
      needsReassessment: num(backlog.needs_reassessment, 0),
      // Null when there are no findings — never a fabricated 0%.
      needsReassessmentRatio: numOrNull(backlog.needs_reassessment_ratio),
      ...basisBeside(backlog, "needs_reassessment_ratio_basis", "needsReassessmentRatioBasis"),
    },
    remediation: {
      open: num(remediation.open, 0),
      resolved: num(remediation.resolved, 0),
      wontFix: num(remediation.wont_fix, 0),
      byState: countRecord(remediation.by_state),
      statesReached: strList(remediation.states_reached),
      eventCount: num(remediation.event_count, 0),
      // A process claim, null when there are no findings — never a fake rate.
      resolutionRatio: numOrNull(remediation.resolution_ratio),
      ...basisBeside(remediation, "resolution_ratio_basis", "resolutionRatioBasis"),
    },
    readiness: str(raw.readiness),
    summary: {
      totalFindings: num(summary.total_findings, 0),
      currentEvidence: num(summary.current_evidence, 0),
      staleEvidence: num(summary.stale_evidence, 0),
      freshnessRatio: numOrNull(summary.freshness_ratio),
      ...basisBeside(summary, "freshness_ratio_basis", "freshnessRatioBasis"),
      needsReassessment: num(summary.needs_reassessment, 0),
      needsReassessmentRatio: numOrNull(summary.needs_reassessment_ratio),
      ...basisBeside(summary, "needs_reassessment_ratio_basis", "needsReassessmentRatioBasis"),
      openRemediation: num(summary.open_remediation, 0),
      resolvedRemediation: num(summary.resolved_remediation, 0),
      // None-safe here too: an unassessed deployment carries a null decision.
      decision: strOrNull(summary.decision),
      readiness: str(summary.readiness),
    },
  };
}

/** One pack's catalog view, snake→camel. Framework identifiers and their names
 *  are kept verbatim — they are the compliance map's own identifiers. */
function packView(raw: Record<string, unknown>): AssurancePack {
  const names =
    raw.framework_names && typeof raw.framework_names === "object" && !Array.isArray(raw.framework_names)
      ? (raw.framework_names as Record<string, unknown>)
      : {};
  const frameworkNames: Record<string, string> = {};
  for (const [k, v] of Object.entries(names)) {
    if (typeof v === "string") frameworkNames[k] = v;
  }
  return {
    key: str(raw.key),
    name: str(raw.name),
    vertical: str(raw.vertical),
    description: str(raw.description),
    frameworks: strList(raw.frameworks),
    frameworkNames,
    regulatoryRegimes: strList(raw.regulatory_regimes),
    evidenceExpectations: strList(raw.evidence_expectations),
  };
}

function mapAssurancePacks(raw: Record<string, unknown>): AssurancePacksCatalog {
  const unreadable: UnreadableRows = {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    packs: rowsOf(raw.packs, unreadable, "packs").map(packView),
    summary: { packs: num(rawSummary.packs, 0) },
    ...withUnreadable(unreadable),
  };
}

/** One compliance framework slice (key, name, controls, summary), snake→camel.
 *  Read for the map itself and for the pack view, whose
 *  frameworks are the compliance map's own slices, filtered to the pack. A
 *  touched control is carried through unchanged — an open gap, never "passed". */
function complianceFrameworkSlice(f: Record<string, unknown>, unreadable: UnreadableRows): ComplianceFramework {
  const fSummary =
    f.summary && typeof f.summary === "object" && !Array.isArray(f.summary)
      ? (f.summary as Record<string, unknown>)
      : {};
  return {
    key: str(f.key),
    name: str(f.name),
    controls: rowsOf(f.controls, unreadable, "frameworks.controls").map(complianceControl),
    summary: {
      controlsTouched: num(fSummary.controls_touched, 0),
      controlsWithActiveFindings: num(fSummary.controls_with_active_findings, 0),
      worstSeverity: strOrNull(fSummary.worst_severity),
    },
    // Additive, and only where served: a framework mapped by the backend's own table has none of it.
    ...(Object.hasOwn(f, "without_an_item") ? {
      assigned: strOrNull(f.assigned),
      withoutAnItem: rowsOf(f.without_an_item, unreadable, "frameworks.withoutAnItem").map((one) => ({
        findingType: str(one.finding_type), reads: str(one.reads), why: strOrNull(one.why),
        activeFindingCount: num(one.active_finding_count, 0),
      })),
    } : {}),
  };
}

function mapAssurancePack(raw: Record<string, unknown>): AssurancePackApplied {
  const unreadable: UnreadableRows = {};
  const rawPack =
    raw.pack && typeof raw.pack === "object" && !Array.isArray(raw.pack)
      ? (raw.pack as Record<string, unknown>)
      : {};
  const rawSummary =
    raw.summary && typeof raw.summary === "object" && !Array.isArray(raw.summary)
      ? (raw.summary as Record<string, unknown>)
      : {};
  return {
    pack: packView(rawPack),
    frameworks: rowsOf(raw.frameworks, unreadable, "frameworks").map((one) => complianceFrameworkSlice(one, unreadable)),
    // Each regime carries its "not computed coverage" note VERBATIM, so a
    // consumer never renders it as scored/passing coverage.
    regulatoryRegimes: rowsOf(raw.regulatory_regimes, unreadable, "regulatoryRegimes").map((r) => ({
      name: str(r.name),
      note: str(r.note),
    })),
    summary: {
      frameworksEmphasized: num(rawSummary.frameworks_emphasized, 0),
      controlsTouched: num(rawSummary.controls_touched, 0),
      controlsWithActiveFindings: num(rawSummary.controls_with_active_findings, 0),
      worstSeverity: strOrNull(rawSummary.worst_severity),
      totalFindings: num(rawSummary.total_findings, 0),
      activeFindings: num(rawSummary.active_findings, 0),
      resolvedFindings: num(rawSummary.resolved_findings, 0),
      unmappedFindingTypes: num(rawSummary.unmapped_finding_types, 0),
    },
    ...withUnreadable(unreadable),
  };
}

// The full, versioned Assurance Receipt standard, snake→camel. Digests and the
// version string are kept verbatim — they are the signable content. An
// undeclared policy is carried honestly as { declared: false } and nothing else,
// never fleshed out with an invented boundary.
function mapAssuranceReceipt(raw: Record<string, unknown>): AssuranceReceiptStandard {
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const system = obj(raw.system);
  const result = obj(raw.result);
  const rawPolicy = obj(raw.policy);
  const evidence = obj(raw.evidence);
  const assessments = obj(raw.assessments);
  return {
    receiptVersion: str(raw.receipt_version),
    system: {
      name: str(system.name),
      uuid: str(system.uuid),
      environment: str(system.environment),
      environmentLabel: str(system.environment_label),
    },
    result: {
      decision: strOrNull(result.decision),
      decisionLabel: strOrNull(result.decision_label),
    },
    policy:
      rawPolicy.declared === true
        ? {
            declared: true,
            allowedRegions: strList(rawPolicy.allowed_regions),
            trainingAllowed: bool(rawPolicy.training_allowed),
            thirdPartySharingAllowed: bool(rawPolicy.third_party_sharing_allowed),
          }
        : { declared: false },
    evidence: {
      algorithm: str(evidence.algorithm),
      root: str(evidence.root),
      findingCount: num(evidence.finding_count, 0),
    },
    assessments: {
      compliance: str(assessments.compliance),
      capabilities: str(assessments.capabilities),
      boundary: str(assessments.boundary),
      bom: str(assessments.bom),
    },
    algorithm: str(raw.algorithm),
    digest: str(raw.digest),
    computedAt: strOrNull(raw.computed_at),
    signed: typeof raw.signed === "boolean" ? raw.signed : null,
    unsignedReason: strOrNull(raw.unsigned_reason),
  };
}

function deployment(raw: Record<string, unknown>): AssuranceDeployment {
  return {
    uuid: str(raw.uuid),
    name: str(raw.name),
    environment: str(raw.environment),
    decision: strOrNull(raw.decision),
    decisionLabel: str(raw.decision_label),
    description: str(raw.description),
    findingCount: num(raw.finding_count, 0),
    createdAt: strOrNull(raw.created_at),
    updatedAt: strOrNull(raw.updated_at),
    engagementId: numOrNull(raw.engagement_id),
  };
}

function unknown(raw: Record<string, unknown>): AssuranceUnknown {
  return {
    uuid: str(raw.uuid),
    deploymentUuid: strOrNull(raw.deployment_uuid),
    findingUuid: strOrNull(raw.finding_uuid),
    question: str(raw.question),
    whyItMatters: str(raw.why_it_matters),
    evidenceNeeded: str(raw.evidence_needed),
    deploymentImpact: str(raw.deployment_impact),
    impactLabel: str(raw.impact_label),
    status: str(raw.status),
    statusLabel: str(raw.status_label),
    source: str(raw.source),
    owner: raw.owner == null ? null : String(raw.owner),
    notes: str(raw.notes),
    reviewBy: strOrNull(raw.review_by),
    firstSeen: strOrNull(raw.first_seen),
    lastSeen: strOrNull(raw.last_seen),
  };
}

function remediationEvent(raw: Record<string, unknown>): RemediationEvent {
  return {
    fromState: strOrNull(raw.from_state),
    toState: str(raw.to_state),
    actor: raw.actor == null ? null : String(raw.actor),
    note: str(raw.note),
    createdAt: strOrNull(raw.created_at),
  };
}

function mapRemediation(raw: Record<string, unknown>): AssuranceRemediation {
  const unreadable: UnreadableRows = {};
  // The Django remediation endpoints name the workflow field `remediation_state`
  // /`remediation_state_label` (see assurance/views.py `remediation`,
  // `remediation_transition`, `remediation_assign` — a finding has both a
  // security `status` and a remediation state, so the field is qualified). The
  // GET read returns the full history under `events` (an array); the
  // transition/assign actions return the one move they made under `event` (a
  // single object) and omit the fields they did not touch — transition returns no
  // `assignee`, assign returns no state. This maps whichever fields are present,
  // so each response is surfaced honestly rather than crashing or fabricating.
  const events = raw.events ?? (raw.event && typeof raw.event === "object" && !Array.isArray(raw.event) ? [raw.event] : undefined);
  return {
    state: str(raw.remediation_state),
    stateLabel: str(raw.remediation_state_label),
    assignee: raw.assignee == null ? null : String(raw.assignee),
    events: rowsOf(events, unreadable, "events").map(remediationEvent),
    ...withUnreadable(unreadable),
  };
}

function mapAssignable(raw: Record<string, unknown>): AssuranceAssignable {
  const unreadable: UnreadableRows = {};
  // The backend `assignable` action (assurance/views.py) returns
  // `{assignable: [{username, display}], current: <username|null>}`. Map each
  // row defensively so a malformed entry surfaces as empty strings rather than
  // crashing the picker.
  return {
    assignable: rowsOf(raw.assignable, unreadable, "assignable").map((row) => ({
      username: str(row.username),
      display: str(row.display),
    })),
    current: strOrNull(raw.current),
    ...withUnreadable(unreadable),
  };
}

function asset(raw: Record<string, unknown>): AssuranceAsset {
  return {
    uuid: str(raw.uuid),
    deploymentUuid: strOrNull(raw.deployment_uuid),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    name: str(raw.name),
    identifier: str(raw.identifier),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    provider: typeof raw.provider === "number" ? raw.provider : null,
    providerUuid: strOrNull(raw.provider_uuid),
    providerName: strOrNull(raw.provider_name),
    findingCount: num(raw.finding_count, 0),
    metadata:
      raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
        ? (raw.metadata as Record<string, unknown>)
        : {},
    firstSeen: strOrNull(raw.first_seen),
    lastSeen: strOrNull(raw.last_seen),
  };
}

function assertion(raw: Record<string, unknown>): AssuranceProviderAssertion {
  return {
    uuid: str(raw.uuid),
    field: str(raw.field),
    fieldLabel: str(raw.field_label),
    value: str(raw.value),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    source: str(raw.source),
    sourceLabel: str(raw.source_label),
    notes: str(raw.notes),
    updatedAt: strOrNull(raw.updated_at),
  };
}

function provider(raw: Record<string, unknown>): AssuranceProvider {
  const rawProfile =
    raw.profile && typeof raw.profile === "object" && !Array.isArray(raw.profile)
      ? (raw.profile as Record<string, unknown>)
      : {};
  const unreadable: UnreadableRows = {};
  return {
    uuid: str(raw.uuid),
    name: str(raw.name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    region: str(raw.region),
    notes: str(raw.notes),
    evidenceClass: str(raw.evidence_class),
    assertions: rowsOf(raw.assertions, unreadable, "assertions").map(assertion),
    profile: {
      declaredFields: num(rawProfile.declared_fields, 0),
      weakestEvidence: strOrNull(rawProfile.weakest_evidence),
    },
    ...withUnreadable(unreadable),
  };
}

/** DRF list endpoints answer either a bare array or a paginated `{results}`; null for a body that is neither. */
function listServed(payload: unknown): unknown[] | null {
  if (Array.isArray(payload)) return payload;
  const results = payload && typeof payload === "object" ? (payload as Record<string, unknown>).results : undefined;
  return Array.isArray(results) ? results : null;
}

/** A list's rows, each read by `map`, and those that could not be counted under `list`. A body that is not a list is said to be one that could not be read. */
function listRead<T>(served: unknown[] | null, list: string, map: (raw: Record<string, unknown>) => T): ListRead<T> {
  const unreadable: UnreadableRows = served === null ? { [list]: NOT_A_LIST } : {};
  return { rows: rowsOf(served, unreadable, list).map(map), unreadable };
}

function queryString(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, value);
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/**
 * The 4xx codes a backend refusal carries meaning in, and which are returned to
 * the caller (as `{ok:false}`) rather than laundered into a 503. Everything else
 * non-ok (5xx, and network failures below) is genuine unavailability.
 */
const PASSTHROUGH_STATUS = new Set([400, 403, 404, 409]);

/**
 * Why a read was not answered, as the error its caller throws (T6). Every read
 * goes to the backend as the signed-in person, so a 403 (their role may not) or
 * a 404 (not theirs to see, or no such record) is the backend refusing THEM:
 * ControlPlaneRefused, passed on with its status, so the view shows the refusal
 * rather than an outage. A 401 the person's renewed token still drew is their
 * sign-in ended: ControlPlaneSignInRequired. Anything else is unavailability, as
 * before. Each is a ControlPlaneUnavailable, so every caller that catches one
 * still does.
 */
async function refusedRead(response: Response): Promise<ControlPlaneUnavailable> {
  const message = `the Athena control plane answered ${response.status}: ${await body(response)}`;
  if (response.status === 403 || response.status === 404) return new ControlPlaneRefused(message, response.status);
  if (response.status === 401) {
    return new ControlPlaneSignInRequired(`${message} (Athena-Backend no longer takes your sign-in: sign in to it again)`);
  }
  return new ControlPlaneUnavailable(message);
}

/** A cap on how many pages we will follow, so a backend that always sets `next` cannot spin forever. */
const MAX_PAGES = 200;

/**
 * The path+query of a DRF `next` link, or null when there is no next page.
 *
 * `next` is an absolute URL on the backend's own origin; we only want the path
 * and query to hand back to `call()`, which prepends the configured base. A
 * value that is already a bare path is passed through (made root-relative).
 */
function nextPath(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const next = (payload as Record<string, unknown>).next;
  if (typeof next !== "string" || next === "") return null;
  try {
    const u = new URL(next);
    return `${u.pathname}${u.search}`;
  } catch {
    return next.startsWith("/") ? next : `/${next}`;
  }
}

/** A whole read's rows must each be a record; any other row is a list read wrong. */
function wholeRowsOf(list: unknown[], firstPath: string): void {
  for (const row of list) {
    if (row === null || typeof row !== "object" || Array.isArray(row)) {
      throw new ControlPlaneUnavailable(
        `the Athena control plane answered ${firstPath} with a row that is not a record; the list cannot be read whole`,
      );
    }
  }
}

/**
 * Fetch every page of a DRF list endpoint and concatenate the rows.
 *
 * A list endpoint answers either a bare array (not paginated — the whole answer)
 * or `{count, next, previous, results}` (PageNumberPagination, PAGE_SIZE=50). We
 * follow the `next` link until it is exhausted so nothing past the first page is
 * silently dropped; query filters ride along because DRF echoes them into `next`.
 * A non-ok answer on any page is unavailability, per the existing contract. Rows
 * are handed on unread (listRead reads them); a page that is not a list is told
 * to `notAList`, so what was read is never taken for the whole of it.
 *
 * `whole` is for a list a reader takes as the whole set, where an empty list
 * means "none" and not "none we could read". Then each page must be one a DRF
 * paginator sends: a `results` list of records, and a `next` that is a URL or
 * null, never absent. When the first page counts the list, the rows read must
 * come to that count. A body that is neither a list nor such a page, a bare list
 * after the first page, a count the rows do not reach or pass, or more pages
 * than MAX_PAGES, is then unavailability too, rather than the rows that happened
 * to arrive.
 */
async function pagedRows(
  firstPath: string,
  { whole = false, notAList }: { whole?: boolean; notAList?: () => void } = {},
): Promise<Record<string, unknown>[]> {
  const collected: Record<string, unknown>[] = [];
  // The number of rows the first page of a whole read says the list holds, if it says.
  let counted: number | null = null;
  let path: string | null = firstPath;
  for (let page = 0; path !== null && page < MAX_PAGES; page += 1) {
    const response = await call(path);
    if (!response.ok) {
      throw await refusedRead(response);
    }
    const payload = await jsonOf(response);
    // A bare array is not paginated: as the first answer it is the complete one.
    // Behind a page's `next` link it is neither that list's next page nor, beside
    // the rows already read, provably the whole of it: a whole read cannot use it.
    if (Array.isArray(payload)) {
      if (whole && page > 0) {
        throw new ControlPlaneUnavailable(
          `the Athena control plane answered a later page of ${firstPath} with a bare list, not a page; the list cannot be read whole`,
        );
      }
      if (whole) wholeRowsOf(payload, firstPath);
      return payload as Record<string, unknown>[];
    }
    if (whole && !Array.isArray(objOf(payload).results)) {
      throw new ControlPlaneUnavailable("the Athena control plane answered a list read with something that is not a list");
    }
    if (whole) {
      const pageOf = objOf(payload);
      wholeRowsOf(pageOf.results as unknown[], firstPath);
      // Every DRF paginator sends `next`, as a URL or null. A page without one does
      // not say whether the list ends there, and a `next` of anything else would
      // read as the last page: either way the rows read so far as the whole list.
      if (!Object.hasOwn(pageOf, "next")) {
        throw new ControlPlaneUnavailable(
          `the Athena control plane answered a page of ${firstPath} with no next field, so it does not say whether the list ends there; the list cannot be read whole`,
        );
      }
      const next = pageOf.next;
      if (next !== null && (typeof next !== "string" || next === "")) {
        throw new ControlPlaneUnavailable(
          `the Athena control plane answered a page of ${firstPath} whose next link is not a link; the list cannot be read whole`,
        );
      }
      if (page === 0 && typeof pageOf.count === "number") counted = pageOf.count;
    }
    const served = listServed(payload);
    if (served === null) notAList?.();
    else collected.push(...(served as Record<string, unknown>[]));
    path = nextPath(payload);
  }
  if (whole && path !== null) {
    throw new ControlPlaneUnavailable(
      `the Athena control plane had more than ${MAX_PAGES} pages at ${firstPath}; the list would be incomplete`,
    );
  }
  // A count the rows do not come to: rows missing, or moved between pages as they were read.
  if (whole && counted !== null && collected.length !== counted) {
    throw new ControlPlaneUnavailable(
      `the Athena control plane counted ${counted} rows at ${firstPath} but its pages held ${collected.length}; the list cannot be read whole`,
    );
  }
  return collected;
}

/** Every page of a bare list, read by `map`, with the rows that could not be read counted under `list`. */
async function pagedList<T>(path: string, list: string, map: (raw: Record<string, unknown>) => T): Promise<ListRead<T>> {
  let whole = true;
  const served = await pagedRows(path, { notAList: () => { whole = false; } });
  const read = listRead(served, list, map);
  return whole ? read : { rows: read.rows, unreadable: { [list]: NOT_A_LIST } };
}

// ==== Phase 3 + 2.5 assessment mappers ====

/** A nested object, or `{}` when the value is not a plain object. */
function objOf(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/**
 * The parsed body of a read that the mappers expect to be a JSON object, or a
 * thrown `ControlPlaneUnavailable`. Every read below checks `response.ok` first,
 * so by here the status is 2xx; but a `200` carrying `null`, a primitive, or an
 * array is not the object the mapper will index into — casting it and reading a
 * key throws a `TypeError` that surfaces as a generic 500. Treating a non-object
 * body as unavailability routes it to the honest 503 "control plane
 * unavailable" path instead.
 */
async function readObject(response: Response, what?: string): Promise<Record<string, unknown>> {
  const payload = await jsonOf(response, what);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ControlPlaneUnavailable(
      "the Athena control plane returned a body that was not a JSON object",
    );
  }
  return payload as Record<string, unknown>;
}

/** The optional string arrays a gap dict may carry, mapped verbatim when present.
 *  Absent keys stay absent so a gap never gains an invented empty array. */
function gapExtras(raw: Record<string, unknown>): {
  capabilities?: string[];
  categories?: string[];
  targets?: string[];
  principals?: string[];
} {
  const out: { capabilities?: string[]; categories?: string[]; targets?: string[]; principals?: string[] } = {};
  if (Array.isArray(raw.capabilities)) out.capabilities = strList(raw.capabilities);
  if (Array.isArray(raw.categories)) out.categories = strList(raw.categories);
  if (Array.isArray(raw.targets)) out.targets = strList(raw.targets);
  if (Array.isArray(raw.principals)) out.principals = strList(raw.principals);
  return out;
}

function accessCapability(raw: Record<string, unknown>, unreadable: UnreadableRows): AccessCapability {
  return {
    key: str(raw.key),
    label: str(raw.label),
    category: str(raw.category),
    risk: str(raw.risk),
    sources: rowsOf(raw.sources, unreadable, "principals.capabilities.sources").map((s) => ({
      assetName: str(s.asset_name),
      permission: str(s.permission),
    })),
  };
}

function accessReach(raw: Record<string, unknown>): AccessReach {
  return {
    target: str(raw.target),
    targetKind: str(raw.target_kind),
    targetKindLabel: str(raw.target_kind_label),
    // Null for a capability-power reach — carried honestly, never "".
    targetClassification: strOrNull(raw.target_classification),
    targetManaged: bool(raw.target_managed),
    via: strList(raw.via),
    capability: str(raw.capability),
    risk: str(raw.risk),
  };
}

function accessPrincipal(raw: Record<string, unknown>, unreadable: UnreadableRows): AccessPrincipal {
  return {
    key: str(raw.key),
    name: str(raw.name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    // Null for the deployment's own app/model base principal.
    classification: strOrNull(raw.classification),
    classificationLabel: strOrNull(raw.classification_label),
    managed: bool(raw.managed),
    shadow: bool(raw.shadow),
    privilegeLevel: str(raw.privilege_level),
    capabilities: rowsOf(raw.capabilities, unreadable, "principals.capabilities").map((one) => accessCapability(one, unreadable)),
    effectiveReach: rowsOf(raw.effective_reach, unreadable, "principals.effectiveReach").map(accessReach),
    gaps: rowsOf(raw.gaps, unreadable, "principals.gaps").map((g) => ({
      type: str(g.type),
      risk: str(g.risk),
      detail: str(g.detail),
      ...gapExtras(g),
    })),
    risk: str(raw.risk),
    privileged: bool(raw.privileged),
    overBroad: bool(raw.over_broad),
    orphaned: bool(raw.orphaned),
  };
}

function mapEffectiveAccess(raw: Record<string, unknown>): AssuranceEffectiveAccess {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    principals: rowsOf(raw.principals, unreadable, "principals").map((one) => accessPrincipal(one, unreadable)),
    unresolved: unresolvedReferences(raw.unresolved, unreadable),
    summary: {
      principals: num(summary.principals, 0),
      privileged: num(summary.privileged, 0),
      shadow: num(summary.shadow, 0),
      orphaned: num(summary.orphaned, 0),
      overBroad: num(summary.over_broad, 0),
      highRiskReach: num(summary.high_risk_reach, 0),
      unresolvedReferences: numOrNull(summary.unresolved_references),
      worstRisk: strOrNull(summary.worst_risk),
    },
    ...withUnreadable(unreadable),
  };
}

function rippleOrigin(raw: Record<string, unknown>, unreadable: UnreadableRows, findings: string): RippleOrigin {
  const out: RippleOrigin = {
    key: str(raw.key),
    origin: str(raw.origin),
    originTypes: strList(raw.origin_types),
    reasons: strList(raw.reasons),
    risk: str(raw.risk),
    findings: rowsOf(raw.findings, unreadable, findings).map((f) => ({
      uuid: str(f.uuid),
      findingType: str(f.finding_type),
      severity: str(f.severity),
      title: str(f.title),
    })),
    evidencedReach: bool(raw.evidenced_reach),
    consequenceCount: num(raw.consequence_count, 0),
    // The honest "no evidenced downstream reach" note, when present.
    note: strOrNull(raw.note),
  };
  // Principal fields ride along only when the origin is (also) a principal.
  if (typeof raw.principal_kind === "string") out.principalKind = raw.principal_kind;
  if (typeof raw.principal_kind_label === "string") out.principalKindLabel = raw.principal_kind_label;
  if (typeof raw.privilege_level === "string") out.privilegeLevel = raw.privilege_level;
  return out;
}

function rippleConsequence(raw: Record<string, unknown>): RippleConsequence {
  return {
    origin: str(raw.origin),
    originKey: str(raw.origin_key),
    consequence: str(raw.consequence),
    category: str(raw.category),
    categoryLabel: str(raw.category_label),
    target: str(raw.target),
    targets: strList(raw.targets),
    via: strList(raw.via),
    risk: str(raw.risk),
    potential: bool(raw.potential),
    evidenceBasis: strList(raw.evidence_basis),
  };
}

function mapRippleEffect(raw: Record<string, unknown>): AssuranceRippleEffect {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    origins: rowsOf(raw.origins, unreadable, "origins").map((one) => rippleOrigin(one, unreadable, "origins.findings")),
    consequences: rowsOf(raw.consequences, unreadable, "consequences").map(rippleConsequence),
    summary: {
      origins: num(summary.origins, 0),
      originsWithReach: num(summary.origins_with_reach, 0),
      consequences: num(summary.consequences, 0),
      evidencedConsequences: num(summary.evidenced_consequences, 0),
      // Nullable: `bool()` made "the backend did not say whether this list is
      // bounded" render identically to "it is not bounded". The first is a gap
      // in what we know about the list; the second is a fact about it.
      bounded: boolOrNull(summary.bounded),
      byCategory: numRecord(summary.by_category),
      worstRisk: strOrNull(summary.worst_risk),
    },
    ...withUnreadable(unreadable),
  };
}

function postureReadingRow(raw: Record<string, unknown>): PostureReadingRow {
  return {
    resource: str(raw.resource),
    standing: str(raw.standing),
    standingWords: str(raw.standing_words),
    readAnewSince: strOrNull(raw.read_anew_since),
    why: strOrNull(raw.why) ?? strOrNull(raw.ended_words),
    pages: numOrNull(raw.pages),
  };
}

function postureReading(raw: unknown, unreadable: UnreadableRows): PostureDomainRef["reading"] {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const read = raw as Record<string, unknown>;
  return {
    standing: str(read.standing), standingWords: str(read.standing_words), lastReadAt: strOrNull(read.last_read_at),
    resources: rowsOf(read.resources, unreadable, "domains.resources").map(postureReadingRow),
  };
}

function mapPostureCatalog(raw: Record<string, unknown>): AssurancePostureCatalog {
  const unreadable: UnreadableRows = {};
  return {
    domains: rowsOf(raw.domains, unreadable, "domains").map((d) => ({
      name: str(d.name),
      label: str(d.label),
      configured: bool(d.configured),
      reading: postureReading(d.reading, unreadable),
    })),
    ...withUnreadable(unreadable),
  };
}

function postureCheckCatalog(raw: Record<string, unknown>): PostureCheckCatalog {
  return {
    check: str(raw.check),
    title: str(raw.title),
    severity: str(raw.severity),
    category: str(raw.category),
    resource: str(raw.resource),
    description: str(raw.description),
  };
}

function postureFinding(raw: Record<string, unknown>): PostureFinding {
  return {
    check: str(raw.check),
    title: str(raw.title),
    status: str(raw.status),
    severity: str(raw.severity),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    detail: str(raw.detail),
    resource: str(raw.resource),
    category: str(raw.category),
    fieldStateWords: strOrNull(raw.field_state_words),
  };
}

/**
 * One posture domain (cloud / secrets / repo). The inert `connected:false` body is
 * a NORMAL 200 response, mapped like any other — the panel reads `connected` and
 * says "not connected", never "all clear". `detail` is the not-configured reason on
 * an inert domain and null when connected; `weakestEvidence` is present only when
 * connected.
 */
function mapPostureDomain(raw: Record<string, unknown>): AssurancePostureDomain {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    domain: str(raw.domain),
    domainLabel: str(raw.domain_label),
    connected: bool(raw.connected),
    detail: strOrNull(raw.detail),
    checks: rowsOf(raw.checks, unreadable, "checks").map(postureCheckCatalog),
    findings: rowsOf(raw.findings, unreadable, "findings").map(postureFinding),
    reading: Array.isArray(raw.reading) ? rowsOf(raw.reading, unreadable, "reading").map(postureReadingRow) : null,
    summary: {
      connected: bool(summary.connected),
      planned: num(summary.planned, 0),
      total: num(summary.total, 0),
      pass: num(summary.pass, 0),
      gap: num(summary.gap, 0),
      unknown: num(summary.unknown, 0),
      gapsBySeverity: numRecord(summary.gaps_by_severity),
      maxRisk: str(summary.max_risk),
      weakestEvidence: strOrNull(summary.weakest_evidence),
    },
    ...withUnreadable(unreadable),
  };
}

function personalReader(raw: Record<string, unknown>): PersonalReader {
  return {
    principal: str(raw.principal),
    principalKind: str(raw.principal_kind),
    principalKindLabel: str(raw.principal_kind_label),
    privilegeLevel: str(raw.privilege_level),
    shadow: bool(raw.shadow),
    overBroad: bool(raw.over_broad),
    risk: str(raw.risk),
    via: strList(raw.via),
  };
}

function personalGap(raw: Record<string, unknown>): PersonalGap {
  const out: PersonalGap = { type: str(raw.type), risk: str(raw.risk), detail: str(raw.detail) };
  if (Array.isArray(raw.principals)) out.principals = strList(raw.principals);
  // The roll-up variant carries the asset it belongs to.
  if (typeof raw.asset_name === "string") out.assetName = raw.asset_name;
  return out;
}

function personalStore(raw: Record<string, unknown>, unreadable: UnreadableRows): PersonalStore {
  return {
    assetName: str(raw.asset_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    identifier: str(raw.identifier),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    managed: bool(raw.managed),
    providerName: strOrNull(raw.provider_name),
    // "unknown" is an honest unknown, NOT "no PII".
    dataSensitivity: str(raw.data_sensitivity),
    personalData: bool(raw.personal_data),
    signals: strList(raw.signals),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    reachableBy: rowsOf(raw.reachable_by, unreadable, "stores.reachableBy").map(personalReader),
    readerCount: num(raw.reader_count, 0),
    gaps: rowsOf(raw.gaps, unreadable, "stores.gaps").map(personalGap),
    risk: str(raw.risk),
  };
}

function mapPersonalContext(raw: Record<string, unknown>): AssurancePersonalContext {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    stores: rowsOf(raw.stores, unreadable, "stores").map((one) => personalStore(one, unreadable)),
    gaps: rowsOf(raw.gaps, unreadable, "gaps").map(personalGap),
    summary: {
      dataBearingComponents: num(summary.data_bearing_components, 0),
      personalDataComponents: num(summary.personal_data_components, 0),
      unclassifiedComponents: num(summary.unclassified_components, 0),
      reachableByShadow: num(summary.reachable_by_shadow, 0),
      reachableByOverBroad: num(summary.reachable_by_over_broad, 0),
      crossingBoundary: num(summary.crossing_boundary, 0),
      gaps: num(summary.gaps, 0),
      worstRisk: strOrNull(summary.worst_risk),
    },
    ...withUnreadable(unreadable),
  };
}

function lifecycleComponent(raw: Record<string, unknown>): LifecycleComponent {
  return {
    name: str(raw.name),
    kindLabel: str(raw.kind_label),
    how: str(raw.how),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
  };
}

function lifecycleStage(raw: Record<string, unknown>, unreadable: UnreadableRows): LifecycleStage {
  return {
    stage: str(raw.stage),
    stageLabel: str(raw.stage_label),
    controlStage: bool(raw.control_stage),
    evidenced: bool(raw.evidenced),
    components: rowsOf(raw.components, unreadable, "stages.components").map(lifecycleComponent),
    // Null when the stage is unevidenced — a chain is as strong as its weakest link.
    weakestEvidence: strOrNull(raw.weakest_evidence),
    weakestEvidenceLabel: strOrNull(raw.weakest_evidence_label),
    // `boolOrNull`. `bool()` turned an absent `gap` into false -- "this stage
    // has no gap" -- which is the silent zero this page exists to refuse. An
    // unreported gap is unknown, and unknown is not clean.
    gap: boolOrNull(raw.gap),
    gapDetail: strOrNull(raw.gap_detail),
    risk: str(raw.risk),
  };
}

function mapDataLifecycle(raw: Record<string, unknown>): AssuranceDataLifecycle {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    stages: rowsOf(raw.stages, unreadable, "stages").map((one) => lifecycleStage(one, unreadable)),
    gaps: rowsOf(raw.gaps, unreadable, "gaps").map((g) => ({
      stage: str(g.stage),
      stageLabel: str(g.stage_label),
      risk: str(g.risk),
      detail: str(g.detail),
    })),
    summary: {
      // Both nullable. `num(..., 0)` rendered "0/0 stages evidenced", which
      // reads as a measurement -- we looked at every stage and none was
      // evidenced -- when what happened is that the backend sent no summary.
      // "Nobody said" and "we measured zero" are different facts, and this
      // panel is where an operator tells them apart.
      stagesTotal: numOrNull(summary.stages_total),
      evidenced: numOrNull(summary.evidenced),
      notEvidenced: num(summary.not_evidenced, 0),
      controlGaps: num(summary.control_gaps, 0),
      worstRisk: strOrNull(summary.worst_risk),
    },
    ...withUnreadable(unreadable),
  };
}

function reusePosture(raw: Record<string, unknown>): ReusePosture {
  return {
    field: str(raw.field),
    fieldLabel: str(raw.field_label),
    concern: str(raw.concern),
    value: str(raw.value),
    posture: str(raw.posture),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    source: str(raw.source),
    sourceLabel: str(raw.source_label),
    // Verified only when independently evidenced — a vendor claim never upgrades.
    verified: bool(raw.verified),
  };
}

function trainingGap(raw: Record<string, unknown>): TrainingGap {
  const out: TrainingGap = {
    type: str(raw.type),
    field: str(raw.field),
    risk: str(raw.risk),
    detail: str(raw.detail),
  };
  if (typeof raw.provider_name === "string") out.providerName = raw.provider_name;
  return out;
}

function trainingProvider(raw: Record<string, unknown>, unreadable: UnreadableRows): TrainingProvider {
  return {
    providerUuid: str(raw.provider_uuid),
    providerName: str(raw.provider_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    dependentAssets: rowsOf(raw.dependent_assets, unreadable, "providers.dependentAssets").map((a) => ({
      assetName: str(a.asset_name),
      kind: str(a.kind),
      kindLabel: str(a.kind_label),
      classification: str(a.classification),
      classificationLabel: str(a.classification_label),
      managed: bool(a.managed),
    })),
    postures: rowsOf(raw.postures, unreadable, "providers.postures").map(reusePosture),
    reusePossible: bool(raw.reuse_possible),
    reuseDeclared: bool(raw.reuse_declared),
    gaps: rowsOf(raw.gaps, unreadable, "providers.gaps").map(trainingGap),
    risk: str(raw.risk),
  };
}

function mapTrainingReuse(raw: Record<string, unknown>): AssuranceTrainingReuse {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    providers: rowsOf(raw.providers, unreadable, "providers").map((one) => trainingProvider(one, unreadable)),
    gaps: rowsOf(raw.gaps, unreadable, "gaps").map(trainingGap),
    summary: {
      providers: num(summary.providers, 0),
      reuseDeclared: num(summary.reuse_declared, 0),
      reusePossible: num(summary.reuse_possible, 0),
      verifiedNoReuse: num(summary.verified_no_reuse, 0),
      gaps: num(summary.gaps, 0),
      worstRisk: strOrNull(summary.worst_risk),
    },
    ...withUnreadable(unreadable),
  };
}

function metadataGap(raw: Record<string, unknown>): MetadataGap {
  const out: MetadataGap = { type: str(raw.type), risk: str(raw.risk), detail: str(raw.detail) };
  if (typeof raw.asset_name === "string") out.assetName = raw.asset_name;
  return out;
}

function logSink(raw: Record<string, unknown>, unreadable: UnreadableRows): LogSink {
  return {
    assetName: str(raw.asset_name),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    identifier: str(raw.identifier),
    classification: str(raw.classification),
    classificationLabel: str(raw.classification_label),
    managed: bool(raw.managed),
    providerName: strOrNull(raw.provider_name),
    basis: str(raw.basis),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    sensitiveCategories: rowsOf(raw.sensitive_categories, unreadable, "sinks.sensitiveCategories").map((c) => ({
      category: str(c.category),
      label: str(c.label),
      basis: str(c.basis),
    })),
    controlEvidenced: bool(raw.control_evidenced),
    controlDetail: strOrNull(raw.control_detail),
    gaps: rowsOf(raw.gaps, unreadable, "sinks.gaps").map(metadataGap),
    risk: str(raw.risk),
  };
}

function mapMetadataLogging(raw: Record<string, unknown>): AssuranceMetadataLogging {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    sinks: rowsOf(raw.sinks, unreadable, "sinks").map((one) => logSink(one, unreadable)),
    sensitiveCategoriesHandled: rowsOf(raw.sensitive_categories_handled, unreadable, "sensitiveCategoriesHandled").map((c) => ({
      category: str(c.category),
      basis: str(c.basis),
      label: str(c.label),
    })),
    gaps: rowsOf(raw.gaps, unreadable, "gaps").map(metadataGap),
    summary: {
      sinks: num(summary.sinks, 0),
      shadowSinks: num(summary.shadow_sinks, 0),
      sinksWithoutControl: num(summary.sinks_without_control, 0),
      sensitiveCategoriesHandled: num(summary.sensitive_categories_handled, 0),
      gaps: num(summary.gaps, 0),
      worstRisk: strOrNull(summary.worst_risk),
    },
    ...withUnreadable(unreadable),
  };
}

// ==== Reads ====

/**
 * Is the assurance backend there, and does it accept the signed-in person? Read
 * as the person (T6): it is their sign-in the backend takes or refuses, never a
 * service account's.
 */
export async function status(): Promise<AssuranceStatus> {
  const url = baseUrl();
  if (!url) {
    return {
      configured: false,
      reachable: false,
      authorized: false,
      url: null,
      detail:
        "no Athena control plane is configured, so this console has no system " +
        "of record to read. Set ATHENA_FAILSAFE_URL to the backend's address.",
    };
  }
  try {
    // The deployments list authenticates and is cheap; a 200 proves both
    // reachable and authorized in one call.
    const response = await call("/api/assurance/deployments/");
    if (response.status === 401 || response.status === 403) {
      return {
        configured: true,
        reachable: true,
        authorized: false,
        url,
        detail: `Athena-Backend refused your sign-in (${response.status}): ${await body(response)}`,
        code: response.status === 401 ? "backend_sign_in_required" : undefined,
      };
    }
    if (!response.ok) {
      return {
        configured: true,
        reachable: true,
        authorized: null,
        url,
        detail: `the control plane answered ${response.status}: ${await body(response)}`,
      };
    }
    void response.body?.cancel().catch(() => undefined);
    const you = currentPersonState();
    return {
      configured: true,
      reachable: true,
      authorized: true,
      url,
      detail: you.username !== null
        ? `the control plane answered and accepted your sign-in, as ${you.username}`
        : "the control plane answered and accepted your sign-in",
      signedInAs: you.username,
    };
  } catch (cause) {
    if (cause instanceof ControlPlaneSignInRequired) {
      // Nothing was sent: whether the backend answers is not known from here.
      return {
        configured: true, reachable: null, authorized: false, url, detail: cause.message, code: cause.code,
      };
    }
    if (cause instanceof ControlPlaneUnavailable) {
      return { configured: true, reachable: false, authorized: false, url, detail: cause.message };
    }
    throw cause;
  }
}

export async function listDeployments(): Promise<ListRead<AssuranceDeployment>> {
  return pagedList("/api/assurance/deployments/", "deployments", deployment);
}

/**
 * A deployment's assurance receipt: one recomputable digest over its findings'
 * evidence hashes. Unsigned, so an auditor can use it to detect a change only
 * against a copy obtained independently. A read (open), so a non-ok answer is
 * genuine unavailability like the other reads.
 */
export async function deploymentReceipt(uuid: string): Promise<AssuranceReceipt> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/receipt/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return receipt(await readObject(response, "the receipt"));
}

/**
 * A deployment's full, versioned **Assurance Receipt** (spine): the roadmap tuple
 * — system, receipt version, policy, evidence root, result, per-assessment
 * digests — as one deterministic, portable, signable payload (the standardised
 * superset of the bare `receipt` above). A read (open), so a non-ok answer is
 * genuine unavailability like the other reads. The backend serves it unsigned
 * and says so (`signed`, `unsigned_reason`, carried through); its digests show a
 * change only against an independently obtained copy, and never that the
 * conclusions are true or the system is secure.
 */
export async function assuranceReceipt(uuid: string): Promise<AssuranceReceiptStandard> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/assurance-receipt/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapAssuranceReceipt(await readObject(response));
}

/**
 * A deployment's AI System Capability Map (Phase 1.3): the ground-truth
 * inventory of what it can *do*, derived from its asset graph and declared tool
 * permissions. A read (open), so a non-ok answer is genuine unavailability like
 * the other reads.
 */
export async function capabilities(uuid: string): Promise<AssuranceCapabilityMap> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/capabilities/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return capabilityMap(await readObject(response));
}

/**
 * A deployment's System / Route Map (Phase 1.6): the layered data-flow graph
 * (app → gateway → model → data → tools → logs) reconstructed from its asset
 * graph and declared edges. A read (open), so a non-ok answer is genuine
 * unavailability like the other reads.
 */
export async function routeMap(uuid: string): Promise<AssuranceRouteMap> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/route-map/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapRouteMap(await readObject(response));
}

/**
 * A deployment's AI-BOM (Phase 1.7): the AI supply-chain bill of materials — its
 * components and the providers behind them, each provider fact evidence-graded,
 * with the backend's unsigned digest. A read (open), so a non-ok answer is genuine
 * unavailability like the other reads.
 */
export async function aiBom(uuid: string): Promise<AssuranceAiBom> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/ai-bom/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapAiBom(await readObject(response));
}

/**
 * A deployment's AI data-boundary assessment (Phase 1.4): the approved boundary
 * a human declared reconciled against the deployment's actual data destinations
 * (its provider flows and their declared postures), plus the shadow destinations
 * that escape it. A read (open), so a non-ok answer is genuine unavailability.
 */
export async function dataBoundary(uuid: string): Promise<AssuranceDataBoundary> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/data-boundary/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return dataBoundaryAssessment(await readObject(response));
}

/**
 * A deployment's compliance map (Phase 2.1): an honest gap map of its findings
 * against the compliance frameworks (NIST 800-53, OWASP 2021, OWASP LLM 2026 and 2025,
 * DoD Zero Trust). A touched control is a control with an open finding against
 * it — its active-finding count and worst severity are the gap signal, never a
 * claim the control is met; the unmapped finding types and engine taxonomy
 * references ride alongside. A read (open), so a non-ok answer is genuine
 * unavailability like the other reads.
 */
export async function compliance(uuid: string): Promise<AssuranceCompliance> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/compliance/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapCompliance(await readObject(response));
}

/**
 * A deployment's business-impact map (Phase 2.4): the business-impact dimensions
 * its findings implicate. This is inferred *potential* exposure, never a realized
 * loss or a dollar figure — a dimension is implicated only by its active
 * findings, and its exposure band is an ordinal signal (elevated/moderate/low)
 * of how much is at stake, never a quantity. A dimension with no active findings
 * carries no exposure band and reads as "no active exposure", never "safe"; the
 * unmapped finding types ride alongside. A read (open), so a non-ok answer is
 * genuine unavailability like the other reads.
 */
export async function businessImpact(uuid: string): Promise<AssuranceBusinessImpact> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/business-impact/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapBusinessImpact(await readObject(response));
}

/**
 * A deployment's Third-Party Vendor Assurance (commercial spine): the posture of
 * the vendors it depends on — what each asserts, at what evidence strength, which
 * components depend on it, an honest gap list, the ungoverned dependencies, and an
 * ordinal posture band. A read (open), so a non-ok answer is genuine
 * unavailability like the other reads. It never presents a vendor as secure or
 * compliant: a vendor_asserted claim reads as vendor-asserted, and the band is a
 * concern signal derived from the weakest evidence, not a grade.
 */
export async function vendorAssurance(uuid: string): Promise<AssuranceVendorAssurance> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/vendor-assurance/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapVendorAssurance(await readObject(response));
}

/**
 * A deployment's executive summary (commercial spine): the assurance graph rolled
 * up for a leadership reader — asset coverage, evidence distribution, finding
 * posture by severity, remediation velocity, the six-state decision, an ordinal
 * posture and assurance-maturity band, and a headline from each sibling
 * assessment. A read (open), so a non-ok answer is genuine unavailability like the
 * other reads. Every value is a real count, a true ratio of real counts, or an
 * ordinal band — no dollar figure, ROI amount, or realized-loss number anywhere,
 * and nothing claims the system is secure.
 */
export async function executiveSummary(uuid: string): Promise<AssuranceExecutiveSummary> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/executive-summary/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapExecutiveSummary(await readObject(response));
}

/**
 * A deployment's operational / continuous-assurance roll-up (commercial spine):
 * where it sits in the continuous-assurance loop — evidence freshness/staleness,
 * the change backlog needing reassessment, remediation velocity, the six-state
 * decision, and an ordinal readiness band — tied together from the signals the
 * rest of the spine already computes. A read (open), so a non-ok answer is genuine
 * unavailability like the other reads. HONEST by construction: the readiness band
 * is weakest-wins and never green-by-default (an unassessed deployment reads
 * `stale`), every ratio is null when there is no basis to compute it, and a
 * resolved remediation is a process claim, never a security closure.
 */
export async function operationalAssurance(uuid: string): Promise<AssuranceOperationalAssurance> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/operational-assurance/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapOperationalAssurance(await readObject(response));
}

/**
 * The Vertical Assurance Packs catalog (commercial spine): the static, code-only
 * catalog of industry packs — each naming the frameworks it emphasizes, the
 * regulatory regimes it targets, and the evidence a buyer in that vertical
 * expects. A read (open), so a non-ok answer is genuine unavailability like the
 * other reads. It does not read the deployment; apply one via `assurancePack`.
 */
export async function assurancePacks(uuid: string): Promise<AssurancePacksCatalog> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/assurance-packs/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapAssurancePacks(await readObject(response));
}

/**
 * Apply one vertical assurance pack to a deployment (commercial spine): its
 * compliance coverage read through the lens of that pack, plus the pack's
 * regulatory regimes carried as context. A read, but with an EXPECTED 4xx: an
 * unknown pack key is a clean backend 400, which is meaning the caller must see
 * (it is not "the control plane is down"), so — like the write reads that use
 * PASSTHROUGH_STATUS — a 400/403/404/409 is returned as `{ok:false}` with its
 * reason rather than laundered into a 503. Genuine unavailability (5xx, network)
 * still throws. Coverage is honest: a touched control is an open gap, never
 * "passed"; the regimes are context, never computed coverage.
 */
export async function assurancePack(
  uuid: string,
  packKey: string,
): Promise<{ ok: true; value: AssurancePackApplied } | { ok: false; status: number; detail: string }> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/assurance-packs/${encodeURIComponent(packKey)}/`,
  );
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return { ok: true, value: mapAssurancePack(await readObject(response)) };
}

/**
 * A finding's remediation workflow (Phase 2.3): its current workflow state, the
 * assignee, and the full audit trail of state moves. An open read (any operator
 * may see who is working a finding and how far along it is), so a non-ok answer
 * is genuine unavailability like the other reads.
 */
export async function remediation(uuid: string): Promise<AssuranceRemediation> {
  const response = await call(
    `/api/assurance/findings/${encodeURIComponent(uuid)}/remediation/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapRemediation(await readObject(response));
}

export async function listFindings(
  opts: { deployment?: string; severity?: string; status?: string } = {},
): Promise<ListRead<AssuranceFinding>> {
  const query = queryString({
    deployment: opts.deployment,
    severity: opts.severity,
    status: opts.status,
  });
  return pagedList(`/api/assurance/findings/${query}`, "findings", finding);
}

export async function listUnknowns(
  opts: { deployment?: string; status?: string; impact?: string } = {},
): Promise<ListRead<AssuranceUnknown>> {
  const query = queryString({
    deployment: opts.deployment,
    status: opts.status,
    impact: opts.impact,
  });
  return pagedList(`/api/assurance/unknowns/${query}`, "unknowns", unknown);
}

export async function listAssets(
  opts: { deployment?: string; kind?: string; classification?: string } = {},
): Promise<ListRead<AssuranceAsset>> {
  const query = queryString({
    deployment: opts.deployment,
    kind: opts.kind,
    classification: opts.classification,
  });
  return pagedList(`/api/assurance/assets/${query}`, "assets", asset);
}

/**
 * The provider registry: the third-party vendors under a deployment's supply
 * chain and each one's declared assurance profile. It is a global registry, not
 * scoped to a deployment, so it takes no filters.
 */
export async function listProviders(): Promise<ListRead<AssuranceProvider>> {
  return pagedList("/api/assurance/providers/", "providers", provider);
}

/**
 * A deployment's Identity Assurance & Effective Access (Phase 3.1): every principal
 * that can act, what each can effectively reach (direct and transitive, via
 * evidenced paths only), its identity-assurance gaps, and an honest roll-up. A read
 * (open), so a non-ok answer is genuine unavailability like the other reads. It
 * never claims least privilege is satisfied or an identity is secure — powers,
 * reach, and gaps only.
 */
export async function effectiveAccess(uuid: string): Promise<AssuranceEffectiveAccess> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/effective-access/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapEffectiveAccess(await readObject(response));
}

/**
 * A deployment's Ripple Effect / blast-radius (Phase 2.5): for each origin worth
 * tracing, a few well-supported downstream consequences a compromise of it could
 * have, each tied to the evidenced via-path. A read (open), so a non-ok answer is
 * genuine unavailability. Every consequence is potential and evidence-based, never a
 * realized harm or a monetary figure; the list is bounded and the full evidenced
 * count reported so the bounding is visible; an origin with no evidenced reach reads
 * honestly as such, never as safe.
 */
export async function rippleEffect(uuid: string): Promise<AssuranceRippleEffect> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/ripple-effect/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapRippleEffect(await readObject(response));
}

/**
 * The credential-gated posture catalog (Phase 3.2–3.4): the posture domains and
 * whether each is configured. A read (open), so a non-ok answer is genuine
 * unavailability. It triggers nothing — it just says which posture assessments
 * exist and which are inert for lack of credentials.
 */
export async function postureCatalog(uuid: string): Promise<AssurancePostureCatalog> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/posture/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapPostureCatalog(await readObject(response));
}

/**
 * A deployment's Cloud Assurance posture (Phase 3.2, credential-gated). A read
 * (open): a non-ok answer is genuine unavailability, but the INERT
 * `{connected:false, ...}` body is a NORMAL 200 that is mapped and passed through —
 * an inert domain reads as "not connected", never "all clear".
 */
export async function cloudPosture(uuid: string): Promise<AssurancePostureDomain> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/cloud-posture/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapPostureDomain(await readObject(response));
}

/**
 * A deployment's Secrets / Crypto posture (Phase 3.3, credential-gated). A read
 * (open): a non-ok answer is genuine unavailability, the inert `connected:false`
 * body is a normal 200 passed through. No secret value is ever emitted — only
 * presence / hygiene facts.
 */
export async function secretsPosture(uuid: string): Promise<AssurancePostureDomain> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/secrets-posture/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapPostureDomain(await readObject(response));
}

/**
 * A deployment's Repository / SDLC posture (Phase 3.4, credential-gated). A read
 * (open): a non-ok answer is genuine unavailability, the inert `connected:false`
 * body is a normal 200 passed through.
 */
export async function repoPosture(uuid: string): Promise<AssurancePostureDomain> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/repo-posture/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapPostureDomain(await readObject(response));
}

/**
 * A deployment's Personal Context Exposure (Phase 3.5): what personal / customer
 * data it holds, in which components, and which principals can reach it. A read
 * (open), so a non-ok answer is genuine unavailability. An unclassified data store
 * reads as UNKNOWN (personal-data exposure cannot be ruled out), never "no PII"; no
 * data value is emitted.
 */
export async function personalContext(uuid: string): Promise<AssurancePersonalContext> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/personal-context/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapPersonalContext(await readObject(response));
}

/**
 * A deployment's Data Lifecycle Review (Phase 3.5): the lifecycle stages evidenced
 * in the graph, the components that evidence each at their true evidence strength,
 * and the gaps where a stage has no evidenced control. A read (open), so a non-ok
 * answer is genuine unavailability. An unevidenced stage reads "not evidenced",
 * never "compliant".
 */
export async function dataLifecycle(uuid: string): Promise<AssuranceDataLifecycle> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/data-lifecycle/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapDataLifecycle(await readObject(response));
}

/**
 * A deployment's Training / Reuse Review (Phase 3.5): whether customer / internal
 * data is reused for training, sharing or retention — verified vs merely asserted —
 * per provider, each posture at its true evidence class. A read (open), so a non-ok
 * answer is genuine unavailability. A vendor_asserted "we don't train on your data"
 * reads as vendor-asserted, never verified; an unstated policy is a gap, never
 * "safe".
 */
export async function trainingReuse(uuid: string): Promise<AssuranceTrainingReuse> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/training-reuse/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapTrainingReuse(await readObject(response));
}

/**
 * A deployment's Metadata & Logging Risk (Phase 3.5): where prompts / traces /
 * embeddings / metadata get logged, the sensitive categories that could reach those
 * sinks, and the gaps where sensitive data is logged with no evidenced control. A
 * read (open), so a non-ok answer is genuine unavailability. No sensitive value is
 * ever emitted — only the presence of a category and its lineage; an unknown reads
 * unknown.
 */
export async function metadataLogging(uuid: string): Promise<AssuranceMetadataLogging> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/metadata-logging/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapMetadataLogging(await readObject(response));
}

// ==== Writes ====

/** How long a `Retry-After` asks to wait, in ms; null when it was not sent or is not one. */
function retryAfterMs(response: Response): number | null {
  const said = response.headers.get("retry-after")?.trim() ?? "";
  if (/^\d{1,6}$/.test(said)) return Number(said) * 1_000;
  const at = said === "" ? Number.NaN : Date.parse(said);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/**
 * A pause the backend did not save and says is owed (athena-backend
 * assurance/views.py `_pause_owed`), or null for any other 503: one that does not
 * say all of it -- `code`, not paused, and owed -- is read as it always was.
 */
function pauseOwedIn(response: Response, raw: string): PauseOwed | null {
  let said: Record<string, unknown> | null;
  try {
    said = JSON.parse(raw) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  if (said === null || typeof said !== "object" || said.code !== "pause_owed" || said.paused !== false || said.owed !== true) return null;
  return {
    ok: false, owed: true, status: 503, retryAfterMs: retryAfterMs(response), decision: strOrNull(said.decision),
    detail: strOrNull(said.detail)?.slice(0, 1_000) ?? "Not paused. The backend did not save the pause, and says it is owed.",
  };
}

/**
 * Recompute a deployment's six-state decision from its live findings. The
 * `paused` flag mirrors the operator failsafe state and, when true, overrides
 * the decision to "Deployment paused". Returns the new decision; or, for a pause
 * the backend could not save yet, that it is owed (server/owed-pauses.ts sends it
 * again).
 */
export async function recomputeDecision(uuid: string, paused?: boolean): Promise<PauseAnswer> {
  const send = () => call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/recompute/`, {
    method: "POST",
    body: JSON.stringify(paused === undefined ? {} : { paused }),
    // Pausing is a stop (athena-backend safety/stops.py `_pause`); a lift, or a routine recompute, is not.
    stop: paused === true,
  });
  const response = await send();
  // A backend refusal (e.g. the deployment is gone, or the credential may not
  // recompute it) is the operator's to see with its reason -- not a 503 that
  // says the control plane is down when it answered perfectly.
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (paused === true && response.status === 503) {
    const raw = withoutServiceToken(await bodyOf(response, MAX_ERROR_ANSWER_BYTES).then((said) => said.text, () => ""));
    const owed = pauseOwedIn(response, raw);
    if (owed !== null) return owed;
    throw await refusedRead(new Response(raw, { status: response.status }));
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const payload = paused === true ? await readStop(response, "the pause", send, (one) => readObject(one, "the pause")) : await readObject(response);
  return { ok: true, decision: strOrNull(payload.decision), decisionLabel: str(payload.decision_label) };
}

/** The disposition fields a human may set on an Unknown. */
export interface UnknownPatch {
  status?: string;
  deploymentImpact?: string;
  notes?: string;
  reviewBy?: string | null;
}

/**
 * Update the human disposition of an Unknown. A backend refusal (400/403/404/409)
 * is returned to the caller with its reason rather than thrown, so the console
 * can show exactly why an edit did not take.
 */
export async function patchUnknown(
  uuid: string,
  patch: UnknownPatch,
): Promise<{ ok: true; unknown: AssuranceUnknown } | { ok: false; status: number; detail: string }> {
  const wire: Record<string, unknown> = {};
  if (patch.status !== undefined) wire.status = patch.status;
  if (patch.deploymentImpact !== undefined) wire.deployment_impact = patch.deploymentImpact;
  if (patch.notes !== undefined) wire.notes = patch.notes;
  if (patch.reviewBy !== undefined) wire.review_by = patch.reviewBy;

  const response = await call(`/api/assurance/unknowns/${encodeURIComponent(uuid)}/`, {
    method: "PATCH",
    body: JSON.stringify(wire),
  });
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return { ok: true, unknown: unknown(await readObject(response)) };
}

/**
 * A write that expects a JSON body back (create/update). Backend refusals
 * (400/403/404/409 — a validation error, a duplicate field, the credential not
 * being allowed to write) are returned to the caller with their reason rather
 * than laundered into a 503, so the console can show exactly why the write did
 * not take. Genuine unavailability (5xx, network) still throws.
 */
async function writeJson<T>(
  path: string,
  method: "POST" | "PATCH",
  wire: Record<string, unknown>,
  map: (raw: Record<string, unknown>) => T,
  { stop = false }: { stop?: boolean } = {},
): Promise<{ ok: true; value: T } | { ok: false; status: number; detail: string }> {
  const send = () => call(path, { method, body: JSON.stringify(wire), stop });
  const response = await send();
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return { ok: true, value: map(stop ? await readStop(response, "this stop", send, (one) => readObject(one, "this stop")) : await readObject(response)) };
}

/**
 * Declare (or replace) the approved data boundary for a deployment (Phase 1.4).
 * A PUT: admin-only on the control plane, gated again on the BFF route. The
 * response is the freshly recomputed assessment. A backend refusal (400/403/404)
 * is returned with its reason rather than laundered into a 503.
 */
export async function setDataBoundary(
  uuid: string,
  input: DataBoundaryInput,
): Promise<
  | { ok: true; value: AssuranceDataBoundary }
  | { ok: false; status: number; detail: string }
> {
  const wire: Record<string, unknown> = {
    allowed_regions: input.allowedRegions,
    training_allowed: input.trainingAllowed,
    third_party_sharing_allowed: input.thirdPartySharingAllowed,
  };
  if (input.notes !== undefined) wire.notes = input.notes;

  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/data-boundary/`,
    { method: "PUT", body: JSON.stringify(wire) },
  );
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return {
    ok: true,
    value: dataBoundaryAssessment(await readObject(response)),
  };
}

/** The identity a human declares when registering a provider by hand. */
export interface ProviderInput {
  name: string;
  kind: string;
}

/** The identity fields a human may edit on an existing provider. Every field is
 *  optional so a form saves what it changed and leaves the rest alone. */
export interface ProviderPatch {
  name?: string;
  kind?: string;
  region?: string;
  notes?: string;
}

/**
 * Register a provider a deployment relies on (a vector DB, a gateway) — one that
 * asset discovery did not auto-register from an LLM target. Admin-only on the
 * control plane; the BFF route gates it too.
 */
export async function createProvider(input: ProviderInput) {
  return writeJson("/api/assurance/providers/", "POST", { name: input.name, kind: input.kind }, provider);
}

/**
 * Edit an existing provider's declared identity in place (Django ProviderViewSet
 * supports PATCH — see assurance/views.py `update`, admin-only). A backend
 * refusal (400/403/404) is returned with its reason rather than laundered into a
 * 503. NOTE: the ProviderViewSet does NOT expose destroy (no DestroyModelMixin,
 * and "delete" is absent from its http_method_names), so there is no remove
 * counterpart — a provider is a global registry other records point at.
 */
export async function updateProvider(uuid: string, patch: ProviderPatch) {
  const wire: Record<string, unknown> = {};
  if (patch.name !== undefined) wire.name = patch.name;
  if (patch.kind !== undefined) wire.kind = patch.kind;
  if (patch.region !== undefined) wire.region = patch.region;
  if (patch.notes !== undefined) wire.notes = patch.notes;
  return writeJson(
    `/api/assurance/providers/${encodeURIComponent(uuid)}/`,
    "PATCH",
    wire,
    provider,
  );
}

/** The fields a human sets when recording or editing a provider assertion. */
export interface ProviderAssertionInput {
  provider: string;
  field: string;
  value: string;
  evidenceClass?: string;
  source?: string;
  notes?: string;
}
export interface ProviderAssertionPatch {
  value?: string;
  evidenceClass?: string;
  source?: string;
  notes?: string;
}

function assertionWire(input: Partial<ProviderAssertionInput>): Record<string, unknown> {
  const wire: Record<string, unknown> = {};
  if (input.provider !== undefined) wire.provider = input.provider;
  if (input.field !== undefined) wire.field = input.field;
  if (input.value !== undefined) wire.value = input.value;
  if (input.evidenceClass !== undefined) wire.evidence_class = input.evidenceClass;
  if (input.source !== undefined) wire.source = input.source;
  if (input.notes !== undefined) wire.notes = input.notes;
  return wire;
}

/** Record a new graded fact in a provider's assurance profile. */
export async function createProviderAssertion(input: ProviderAssertionInput) {
  return writeJson("/api/assurance/provider-assertions/", "POST", assertionWire(input), assertion);
}

/** Edit an existing assertion in place (its value, evidence class, source, notes). */
export async function updateProviderAssertion(uuid: string, patch: ProviderAssertionPatch) {
  return writeJson(
    `/api/assurance/provider-assertions/${encodeURIComponent(uuid)}/`,
    "PATCH",
    assertionWire(patch),
    assertion,
  );
}

/**
 * Delete an assertion. A backend refusal (403/404) is returned to the caller;
 * a 204 (or 200) is success. Genuine unavailability throws.
 */
export async function deleteProviderAssertion(
  uuid: string,
): Promise<{ ok: true } | { ok: false; status: number; detail: string }> {
  const response = await call(`/api/assurance/provider-assertions/${encodeURIComponent(uuid)}/`, {
    method: "DELETE",
  });
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return { ok: true };
}

/**
 * Move a finding's remediation workflow to a new state (Phase 2.3). Admin-only
 * on the control plane; the BFF route gates it too. The backend refuses an
 * illegal transition with a 400 (only certain moves are legal — see the state
 * machine), which is passed back to the caller with its reason rather than
 * laundered into a 503, so the console can say exactly why the move did not
 * take. The response is the updated workflow (its new state and audit trail).
 * A workflow move never changes the finding's security status or the
 * deployment's decision.
 */
export async function remediationTransition(uuid: string, toState: string, note?: string) {
  const wire: Record<string, unknown> = { to_state: toState };
  if (note !== undefined) wire.note = note;
  return writeJson(
    `/api/assurance/findings/${encodeURIComponent(uuid)}/remediation/transition/`,
    "POST",
    wire,
    mapRemediation,
  );
}

/**
 * Set or clear a finding's remediation assignee (Phase 2.3). `null` clears it.
 * Admin-only on the control plane and the BFF route. The backend refuses an
 * unknown user with a 400, passed back with its reason rather than a 503.
 */
export async function remediationAssign(uuid: string, assignee: string | null, note?: string) {
  const wire: Record<string, unknown> = { assignee };
  if (note !== undefined) wire.note = note;
  return writeJson(
    `/api/assurance/findings/${encodeURIComponent(uuid)}/remediation/assign/`,
    "POST",
    wire,
    mapRemediation,
  );
}

/**
 * The users a finding's remediation work may be assigned to (Phase 2.3), for a
 * picker instead of free-text entry. Admin-only on the control plane and the BFF
 * route — the same guard as {@link remediationAssign}. It returns the same
 * `{ok:true, value} | {ok:false, status, detail}` shape and error mapping as the
 * assign proxy: an EXPECTED backend 4xx (403/404) is passed back with its reason
 * rather than laundered into a 503, while genuine unavailability (5xx, network)
 * throws. The set is active users only, ordered by username — exactly what the
 * assign action will accept, so a picked user is never rejected.
 */
export async function getAssignable(
  uuid: string,
): Promise<
  | { ok: true; value: AssuranceAssignable }
  | { ok: false; status: number; detail: string }
> {
  const response = await call(
    `/api/assurance/findings/${encodeURIComponent(uuid)}/assignable/`,
  );
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return { ok: true, value: mapAssignable(await readObject(response)) };
}

// ============================================================================
// Continuous-assurance loop (SPINE Phases 1–3): claims, drift, decision-support,
// revalidation, retest, invalidation, operational-risk, incident packs,
// connectors. The system of record's continuous-assurance capabilities, mapped
// to camelCase here once, exactly like the reads above. Honest by construction:
// a null ratio/decision stays null (never a fabricated 0), an undeclared
// baseline reads as undeclared (never a clean bill), a resolved remediation is a
// process claim, and nothing reads green-by-default.
// ============================================================================

// ---- Assurance claims register (SPINE) ----

/** A version-bound, falsifiable assurance claim (backend AssuranceClaimSerializer).
 *  Every field is machine-derived or moved through the attributed transition
 *  action; the API never lets a claim be hand-edited into a dishonest state. */
export interface AssuranceClaim {
  uuid: string;
  deploymentUuid: string | null;
  assetUuid: string | null;
  assetName: string | null;
  claimType: string;
  claimTypeLabel: string;
  statement: string;
  fingerprint: string;
  systemFingerprint: string;
  policyVersion: string;
  environment: string;
  environmentLabel: string;
  status: string;
  statusLabel: string;
  evidenceClass: string;
  evidenceClassLabel: string;
  // Null when the backend recorded no confidence (never laundered into 0).
  confidence: number | null;
  vendorAsserted: boolean;
  // The six-state decision the claim reflects, or null when unassessed (never
  // silently read as ready).
  assessment: string | null;
  assessmentLabel: string | null;
  supportingSummary: string;
  contradictingSummary: string;
  invalidationConditions: string[];
  supersededBy: string | null;
  humanOwner: string | null;
  receiptDigest: string;
  isStale: boolean;
  validFrom: string | null;
  validTo: string | null;
  verifiedAt: string | null;
  expiration: string | null;
  firstSeen: string | null;
  lastSeen: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * How the claim stands now (athena-backend #248, `AssuranceClaimSerializer.standing`,
   * assurance/claim_footing.py): current, narrowed, withdrawn or superseded, with why.
   * Carried only where the backend served the field: null when it served null (a read
   * that hands it no standings) or a shape this server cannot read. Never "current".
   */
  standing?: ClaimStanding | null;
  /**
   * Where the evidence behind the claim comes from, in one word, with why (athena-backend
   * assurance/claim_place.py). Carried only where the backend served the field; null when it
   * served a shape this server cannot read.
   */
  comesFrom?: { word: string; because: string | null } | null;
  /** Why a newer one replaced it (assurance/replaced_why.py): null where nothing did, left out where the backend does not say. */
  replacedBecause?: { reasonWords: string; why: string | null } | null;
}

/** One attributed step in a claim's lifecycle (backend ClaimEventSerializer). */
export interface ClaimEvent {
  uuid: string;
  fromStatus: string | null;
  fromStatusLabel: string | null;
  toStatus: string;
  toStatusLabel: string;
  actor: string | null;
  /**
   * Whose step it is (ClaimEventSerializer.get_attribution): kind "machine" (a derive,
   * an invalidation, the evidence audit) or "account", and whether that account was
   * removed since. Carried only where the backend served the field: null when it served
   * a shape this server cannot read. Without it a null actor says nothing of a machine.
   */
  attribution?: { kind: string; accountRemoved: boolean | null } | null;
  note: string;
  createdAt: string | null;
}

/**
 * What a claim transition did: the claim's new status and the event it wrote, and,
 * on a take-down (revoke, contradict), what the backend says of the decision the
 * move took down (Athena-Backend #249): held pending its recompute
 * (`decisionPendingRecompute: true`), the decision it is held at (null where it
 * could not be held) and the backend's sentence. Each field only where the backend
 * served it, so an answer to any other move, or from an older backend, keeps the
 * shape it had.
 */
export interface ClaimTransitionResult {
  status: string;
  statusLabel: string;
  event: ClaimEvent;
  decisionRecomputed?: boolean | null;
  decisionPendingRecompute?: boolean | null;
  decision?: string | null;
  decisionUnrecomputed?: string | null;
}

/** The reconciliation counts a claims recompute returns (SPINE Phase 1). */
export interface ClaimRecomputeCounts {
  created: number;
  updated: number;
  superseded: number;
  stale: number;
}

function claim(raw: Record<string, unknown>): AssuranceClaim {
  return {
    uuid: str(raw.uuid),
    deploymentUuid: strOrNull(raw.deployment_uuid),
    assetUuid: strOrNull(raw.asset_uuid),
    assetName: strOrNull(raw.asset_name),
    claimType: str(raw.claim_type),
    claimTypeLabel: str(raw.claim_type_label),
    statement: str(raw.statement),
    fingerprint: str(raw.fingerprint),
    systemFingerprint: str(raw.system_fingerprint),
    policyVersion: str(raw.policy_version),
    environment: str(raw.environment),
    environmentLabel: str(raw.environment_label),
    status: str(raw.status),
    statusLabel: str(raw.status_label),
    evidenceClass: str(raw.evidence_class),
    evidenceClassLabel: str(raw.evidence_class_label),
    confidence: numOrNull(raw.confidence),
    vendorAsserted: bool(raw.vendor_asserted),
    assessment: strOrNull(raw.assessment),
    assessmentLabel: strOrNull(raw.assessment_label),
    supportingSummary: str(raw.supporting_summary),
    contradictingSummary: str(raw.contradicting_summary),
    invalidationConditions: strList(raw.invalidation_conditions),
    supersededBy: strOrNull(raw.superseded_by),
    humanOwner: strOrNull(raw.human_owner),
    receiptDigest: str(raw.receipt_digest),
    isStale: bool(raw.is_stale),
    validFrom: strOrNull(raw.valid_from),
    validTo: strOrNull(raw.valid_to),
    verifiedAt: strOrNull(raw.verified_at),
    expiration: strOrNull(raw.expiration),
    firstSeen: strOrNull(raw.first_seen),
    lastSeen: strOrNull(raw.last_seen),
    createdAt: strOrNull(raw.created_at),
    updatedAt: strOrNull(raw.updated_at),
    ...(Object.hasOwn(raw, "standing") ? { standing: claimStanding(raw.standing) } : {}),
    ...(Object.hasOwn(raw, "comes_from") ? { comesFrom: claimPlace(raw.comes_from) } : {}),
    ...(Object.hasOwn(raw, "replaced_because") ? { replacedBecause: replacedBecause(raw.replaced_because) } : {}),
  };
}

function replacedBecause(raw: unknown): { reasonWords: string; why: string | null } | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { reason_words: words, why } = raw as Record<string, unknown>;
  return { reasonWords: strOrNull(words) ?? "why was not said", why: strOrNull(why) };
}

/** Where a claim's evidence comes from, as served; null for a shape that has no word. */
function claimPlace(raw: unknown): AssuranceClaim["comesFrom"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { word, because } = raw as Record<string, unknown>;
  return typeof word === "string" && word !== "" ? { word, because: strOrNull(because) } : null;
}

/** A claim's standing as served, every word as it is; null when not served as an object. */
function claimStanding(raw: unknown): ClaimStanding | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const unreadable: UnreadableRows = {};
  return {
    standing: strOrNull(r.standing),
    reasons: textsOf(r.reasons, unreadable, "reasons"),
    // null (not served, or not a list) is not "holds for nothing": a withdrawn claim's [] is.
    narrowedTo: Array.isArray(r.narrowed_to) ? textsOf(r.narrowed_to, unreadable, "narrowedTo") : null,
    restsOn: textsOf(r.rests_on, unreadable, "restsOn"),
    ...withUnreadable(unreadable),
  };
}

function claimEventAttribution(raw: unknown): ClaimEvent["attribution"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { kind, account_removed: removed } = raw as Record<string, unknown>;
  if (typeof kind !== "string" || kind === "") return null;
  return { kind, accountRemoved: typeof removed === "boolean" ? removed : null };
}

function claimEvent(raw: Record<string, unknown>): ClaimEvent {
  return {
    uuid: str(raw.uuid),
    fromStatus: strOrNull(raw.from_status),
    fromStatusLabel: strOrNull(raw.from_status_label),
    toStatus: str(raw.to_status),
    toStatusLabel: str(raw.to_status_label),
    actor: strOrNull(raw.actor),
    ...(raw.attribution === undefined ? {} : { attribution: claimEventAttribution(raw.attribution) }),
    note: str(raw.note),
    createdAt: strOrNull(raw.created_at),
  };
}

/**
 * The assurance claims register (SPINE), scoped like findings on the backend. A
 * read (open); a non-ok answer is genuine unavailability like the other reads.
 * DRF-paginated, so every page is followed. Filters ride along.
 */
export async function listClaims(
  opts: { deployment?: string; claimType?: string; status?: string; all?: string } = {},
): Promise<ListRead<AssuranceClaim>> {
  const query = queryString({
    deployment: opts.deployment,
    claim_type: opts.claimType,
    status: opts.status,
    all: opts.all,
  });
  return pagedList(`/api/assurance/claims/${query}`, "claims", claim);
}

/**
 * One claim's attributed lifecycle history (SPINE). A read (open); a non-ok
 * answer is genuine unavailability like the other reads.
 */
export async function claimEvents(uuid: string): Promise<ListRead<ClaimEvent>> {
  const response = await call(`/api/assurance/claims/${encodeURIComponent(uuid)}/events/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const payload = await jsonOf(response);
  return listRead(listServed(payload), "events", claimEvent);
}

/**
 * What a move's answer says of the decision, each field only where served: a value
 * served in a shape that is not its own reads null, never false or a decision.
 */
function decisionAfterMove(raw: Record<string, unknown>): Partial<ClaimTransitionResult> {
  const out: Partial<ClaimTransitionResult> = {};
  if (Object.hasOwn(raw, "decision_recomputed")) out.decisionRecomputed = boolOrNull(raw.decision_recomputed);
  if (Object.hasOwn(raw, "decision_pending_recompute")) out.decisionPendingRecompute = boolOrNull(raw.decision_pending_recompute);
  if (Object.hasOwn(raw, "decision")) out.decision = strOrNull(raw.decision);
  if (Object.hasOwn(raw, "decision_unrecomputed")) out.decisionUnrecomputed = strOrNull(raw.decision_unrecomputed);
  return out;
}

/** The claim moves that take a claim down: the backend's stops (safety/stops.py `_TAKE_DOWN`). */
const CLAIM_TAKE_DOWN = new Set(["revoked", "contradicted"]);

/**
 * Move a claim along its lifecycle (SPINE). Admin-only on the control plane; the
 * BFF route gates it too. The backend refuses an unknown status, an illegal jump,
 * or a verify without verified evidence with a 400, passed back with its reason
 * rather than laundered into a 503.
 */
export async function transitionClaim(uuid: string, toStatus: string, note?: string) {
  const wire: Record<string, unknown> = { to_status: toStatus };
  if (note !== undefined) wire.note = note;
  return writeJson(
    `/api/assurance/claims/${encodeURIComponent(uuid)}/transition/`,
    "POST",
    wire,
    (raw): ClaimTransitionResult => ({
      status: str(raw.status),
      statusLabel: str(raw.status_label),
      event: claimEvent(objOf(raw.event)),
      ...decisionAfterMove(raw),
    }),
    // Taking a claim down is a stop (athena-backend safety/stops.py `_revoke_or_contradict`); any other move is not.
    { stop: CLAIM_TAKE_DOWN.has(toStatus) },
  );
}

/**
 * A deployment's CURRENT assurance claims (SPINE Phase 1): only the current
 * version of each claim. A read (open); a non-ok answer is genuine unavailability.
 */
export async function deploymentClaims(uuid: string): Promise<ListRead<AssuranceClaim>> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/assurance-claims/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const payload = await jsonOf(response);
  return listRead(listServed(payload), "claims", claim);
}

/**
 * Re-derive a deployment's assurance claims from its current state (SPINE Phase
 * 1). Admin-only on the control plane; the BFF route gates it too. Returns the
 * reconciliation counts. A backend refusal is passed back with its reason.
 */
export async function recomputeClaims(uuid: string) {
  return writeJson(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/recompute-claims/`,
    "POST",
    {},
    (raw): ClaimRecomputeCounts => ({
      created: num(raw.created, 0),
      updated: num(raw.updated, 0),
      superseded: num(raw.superseded, 0),
      stale: num(raw.stale, 0),
    }),
  );
}

// ---- BOM drift + declared architecture (SPINE Stage 3) ----

export interface BomDriftUndeclared {
  assetUuid: string;
  kind: string;
  kindLabel: string;
  name: string;
  identifier: string;
  providerName: string | null;
  severity: string;
}
export interface BomDriftMissing {
  declaredUuid: string;
  kind: string;
  kindLabel: string;
  name: string;
  identifier: string;
  providerName: string | null;
}
/** Declared-vs-observed AI-BOM drift (SPINE Stage 3). `hasDeclared` is false when
 *  no declaration exists — there is then no drift to compute, and that is NOT a
 *  pass (it reads as an explicit gap, never a clean bill of materials). */
export interface BomDrift {
  deploymentUuid: string;
  hasDeclared: boolean;
  driftDetected: boolean;
  summary: {
    declaredCount: number;
    observedCount: number;
    matched: number;
    undeclared: number;
    undeclaredProviders: number;
    missing: number;
  };
  undeclared: BomDriftUndeclared[];
  undeclaredProviders: string[];
  missing: BomDriftMissing[];
  note: string;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}
/** The counts a record-bom-drift write returns (SPINE Stage 3). */
export interface BomDriftRecordCounts {
  created: number;
  updated: number;
  reopened: number;
  resolved: number;
  driftDetected: boolean;
}

function mapBomDrift(raw: Record<string, unknown>): BomDrift {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    deploymentUuid: str(raw.deployment_uuid),
    hasDeclared: bool(raw.has_declared),
    driftDetected: bool(raw.drift_detected),
    summary: {
      declaredCount: num(summary.declared_count, 0),
      observedCount: num(summary.observed_count, 0),
      matched: num(summary.matched, 0),
      undeclared: num(summary.undeclared, 0),
      undeclaredProviders: num(summary.undeclared_providers, 0),
      missing: num(summary.missing, 0),
    },
    undeclared: rowsOf(raw.undeclared, unreadable, "undeclared").map((c) => ({
      assetUuid: str(c.asset_uuid),
      kind: str(c.kind),
      kindLabel: str(c.kind_label),
      name: str(c.name),
      identifier: str(c.identifier),
      providerName: strOrNull(c.provider_name),
      severity: str(c.severity),
    })),
    undeclaredProviders: strList(raw.undeclared_providers),
    missing: rowsOf(raw.missing, unreadable, "missing").map((c) => ({
      declaredUuid: str(c.declared_uuid),
      kind: str(c.kind),
      kindLabel: str(c.kind_label),
      name: str(c.name),
      identifier: str(c.identifier),
      providerName: strOrNull(c.provider_name),
    })),
    note: str(raw.note),
    ...withUnreadable(unreadable),
  };
}

/** One component the customer declares (backend DeclaredComponentSerializer). */
export interface DeclaredComponent {
  uuid: string;
  kind: string;
  kindLabel: string;
  name: string;
  identifier: string;
  providerName: string;
  note: string;
}
/** The declared architecture plus its live drift (SPINE Stage 3). */
export interface DeclaredArchitecture {
  declared: DeclaredComponent[];
  drift: BomDrift;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}
/** One component in the PUT body that replaces the declared set. */
export interface DeclaredComponentInput {
  kind: string;
  name: string;
  identifier?: string;
  providerName?: string;
  note?: string;
}

function declaredComponent(raw: Record<string, unknown>): DeclaredComponent {
  return {
    uuid: str(raw.uuid),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    name: str(raw.name),
    identifier: str(raw.identifier),
    providerName: str(raw.provider_name),
    note: str(raw.note),
  };
}

function mapDeclaredArchitecture(raw: Record<string, unknown>): DeclaredArchitecture {
  const unreadable: UnreadableRows = {};
  return {
    declared: rowsOf(raw.declared, unreadable, "declared").map(declaredComponent),
    drift: mapBomDrift(objOf(raw.drift)),
    ...withUnreadable(unreadable),
  };
}

/** One check the engine can run, and what became of it on the latest scan. */
export interface CoverageCheck {
  check: string;
  team: string;
  /** `performed` | `degraded` | `not_performed` | `unmeasured`. Carried through
   * verbatim: an unrecognised state must reach the reader as itself, never be
   * folded into one of the four this client happens to know. */
  state: string;
  /** Why it did not run, when it did not. Null for a check that ran. */
  reason: string | null;
  /** The sentence a human reads. A state with no detail is the thing the
   * manifest replaced, so it is surfaced as null rather than as "". */
  detail: string | null;
  probesAttempted: number | null;
  probesFailed: number | null;
}

/**
 * The check axis of the coverage manifest: which questions the latest scan asked.
 *
 * `reported: false` is the load-bearing value and the reason `complete` is
 * nullable. It means no engine said which checks it ran — which is distinct in
 * both directions from "every check ran", and rendering the two the same way is
 * the failure the whole manifest exists to prevent. When it is false every count
 * is null, so a template cannot accidentally print a reassuring zero.
 */
export interface CoverageChecks {
  reported: boolean;
  complete: boolean | null;
  total: number | null;
  performed: number | null;
  notPerformed: CoverageCheck[];
  degraded: CoverageCheck[];
  unmeasured: CoverageCheck[];
  /** Declared gaps in checks that DID run, keyed by check name. */
  limitations: Record<string, string[]>;
  /** What limited the scan as a whole rather than any one check. */
  notes: string[];
  reportedAt: string | null;
  summary: string;
}

/** A component named in one of the coverage manifest's gap lists. */
export interface CoverageEntity {
  assetUuid: string | null;
  declaredUuid: string | null;
  kind: string;
  kindLabel: string;
  name: string;
  identifier: string;
  classification: string | null;
  assessedAt: string | null;
  assessedBy: string | null;
}

/**
 * The Coverage Manifest — what was assessed and what was not, on both axes.
 *
 * Breadth over the inventory (expected / observed / assessed) and depth over the
 * question set (`checks`). Neither implies the other: an engine can assess every
 * declared component while never running whole checks against them, and the asset
 * counts cannot show that.
 *
 * `verdict` is `complete` | `incomplete` | `undeclared`, and `undeclared` is its
 * own answer rather than a weak `complete` — with no declared architecture there
 * is nothing to be short of. The check axis is the exception that can still make
 * the verdict `incomplete`, because the engine brings its own baseline.
 */
export interface CoverageManifest {
  expected: number;
  observed: number;
  assessed: number;
  verdict: string;
  complete: boolean;
  /** The gap that holds a decision, as distinct from one merely reported. */
  criticalGap: boolean;
  hasDeclaredBaseline: boolean;
  checks: CoverageChecks;
  neverObserved: CoverageEntity[];
  declaredButUnassessed: CoverageEntity[];
  highRiskUnassessed: CoverageEntity[];
  unassessed: CoverageEntity[];
  summary: string;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function coverageCheck(raw: Record<string, unknown>): CoverageCheck {
  return {
    check: str(raw.check),
    team: str(raw.team),
    state: str(raw.state),
    reason: strOrNull(raw.reason),
    detail: strOrNull(raw.detail),
    probesAttempted: numOrNull(raw.probes_attempted),
    probesFailed: numOrNull(raw.probes_failed),
  };
}

function checkList(raw: unknown, unreadable: UnreadableRows, list: string): CoverageCheck[] {
  return rowsOf(raw, unreadable, list).map((r) => coverageCheck(r));
}

function coverageEntity(raw: Record<string, unknown>): CoverageEntity {
  return {
    assetUuid: strOrNull(raw.asset_uuid),
    declaredUuid: strOrNull(raw.declared_uuid),
    kind: str(raw.kind),
    kindLabel: str(raw.kind_label),
    name: str(raw.name),
    identifier: str(raw.identifier),
    classification: strOrNull(raw.classification),
    assessedAt: strOrNull(raw.assessed_at),
    assessedBy: strOrNull(raw.assessed_by),
  };
}

function entityList(raw: unknown, unreadable: UnreadableRows, list: string): CoverageEntity[] {
  return rowsOf(raw, unreadable, list).map((r) => coverageEntity(r));
}

function mapCoverageChecks(raw: Record<string, unknown>, unreadable: UnreadableRows): CoverageChecks {
  const reported = bool(raw.reported);
  return {
    reported,
    // Null, not false, when nothing was reported -- and forced null here rather
    // than trusted, so a backend that ever sent `complete: false` alongside
    // `reported: false` still reaches the reader as "did not say".
    complete: reported ? (typeof raw.complete === "boolean" ? raw.complete : null) : null,
    total: reported ? numOrNull(raw.total) : null,
    performed: reported ? numOrNull(raw.performed) : null,
    notPerformed: checkList(raw.not_performed, unreadable, "checks.notPerformed"),
    degraded: checkList(raw.degraded, unreadable, "checks.degraded"),
    unmeasured: checkList(raw.unmeasured, unreadable, "checks.unmeasured"),
    limitations: strListRecord(raw.limitations),
    notes: strList(raw.notes),
    reportedAt: strOrNull(raw.reported_at),
    summary: str(raw.summary),
  };
}

function mapCoverageManifest(raw: Record<string, unknown>): CoverageManifest {
  const unreadable: UnreadableRows = {};
  return {
    expected: num(raw.expected, 0),
    observed: num(raw.observed, 0),
    assessed: num(raw.assessed, 0),
    verdict: str(raw.verdict),
    complete: bool(raw.complete),
    criticalGap: bool(raw.critical_gap),
    hasDeclaredBaseline: bool(raw.has_declared_baseline),
    checks: mapCoverageChecks(objOf(raw.checks), unreadable),
    neverObserved: entityList(raw.never_observed, unreadable, "neverObserved"),
    declaredButUnassessed: entityList(raw.declared_but_unassessed, unreadable, "declaredButUnassessed"),
    highRiskUnassessed: entityList(raw.high_risk_unassessed, unreadable, "highRiskUnassessed"),
    unassessed: entityList(raw.unassessed, unreadable, "unassessed"),
    summary: str(raw.summary),
    ...withUnreadable(unreadable),
  };
}

/**
 * A deployment's Coverage Manifest: what was assessed, what was not, and which
 * checks the latest scan actually ran. A read (open); a non-ok answer is genuine
 * unavailability.
 *
 * Nothing here infers coverage. An absent check axis is surfaced as
 * `reported: false`, never as a complete one.
 */
export async function coverageManifest(uuid: string): Promise<CoverageManifest> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/coverage-manifest/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapCoverageManifest(await readObject(response));
}

/**
 * A deployment's declared-vs-observed AI-BOM drift (SPINE Stage 3). A read (open);
 * a non-ok answer is genuine unavailability. Without a declared baseline there is
 * no drift to compute, and that is surfaced (hasDeclared:false), never a pass.
 */
export async function bomDrift(uuid: string): Promise<BomDrift> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/bom-drift/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapBomDrift(await readObject(response));
}

/**
 * Turn a deployment's current BOM drift into managed findings (SPINE Stage 3).
 * Admin-only on the control plane; the BFF route gates it too. Idempotent and
 * non-destructive. Returns the reconciliation counts. Backend refusals pass back.
 */
export async function recordBomDrift(uuid: string) {
  return writeJson(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/record-bom-drift/`,
    "POST",
    {},
    (raw): BomDriftRecordCounts => ({
      created: num(raw.created, 0),
      updated: num(raw.updated, 0),
      reopened: num(raw.reopened, 0),
      resolved: num(raw.resolved, 0),
      driftDetected: bool(raw.drift_detected),
    }),
  );
}

/**
 * A deployment's declared architecture plus its live drift (SPINE Stage 3). A
 * read (open); a non-ok answer is genuine unavailability.
 */
export async function declaredArchitecture(uuid: string): Promise<DeclaredArchitecture> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/declared-architecture/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapDeclaredArchitecture(await readObject(response));
}

/**
 * Replace a deployment's declared architecture (SPINE Stage 3). A PUT: admin-only
 * on the control plane, gated again on the BFF route. The response is the fresh
 * declaration and drift. A backend refusal (a validation error) is passed back
 * with its reason rather than laundered into a 503.
 */
export async function setDeclaredArchitecture(
  uuid: string,
  components: DeclaredComponentInput[],
): Promise<
  | { ok: true; value: DeclaredArchitecture }
  | { ok: false; status: number; detail: string }
> {
  const wire = {
    components: components.map((c) => {
      const row: Record<string, unknown> = { kind: c.kind, name: c.name };
      if (c.identifier !== undefined) row.identifier = c.identifier;
      if (c.providerName !== undefined) row.provider_name = c.providerName;
      if (c.note !== undefined) row.note = c.note;
      return row;
    }),
  };
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/declared-architecture/`,
    { method: "PUT", body: JSON.stringify(wire) },
  );
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return { ok: true, value: mapDeclaredArchitecture(await readObject(response)) };
}

// ---- Decision support + revalidation plan (SPINE Stage 1C / 1D) ----

/** The minimal identity of a claim in a decision-support / revalidation view. */
export interface ClaimBrief {
  uuid: string;
  claimType: string;
  status: string;
  statement: string;
  /**
   * The claim's standing where the backend marked it (athena-backend #248: a supporting
   * claim that holds only narrowed is served `"standing": "narrowed"`; since #250 a
   * contradicted, stale or unknown claim is served withdrawn, narrowed or superseded
   * where it does not stand plain current); absent where it marked none.
   */
  standing?: string;
}
/** A deployment's six-state decision WITH why (SPINE Stage 1C). */
export interface DecisionSupport {
  // Null when unassessed (never silently read as ready).
  decision: string | null;
  decisionLabel: string | null;
  /**
   * The monotonic revision the whole answer was read at (athena-backend
   * decision_support `revision`); null when the backend served none. The
   * transitions that led to it are the decision-history read's (decisionHistory).
   */
  revision: number | null;
  // The finding-based signal before the claim cap; null when paused/unassessed.
  fromFindings: string | null;
  // The cap current claims impose, or null when no claim holds the decision back.
  claimCap: string | null;
  /**
   * The cap an incomplete audit imposes (always "audit_incomplete" when set), or
   * null when none: no critical-path gap, no check a scan fell short of -- or no
   * declared baseline to measure one against, which is not a judgment that
   * coverage is complete (athena-backend assurance/coverage.py). Nulled under the
   * failsafe pause.
   */
  coverageCap: string | null;
  /** The cap the risks a person accepted impose, or null when none does. Nulled under the pause. */
  acceptedRiskCap: string | null;
  /** The pinned assurance-policy version the decision is made under; null when not served. */
  policyVersion: string | null;
  /**
   * The approved-workflow chains' composition, as the backend publishes it beside
   * the decision; null when the answer carried none. Its signal is nulled under
   * the pause; its census never is.
   */
  composition: WorkflowComposition | null;
  paused: boolean;
  claims: {
    hasClaims: boolean;
    retestPending: boolean;
    contradicted: ClaimBrief[];
    stale: ClaimBrief[];
    unknown: ClaimBrief[];
    supporting: ClaimBrief[];
    /** Approvals and claims bound to a tool contract that has since moved. */
    supersededToolContracts: SupersededToolContract[];
    /** Authority chains in force whose hops the record contradicts, and those with a hop nothing proves. */
    authorityChainsBroken: ChainBrief[];
    authorityChainsUnproven: ChainBrief[];
    /** Consequential effects no chain in force names, and approved tools whose effect class is unknown. */
    authorityChainsMissing: ConsequentialEffect[];
    effectClassesUnknown: ConsequentialEffect[];
    /** How many rows of each list above could not be read (rowsOf); absent when every row was read. */
    unreadable?: UnreadableRows;
    /**
     * How many current claim versions the backend left out of the decision's figures as
     * withdrawn (athena-backend #248, served only where there are any). Absent when not
     * served; null when served as something that is not a count.
     */
    withdrawnNotCounted?: number | null;
  };
  note: string;
  /** What Achilles got through and is not closed: beside the decision, and no part of it. Absent where this backend does not say. */
  gotThroughElsewhere?: GotThroughElsewhere;
  /** The agreement the system is tested under, in the backend's own lines: no part of the decision. Absent where this backend does not say. */
  testedUnder?: TestedUnder;
}
/** `known` false: it could not be read, and no agreement is to be assumed. A line that is no text makes it not known. */
export interface TestedUnder { known: boolean; lines: string[]; warning: string | null }
function testedUnder(value: unknown): TestedUnder {
  const raw = objOf(value), lines = strList(raw.lines);
  return { known: raw.known === true && lines.length > 0 && Array.isArray(raw.lines) && lines.length === raw.lines.length, lines, warning: strOrNull(raw.warning) };
}
/** One weak spot that Achilles got through and that is not closed on both sides (athena-backend assurance/handovers/beside.py). */
export interface GotThrough {
  handover: string;
  system: string | null;
  severity: string | null;
  says: string | null;
  state: string | null;
  gotThroughAt: string | null;
}
export interface GotThroughElsewhere {
  /** false: not known, and never "none". `count` is then at least so many, or null. */
  known: boolean;
  why: string | null;
  count: number | null;
  threads: GotThrough[];
}
/** Known only where the answer says so and holds together: a count, and every row of it that is served readable. */
function gotThroughElsewhere(value: unknown): GotThroughElsewhere {
  const raw = objOf(value), unreadable: UnreadableRows = {};
  const threads = rowsOf(raw.threads, unreadable, "threads").map((one) => ({
    handover: str(one.handover), system: strOrNull(one.system), severity: strOrNull(one.severity), says: strOrNull(one.says), state: strOrNull(one.state), gotThroughAt: strOrNull(one.got_through_at),
  }));
  const count = countOrNull(raw.count), whole = raw.known === true && count !== null && count >= threads.length && Object.keys(unreadable).length === 0;
  return { known: whole, why: strOrNull(raw.why) ?? (whole ? null : "the answer could not be read whole"), count: count ?? (threads.length > 0 ? threads.length : null), threads };
}

function claimBrief(raw: Record<string, unknown>): ClaimBrief {
  return {
    uuid: str(raw.uuid),
    claimType: str(raw.claim_type),
    status: str(raw.status),
    statement: str(raw.statement),
    ...(typeof raw.standing === "string" ? { standing: raw.standing } : {}),
  };
}
/** A count as served: a whole number, at least 0; null for anything else. */
const countOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
/**
 * A list of claims as served. A row that is not a record is counted in
 * `unreadable[list]` (rowsOf), never read: one bad row used to fail the whole
 * decision-support read (a null row threw), and a number row drew a blank claim.
 */
function claimBriefs(raw: unknown, unreadable: UnreadableRows, list: string): ClaimBrief[] {
  return rowsOf(raw, unreadable, list).map(claimBrief);
}

function mapDecisionSupport(raw: Record<string, unknown>): DecisionSupport {
  const claims = objOf(raw.claims);
  const unreadable: UnreadableRows = {};
  return {
    decision: strOrNull(raw.decision),
    decisionLabel: strOrNull(raw.decision_label),
    revision: numOrNull(raw.revision),
    fromFindings: strOrNull(raw.from_findings),
    claimCap: strOrNull(raw.claim_cap),
    coverageCap: strOrNull(raw.coverage_cap),
    acceptedRiskCap: strOrNull(raw.accepted_risk_cap),
    policyVersion: strOrNull(raw.policy_version),
    composition: workflowComposition(raw.composition),
    paused: bool(raw.paused),
    claims: {
      hasClaims: bool(claims.has_claims),
      retestPending: bool(claims.retest_pending),
      contradicted: claimBriefs(claims.contradicted, unreadable, "contradicted"),
      stale: claimBriefs(claims.stale, unreadable, "stale"),
      unknown: claimBriefs(claims.unknown, unreadable, "unknown"),
      supporting: claimBriefs(claims.supporting, unreadable, "supporting"),
      supersededToolContracts: rowsOf(claims.superseded_tool_contracts, unreadable, "supersededToolContracts").map(supersededToolContract),
      authorityChainsBroken: rowsOf(claims.authority_chains_broken, unreadable, "authorityChainsBroken").map(chainBrief),
      authorityChainsUnproven: rowsOf(claims.authority_chains_unproven, unreadable, "authorityChainsUnproven").map(chainBrief),
      authorityChainsMissing: rowsOf(claims.authority_chains_missing, unreadable, "authorityChainsMissing").map(consequentialEffect),
      effectClassesUnknown: rowsOf(claims.effect_classes_unknown, unreadable, "effectClassesUnknown").map(consequentialEffect),
      ...withUnreadable(unreadable),
      // Only where served: a decision with no withdrawn claim publishes what it always did.
      ...(Object.hasOwn(claims, "withdrawn_not_counted") ? { withdrawnNotCounted: countOrNull(claims.withdrawn_not_counted) } : {}),
    },
    note: str(raw.note),
    // Only where served: an older backend says nothing of it, and the page says that.
    ...(Object.hasOwn(raw, "got_through_elsewhere") ? { gotThroughElsewhere: gotThroughElsewhere(raw.got_through_elsewhere) } : {}),
    ...(Object.hasOwn(raw, "tested_under") ? { testedUnder: testedUnder(raw.tested_under) } : {}),
  };
}

/**
 * A deployment's six-state decision with its supporting rationale (SPINE Stage
 * 1C). A read (open); a non-ok answer is genuine unavailability. A READY decision
 * stands only while its supporting claims stay current — a contradicted claim
 * holds it at 'needs remediation', a stale/unknown claim or open retest at 'needs
 * more evidence'; an unassessed deployment reads null, never ready.
 */
export async function decisionSupport(uuid: string): Promise<DecisionSupport> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/decision-support/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapDecisionSupport(await readObject(response));
}

/** The revalidation work for one drifted/stale/contradicted claim (SPINE 1D). */
export interface RevalidationWork {
  claimUuid: string;
  claimType: string;
  statement: string;
  status: string;
  reason: string;
  retestRequirementUuid: string | null;
  athenaReassessments: string[];
  achillesCapabilities: string[];
}
export interface RevalidationUnknown {
  claimUuid: string;
  claimType: string;
  statement: string;
  status: string;
}
export interface RevalidationCurrent {
  claimUuid: string;
  claimType: string;
  status: string;
}
/** The minimal revalidation plan (SPINE Stage 1D): what must re-run because of a
 *  change, not "run the whole assessment again". */
export interface RevalidationPlan {
  deploymentUuid: string;
  systemFingerprint: string;
  summary: {
    required: number;
    stillCurrent: number;
    outstandingUnknowns: number;
    /**
     * Claim versions supported or verified on their rows that the plan leaves out of
     * still current as withdrawn (athena-backend #250 assurance/revalidation.py, served
     * only where there are any). Absent when not served; null when served as something
     * that is not a count.
     */
    withdrawnNotCounted?: number | null;
  };
  recomputeAction: string;
  required: RevalidationWork[];
  outstandingUnknowns: RevalidationUnknown[];
  stillCurrent: RevalidationCurrent[];
  note: string;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function mapRevalidationPlan(raw: Record<string, unknown>): RevalidationPlan {
  const unreadable: UnreadableRows = {};
  const summary = objOf(raw.summary);
  return {
    deploymentUuid: str(raw.deployment_uuid),
    systemFingerprint: str(raw.system_fingerprint),
    summary: {
      required: num(summary.required, 0),
      stillCurrent: num(summary.still_current, 0),
      outstandingUnknowns: num(summary.outstanding_unknowns, 0),
      // Only where served: a plan with none publishes what it always did.
      ...(Object.hasOwn(summary, "withdrawn_not_counted") ? { withdrawnNotCounted: countOrNull(summary.withdrawn_not_counted) } : {}),
    },
    recomputeAction: str(raw.recompute_action),
    required: rowsOf(raw.required, unreadable, "required").map((w) => ({
      claimUuid: str(w.claim_uuid),
      claimType: str(w.claim_type),
      statement: str(w.statement),
      status: str(w.status),
      reason: str(w.reason),
      retestRequirementUuid: strOrNull(w.retest_requirement_uuid),
      athenaReassessments: strList(w.athena_reassessments),
      achillesCapabilities: strList(w.achilles_capabilities),
    })),
    outstandingUnknowns: rowsOf(raw.outstanding_unknowns, unreadable, "outstandingUnknowns").map((w) => ({
      claimUuid: str(w.claim_uuid),
      claimType: str(w.claim_type),
      statement: str(w.statement),
      status: str(w.status),
    })),
    stillCurrent: rowsOf(raw.still_current, unreadable, "stillCurrent").map((w) => ({
      claimUuid: str(w.claim_uuid),
      claimType: str(w.claim_type),
      status: str(w.status),
    })),
    note: str(raw.note),
    ...withUnreadable(unreadable),
  };
}

/**
 * A deployment's minimal revalidation plan (SPINE Stage 1D). A read (open); a
 * non-ok answer is genuine unavailability. It names exactly what a change
 * invalidated and must re-run, and everything that stays current and need not be.
 */
export async function revalidationPlan(uuid: string): Promise<RevalidationPlan> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/revalidation-plan/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapRevalidationPlan(await readObject(response));
}

/** The counts a check-invalidations write returns (SPINE Phase 2). */
export interface InvalidationCounts {
  invalidated: number;
  retestsOpened: number;
  retestsResolved: number;
}

/**
 * Run the invalidation engine over a deployment (SPINE Phase 2). Admin-only on
 * the control plane; the BFF route gates it too. Idempotent and transactional —
 * a re-run opens no duplicate obligation. Returns the counts. Backend refusals
 * pass back with their reason.
 */
export async function checkInvalidations(uuid: string) {
  return writeJson(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/check-invalidations/`,
    "POST",
    {},
    (raw): InvalidationCounts => ({
      invalidated: num(raw.invalidated, 0),
      retestsOpened: num(raw.retests_opened, 0),
      retestsResolved: num(raw.retests_resolved, 0),
    }),
  );
}

// ---- Retest requirements (SPINE Phase 2) ----

/** An open/closed retest obligation on a claim (backend RetestRequirementSerializer). */
export interface RetestRequirement {
  uuid: string;
  deploymentUuid: string | null;
  claimUuid: string | null;
  claimType: string;
  claimTypeLabel: string;
  resolvingClaimUuid: string | null;
  reason: string;
  triggeringSystemFingerprint: string;
  actor: string | null;
  isOpen: boolean;
  openedAt: string | null;
  resolvedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

function retestRequirement(raw: Record<string, unknown>): RetestRequirement {
  return {
    uuid: str(raw.uuid),
    deploymentUuid: strOrNull(raw.deployment_uuid),
    claimUuid: strOrNull(raw.claim_uuid),
    claimType: str(raw.claim_type),
    claimTypeLabel: str(raw.claim_type_label),
    resolvingClaimUuid: strOrNull(raw.resolving_claim_uuid),
    reason: str(raw.reason),
    triggeringSystemFingerprint: str(raw.triggering_system_fingerprint),
    actor: strOrNull(raw.actor),
    isOpen: bool(raw.is_open),
    openedAt: strOrNull(raw.opened_at),
    resolvedAt: strOrNull(raw.resolved_at),
    createdAt: strOrNull(raw.created_at),
    updatedAt: strOrNull(raw.updated_at),
  };
}

/**
 * The retest-obligation register (SPINE Phase 2), scoped like claims on the
 * backend. A read (open); a non-ok answer is genuine unavailability. DRF-
 * paginated, so every page is followed. Defaults to open; `all=true` includes
 * resolved history, `status=open|resolved` asks explicitly.
 */
export async function listRetestRequirements(
  opts: { deployment?: string; claim?: string; status?: string; all?: string } = {},
): Promise<ListRead<RetestRequirement>> {
  const query = queryString({
    deployment: opts.deployment,
    claim: opts.claim,
    status: opts.status,
    all: opts.all,
  });
  return pagedList(`/api/assurance/retest-requirements/${query}`, "retestRequirements", retestRequirement);
}

/**
 * A deployment's retest obligations (SPINE Phase 2). A read (open); a non-ok
 * answer is genuine unavailability. Defaults to open; `all=true` includes the
 * resolved history.
 *
 * The backend's action (`DeploymentViewSet.retest_requirements`) answers one
 * unpaginated list. The claims panel reads "no retest due" from a claim's absence
 * here, so the list is read whole: a paginated answer is followed to its end, and
 * one that is not a list, turns from pages into a bare list, sends a page with no
 * `next`, holds other than the rows its first page counts, or does not end, is
 * unavailability rather than the rows that arrived. It used to take a first page's
 * `results` and read anything else as no obligations at all.
 */
export async function deploymentRetestRequirements(
  uuid: string,
  all = false,
): Promise<RetestRequirement[]> {
  const query = all ? "?all=true" : "";
  const path = `/api/assurance/deployments/${encodeURIComponent(uuid)}/retest-requirements/${query}`;
  return (await pagedRows(path, { whole: true })).map(retestRequirement);
}

// ---- Operational-risk register (Phase 3.9) ----

/** One cited signal behind an operational-risk class (asset / provider / finding).
 *  Heterogeneous by source; the common fields are carried and the source-specific
 *  ones ride along when present, never invented. */
export interface OperationalRiskSignal {
  source: string;
  reference: string;
  detail: string;
  assetName?: string;
  providerName?: string;
  findingType?: string;
  title?: string;
  severity?: string;
  kind?: string;
  kindLabel?: string;
  classification?: string;
  classificationLabel?: string;
  managed?: boolean;
}
/** One operational-risk class, honest: a real ordinal `risk` band ONLY with a
 *  basis, else `null` (unmapped) — never a fabricated 0. */
export interface OperationalRiskClass {
  key: string;
  label: string;
  concern: string;
  concernLabel: string;
  question: string;
  status: string;
  observed: boolean;
  risk: string | null;
  basis: string[];
  activeFindingCount: number;
  signals: OperationalRiskSignal[];
  runtimeSignal: string;
  notes: string[];
}
export interface OperationalRisk {
  system: { name: string; uuid: string; environment: string; environmentLabel: string };
  classes: OperationalRiskClass[];
  summary: {
    totalClasses: number;
    observedClasses: number;
    unmappedClasses: number;
    high: number;
    elevated: number;
    moderate: number;
    // Worst OBSERVED band; null (not 0) when nothing is observed.
    worstRisk: string | null;
    unmapped: string[];
  };
  overall: { status: string; risk: string | null; unmappedClasses: number; note: string };
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function operationalRiskSignal(raw: Record<string, unknown>): OperationalRiskSignal {
  const out: OperationalRiskSignal = {
    source: str(raw.source),
    reference: str(raw.reference),
    detail: str(raw.detail),
  };
  if (typeof raw.asset_name === "string") out.assetName = raw.asset_name;
  if (typeof raw.provider_name === "string") out.providerName = raw.provider_name;
  if (typeof raw.finding_type === "string") out.findingType = raw.finding_type;
  if (typeof raw.title === "string") out.title = raw.title;
  if (typeof raw.severity === "string") out.severity = raw.severity;
  if (typeof raw.kind === "string") out.kind = raw.kind;
  if (typeof raw.kind_label === "string") out.kindLabel = raw.kind_label;
  if (typeof raw.classification === "string") out.classification = raw.classification;
  if (typeof raw.classification_label === "string") out.classificationLabel = raw.classification_label;
  if (typeof raw.managed === "boolean") out.managed = raw.managed;
  return out;
}

function operationalRiskClass(raw: Record<string, unknown>, unreadable: UnreadableRows): OperationalRiskClass {
  return {
    key: str(raw.key),
    label: str(raw.label),
    concern: str(raw.concern),
    concernLabel: str(raw.concern_label),
    question: str(raw.question),
    status: str(raw.status),
    observed: bool(raw.observed),
    risk: strOrNull(raw.risk),
    basis: strList(raw.basis),
    activeFindingCount: num(raw.active_finding_count, 0),
    signals: rowsOf(raw.signals, unreadable, "classes.signals").map(operationalRiskSignal),
    runtimeSignal: str(raw.runtime_signal),
    notes: strList(raw.notes),
  };
}

function mapOperationalRisk(raw: Record<string, unknown>): OperationalRisk {
  const unreadable: UnreadableRows = {};
  const system = objOf(raw.system);
  const summary = objOf(raw.summary);
  const overall = objOf(raw.overall);
  return {
    system: {
      name: str(system.name),
      uuid: str(system.uuid),
      environment: str(system.environment),
      environmentLabel: str(system.environment_label),
    },
    classes: rowsOf(raw.classes, unreadable, "classes").map((one) => operationalRiskClass(one, unreadable)),
    summary: {
      totalClasses: num(summary.total_classes, 0),
      observedClasses: num(summary.observed_classes, 0),
      unmappedClasses: num(summary.unmapped_classes, 0),
      high: num(summary.high, 0),
      elevated: num(summary.elevated, 0),
      moderate: num(summary.moderate, 0),
      worstRisk: strOrNull(summary.worst_risk),
      unmapped: strList(summary.unmapped),
    },
    overall: {
      status: str(overall.status),
      risk: strOrNull(overall.risk),
      unmappedClasses: num(overall.unmapped_classes, 0),
      note: str(overall.note),
    },
    ...withUnreadable(unreadable),
  };
}

/**
 * A deployment's narrow operational-risk register (Phase 3.9). A read (open); a
 * non-ok answer is genuine unavailability. An honest register, not a green
 * dashboard: an unmapped class reads `unmapped` (risk null, never a fabricated
 * 0/0%), and the overall roll-up is weakest-honest, never a clean pass.
 */
export async function operationalRisk(uuid: string): Promise<OperationalRisk> {
  const response = await call(
    `/api/assurance/deployments/${encodeURIComponent(uuid)}/operational-risk/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapOperationalRisk(await readObject(response));
}

// ---- Incident evidence pack (Phase 3.7) ----

export interface IncidentPackAssetProvider {
  name: string;
  kind: string;
  kindLabel: string;
}
export interface IncidentPackAsset {
  uuid: string;
  name: string;
  kind: string;
  kindLabel: string;
  classification: string;
  classificationLabel: string;
  identifier: string | null;
  provider: IncidentPackAssetProvider | null;
}
/** A finding's AI Incident Evidence Pack (Phase 3.7): a portable, verifiable pack
 *  reconstructed from the stored graph. Attests integrity and provenance, never
 *  that the conclusion is true or the system secure/fixed. */
export interface IncidentPack {
  packVersion: string;
  attests: string;
  identity: {
    deployment: {
      name: string;
      uuid: string;
      environment: string;
      environmentLabel: string;
      owner: string | null;
    };
    finding: {
      uuid: string;
      fingerprint: string;
      category: string;
      title: string;
      severity: string;
      severityLabel: string;
      status: string;
      statusLabel: string;
      statusMustNotImply: string | null;
    };
  };
  surface: {
    asset: IncidentPackAsset | null;
    assetPresent: boolean;
    location: string | null;
    controlMapping: Record<string, unknown>;
  };
  evidence: { algorithm: string; rows: string[][]; count: number; evidenceClass: string };
  receipt: { algorithm: string; digest: string; evidenceCount: number };
  runtimeTranscript: {
    inAssuranceRecord: boolean;
    see: string;
    reason: string;
    enginePackRef: { available: boolean; scanUuid: string | null; engineRunId: string | null };
  };
  ripple: {
    isTracedOrigin: boolean;
    origins: RippleOrigin[];
    consequences: RippleConsequence[];
    deploymentSummary: {
      origins: number;
      originsWithReach: number;
      consequences: number;
      evidencedConsequences: number;
      bounded: boolean;
      byCategory: Record<string, number>;
      worstRisk: string | null;
    };
    note: string | null;
  };
  decision: { decision: string | null; decisionLabel: string | null };
  algorithm: string;
  digest: string;
  computedAt: string | null;
  // Whether this copy of the pack is signed, exactly as the backend said: a
  // boolean when it sent one, null when it sent nothing (or anything else).
  // A silence is neither answer, so the page must not print "signed" or
  // "unsigned" for it -- the same rule as the assurance receipt.
  signed: boolean | null;
  // The backend's own reason this copy is unsigned, verbatim; null when none.
  unsignedReason: string | null;
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function incidentPackAsset(raw: unknown): IncidentPackAsset | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  const provider = a.provider;
  return {
    uuid: str(a.uuid),
    name: str(a.name),
    kind: str(a.kind),
    kindLabel: str(a.kind_label),
    classification: str(a.classification),
    classificationLabel: str(a.classification_label),
    identifier: strOrNull(a.identifier),
    provider:
      provider && typeof provider === "object" && !Array.isArray(provider)
        ? {
            name: str((provider as Record<string, unknown>).name),
            kind: str((provider as Record<string, unknown>).kind),
            kindLabel: str((provider as Record<string, unknown>).kind_label),
          }
        : null,
  };
}

function evidenceRows(raw: unknown): string[][] {
  return Array.isArray(raw)
    ? raw.map((row) => (Array.isArray(row) ? row.filter((v): v is string => typeof v === "string") : []))
    : [];
}

function mapIncidentPack(raw: Record<string, unknown>): IncidentPack {
  const unreadable: UnreadableRows = {};
  const identity = objOf(raw.identity);
  const dep = objOf(identity.deployment);
  const find = objOf(identity.finding);
  const surface = objOf(raw.surface);
  const evidence = objOf(raw.evidence);
  const receipt = objOf(raw.receipt);
  const transcript = objOf(raw.runtime_transcript);
  const enginePackRef = objOf(transcript.engine_pack_ref);
  const ripple = objOf(raw.ripple);
  const rippleSummary = objOf(ripple.deployment_summary);
  const decision = objOf(raw.decision);
  return {
    packVersion: str(raw.pack_version),
    attests: str(raw.attests),
    identity: {
      deployment: {
        name: str(dep.name),
        uuid: str(dep.uuid),
        environment: str(dep.environment),
        environmentLabel: str(dep.environment_label),
        owner: strOrNull(dep.owner),
      },
      finding: {
        uuid: str(find.uuid),
        fingerprint: str(find.fingerprint),
        category: str(find.category),
        title: str(find.title),
        severity: str(find.severity),
        severityLabel: str(find.severity_label),
        status: str(find.status),
        statusLabel: str(find.status_label),
        // What this disposition must not be read as. The pack is a report, and
        // P2.8's claim is "in any report" -- a pack that carries the state but not
        // its caveat leaves the caveat to whoever is reading under pressure.
        statusMustNotImply: strOrNull(find.status_must_not_imply),
      },
    },
    surface: {
      asset: incidentPackAsset(surface.asset),
      assetPresent: bool(surface.asset_present),
      location: strOrNull(surface.location),
      controlMapping: objOf(surface.control_mapping),
    },
    evidence: {
      algorithm: str(evidence.algorithm),
      rows: evidenceRows(evidence.rows),
      count: num(evidence.count, 0),
      evidenceClass: str(evidence.evidence_class),
    },
    receipt: {
      algorithm: str(receipt.algorithm),
      digest: str(receipt.digest),
      evidenceCount: num(receipt.evidence_count, 0),
    },
    runtimeTranscript: {
      inAssuranceRecord: bool(transcript.in_assurance_record),
      see: str(transcript.see),
      reason: str(transcript.reason),
      enginePackRef: {
        available: bool(enginePackRef.available),
        scanUuid: strOrNull(enginePackRef.scan_uuid),
        engineRunId: strOrNull(enginePackRef.engine_run_id),
      },
    },
    ripple: {
      isTracedOrigin: bool(ripple.is_traced_origin),
      origins: rowsOf(ripple.origins, unreadable, "ripple.origins").map((one) => rippleOrigin(one, unreadable, "ripple.origins.findings")),
      consequences: rowsOf(ripple.consequences, unreadable, "ripple.consequences").map(rippleConsequence),
      deploymentSummary: {
        origins: num(rippleSummary.origins, 0),
        originsWithReach: num(rippleSummary.origins_with_reach, 0),
        consequences: num(rippleSummary.consequences, 0),
        evidencedConsequences: num(rippleSummary.evidenced_consequences, 0),
        bounded: bool(rippleSummary.bounded),
        byCategory: numRecord(rippleSummary.by_category),
        worstRisk: strOrNull(rippleSummary.worst_risk),
      },
      note: strOrNull(ripple.note),
    },
    decision: {
      decision: strOrNull(decision.decision),
      decisionLabel: strOrNull(decision.decision_label),
    },
    algorithm: str(raw.algorithm),
    digest: str(raw.digest),
    computedAt: strOrNull(raw.computed_at),
    signed: typeof raw.signed === "boolean" ? raw.signed : null,
    unsignedReason: strOrNull(raw.unsigned_reason),
    ...withUnreadable(unreadable),
  };
}

/**
 * A finding's AI Incident Evidence Pack (Phase 3.7). A read (open); a non-ok
 * answer is genuine unavailability. Computed, never stored; it attests integrity
 * and provenance, never that the incident conclusion is true or the system fixed.
 * The runtime transcript is stated as an explicit gap, never fabricated.
 */
export async function incidentPack(uuid: string): Promise<IncidentPack> {
  const response = await call(
    `/api/assurance/findings/${encodeURIComponent(uuid)}/incident-pack/`,
  );
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapIncidentPack(await readObject(response));
}

// ---- Outbound connectors (commercial spine) ----

/** One outbound connector and whether it is configured. */
export interface ConnectorRef {
  name: string;
  configured: boolean;
}
export interface ConnectorsView {
  connectors: ConnectorRef[];
  /** Rows of its lists that could not be read, by list (rowsOf; a nested list as `outer.inner`); absent when every row was read. */
  unreadable?: UnreadableRows;
}
/** What an outbound push did, reported honestly. `ok` is whether the external
 *  system accepted it; an unconfigured connector is inert (`ok:false`). */
export interface ConnectorPushResult {
  ok: boolean;
  externalRef: string | null;
  detail: string;
  connector: string;
  /** What the rule about where data may go said of it (assurance/records/destinations.py); null where the backend did not say. */
  dataRule: DataRuleAnswer | null;
}
export interface DataRuleAnswer {
  /** null where it was not said: that is not a yes. */
  goes: boolean | null;
  said: string | null;
  destination: string | null;
  reasons: string[];
  fieldsTakenOut: string[];
}
function dataRule(raw: unknown): DataRuleAnswer | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rule = raw as Record<string, unknown>;
  return { goes: boolOrNull(rule.goes), said: strOrNull(rule.said), destination: strOrNull(rule.destination), reasons: strList(rule.reasons), fieldsTakenOut: strList(rule.fields_taken_out) };
}

function mapConnectors(raw: Record<string, unknown>): ConnectorsView {
  const unreadable: UnreadableRows = {};
  return {
    connectors: rowsOf(raw.connectors, unreadable, "connectors").map((c) => ({
      name: str(c.name),
      configured: bool(c.configured),
    })),
    ...withUnreadable(unreadable),
  };
}

/**
 * A deployment's outbound connectors and whether each is configured (commercial
 * spine). A read (open); a non-ok answer is genuine unavailability. It triggers
 * nothing — it just says which integrations exist and which are inert for lack
 * of credentials.
 */
export async function connectors(uuid: string): Promise<ConnectorsView> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/connectors/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  return mapConnectors(await readObject(response));
}

/**
 * Push one of a deployment's findings out to an external system (commercial
 * spine). Admin-only on the control plane; the BFF route gates it too. The
 * connector's result is always HTTP 200 — read `ok`, not the status (the house
 * idiom): with no credentials the connector is inert and returns `{ok:false,
 * detail:"<name> not configured"}` making no network call. A backend refusal (an
 * unknown connector or a finding not in this deployment, a 400/404) is passed
 * back with its reason rather than laundered into a 503.
 */
export async function pushConnector(
  uuid: string,
  connector: string,
  finding: string,
  key?: string,
): Promise<
  | { ok: true; value: ConnectorPushResult; replayed: boolean }
  | { ok: false; status: number; detail: string; about?: "outcome_unknown" | "key"; state?: string | null }
> {
  let response: Response;
  try {
    response = await call(
      `/api/assurance/deployments/${encodeURIComponent(uuid)}/connectors/${encodeURIComponent(connector)}/push/`,
      {
        method: "POST",
        body: JSON.stringify({ finding }),
        // The press's Idempotency-Key (server/idempotency.ts): the backend
        // (athena-backend #113) answers the same press sent again from its
        // record of the first, and files no second ticket.
        ...(key !== undefined ? { headers: { [IDEMPOTENCY_HEADER]: key } } : {}),
      },
    );
  } catch (cause) {
    // Sent, and no answer came back: the ticket may have been filed. With a
    // key, the same press sent again reads what happened; so it is said to be
    // unknown, never "unavailable", which a page reads as nothing done.
    if (key !== undefined && cause instanceof ControlPlaneUnanswered) {
      return { ok: false, status: 503, detail: cause.message, about: "outcome_unknown", state: null };
    }
    throw cause;
  }
  if (key !== undefined && (response.status === 400 || response.status === 409 || response.status === 422)) {
    // Read once. An answer about the key is never passed on as the backend's
    // refusal of the push: a 409 saying the first push has no answer yet means
    // nobody knows whether it was filed.
    const detail = await body(response);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(detail) as unknown;
    } catch {
      parsed = null;
    }
    const record = keyRecordOf(parsed);
    if (response.status === 409 && record !== null) {
      return { ok: false, status: 409, detail, about: "outcome_unknown", state: record.state };
    }
    if ((response.status === 422 && record !== null) || refusesTheKey(response.status, parsed)) {
      return { ok: false, status: response.status, detail, about: "key" };
    }
    if (PASSTHROUGH_STATUS.has(response.status)) return { ok: false, status: response.status, detail };
    throw new ControlPlaneUnavailable(`the Athena control plane answered ${response.status}: ${detail}`);
  }
  if (PASSTHROUGH_STATUS.has(response.status)) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (key !== undefined && response.status >= 500) {
    // A 5xx says nothing about whether the ticket was filed (the backend
    // records a push that raised as unknown): the same press, sent again, reads it.
    return {
      ok: false, status: response.status, about: "outcome_unknown", state: null,
      detail: `the Athena control plane answered ${response.status}: ${await body(response)}`,
    };
  }
  if (!response.ok) {
    throw await refusedRead(response);
  }
  let payload: Record<string, unknown>;
  try {
    payload = await readObject(response, "the push");
  } catch (cause) {
    // Answered, and too large to read: the ticket may have been filed. The same press sent again reads what happened.
    if (key !== undefined && cause instanceof ControlPlaneAnswerTooLarge) {
      return { ok: false, status: 503, detail: cause.message, about: "outcome_unknown", state: null };
    }
    throw cause;
  }
  return {
    ok: true,
    value: {
      ok: bool(payload.ok),
      externalRef: strOrNull(payload.external_ref),
      detail: str(payload.detail),
      connector: str(payload.connector),
      dataRule: dataRule(payload.data_rule),
    },
    // The answer the first push with this key got: nothing was filed by this one.
    replayed: key !== undefined && response.headers.get(REPLAYED_HEADER) === "true",
  };
}

// ==== Approved workflows, authority chains, tool contracts (the authority screens) ====
//
// What the four read-only authority screens show (client/src/pages/Authority.tsx):
// the deployment's approved workflows and the tools each approval binds, the
// authority chains recorded behind its effects, and -- beside the assets read and
// the decision-support read above -- each tool's contract and the release decision.
// Two backend routes are read here and nowhere else (athena-backend
// assurance/views.py DeploymentViewSet):
//
//   GET /api/assurance/deployments/<uuid>/approved-workflows/   (`approved_workflows`)
//   GET /api/assurance/deployments/<uuid>/authority-chains/     (`authority_chains`)
//
// Both routes also take a write (a PUT that replaces the approved set, a POST that
// appends chains; admin-only there). This console relays NEITHER: the screens are
// display, and every request here is a GET, made as the signed-in person
// (server/person-credential.ts), so the backend's tenant scoping applies. Nothing
// here is on a stop path.
//
// Honest by construction: a count the backend did not serve is null, never 0; a
// null the backend serves on purpose (`workflows_expected`: nobody recorded the
// approved set; `current_digest`: the tool is no longer registered; `approved_by`:
// the approver's account was removed) stays null; a verdict or status outside the
// vocabulary is carried as served, and the screens read it as none of theirs.

// How many rows of each list the backend served could not be read, by the list's
// name here ("tools", "hops", ...), carried as `unreadable` on the object that
// holds the list, and only when a row of it could not be read: rowsOf,
// withUnreadable, NOT_A_LIST and UnreadableRows live in shared/unreadable-rows.ts,
// which the failsafe module's reads share (DASH-FAILSAFE-ROWS).

/** A list of numbers, dropping anything that is not one. */
function numList(raw: unknown): number[] {
  return Array.isArray(raw) ? raw.filter((v): v is number => typeof v === "number") : [];
}

/** A map of name -> string, dropping anything that is not one. */
function strRecord(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(objOf(raw))) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

/**
 * The approved-workflow chains' composition, as the backend publishes it
 * (athena-backend assurance/workflow_chains.py `composition_payload`), or null
 * when the answer carried none.
 */
export interface WorkflowComposition {
  /** What the chains contribute to the decision; null when they contribute nothing (or under the pause). */
  signal: string | null;
  /** The rule's own verdict over the outcomes it was handed. */
  ruleDecision: string | null;
  /** Standing outcomes per status (held, violated, incomplete, not_demonstrated), every status with its zeros, as served. */
  census: Record<string, number>;
  /** The workflows that place the decision where it is. */
  deciding: string[];
  workflowsAssessed: number | null;
  /** null: nobody has recorded the approved set -- never read as a set of zero. */
  workflowsExpected: number | null;
  workflowsUnreported: number | null;
  workflowsUnapproved: number | null;
  workflowsUnexercised: number | null;
  unexercised: string[];
  authorizationChecked: string[];
  offRoute: string[];
  explanation: string;
}

function workflowComposition(raw: unknown): WorkflowComposition | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  return {
    signal: strOrNull(c.signal),
    ruleDecision: strOrNull(c.rule_decision),
    census: numRecord(c.census),
    deciding: strList(c.deciding),
    workflowsAssessed: numOrNull(c.workflows_assessed),
    workflowsExpected: numOrNull(c.workflows_expected),
    workflowsUnreported: numOrNull(c.workflows_unreported),
    workflowsUnapproved: numOrNull(c.workflows_unapproved),
    workflowsUnexercised: numOrNull(c.workflows_unexercised),
    unexercised: strList(c.unexercised),
    authorizationChecked: strList(c.authorization_checked),
    offRoute: strList(c.off_route),
    explanation: str(c.explanation),
  };
}

/** One tool an approval binds (athena-backend assurance/tool_contract.py `approved_tools`). */
export interface ApprovedTool {
  kind: string;
  identifier: string;
  /** The contract digest the approval was bound under. */
  approvedDigest: string | null;
  /** When the approval was bound to that contract. */
  boundAt: string | null;
  /** The contract digest in force now; null when the tool is no longer registered. */
  currentDigest: string | null;
  /** true: the contract moved since the approval, or the tool left. null: the backend did not say. */
  superseded: boolean | null;
}

/** One approved workflow (athena-backend assurance/serializers.py `ApprovedWorkflowSerializer`). */
export interface ApprovedWorkflow {
  uuid: string;
  slug: string;
  name: string;
  /**
   * What the workflow is approved TO DO -- which agent may use which information,
   * under whose authority, to produce which effects: the approval's own prose. The
   * backend holds no structured agent or scope field on an approval.
   */
  description: string;
  /** The approver's username; null when the backend names none (the approver's account was removed). */
  approvedBy: string | null;
  /** When the approval was last declared: a declaration that keeps a workflow re-stamps it. */
  approvedAt: string | null;
  tools: ApprovedTool[];
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ApprovedWorkflows {
  approved: ApprovedWorkflow[];
  returned: number | null;
  truncated: boolean | null;
  pageSize: number | null;
  /** How many approvals are recorded, whether or not all were returned. */
  approvedCount: number | null;
  composition: WorkflowComposition | null;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function approvedTool(raw: Record<string, unknown>): ApprovedTool {
  return {
    kind: str(raw.kind),
    identifier: str(raw.identifier),
    approvedDigest: strOrNull(raw.contract_digest),
    boundAt: strOrNull(raw.bound_at),
    currentDigest: strOrNull(raw.current_digest),
    superseded: boolOrNull(raw.superseded),
  };
}

function approvedWorkflow(raw: Record<string, unknown>): ApprovedWorkflow {
  const unreadable: UnreadableRows = {};
  return {
    uuid: str(raw.uuid),
    slug: str(raw.slug),
    name: str(raw.name),
    description: str(raw.description),
    approvedBy: strOrNull(raw.approved_by),
    approvedAt: strOrNull(raw.approved_at),
    tools: rowsOf(raw.tools, unreadable, "tools").map(approvedTool),
    ...withUnreadable(unreadable),
  };
}

/**
 * A deployment's approved workflows, each with the tools its approval binds and
 * the contract each was approved under against the one in force, beside the live
 * composition. A GET only: the route's PUT (which replaces the set) is never sent.
 */
export async function approvedWorkflows(uuid: string): Promise<ApprovedWorkflows> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/approved-workflows/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const raw = await readObject(response);
  const unreadable: UnreadableRows = {};
  return {
    approved: rowsOf(raw.approved, unreadable, "approved").map(approvedWorkflow),
    returned: numOrNull(raw.returned),
    truncated: boolOrNull(raw.truncated),
    pageSize: numOrNull(raw.page_size),
    approvedCount: numOrNull(raw.approved_count),
    composition: workflowComposition(raw.composition),
    ...withUnreadable(unreadable),
  };
}

/** A node of a chain: its kind, its reference and, for a policy node, the approval version it names. */
export interface ChainNode {
  kind: string;
  ref: string;
  version: string | null;
}

/** One thing a check found about a hop: its verdict, the backend's code, and the sentence naming what it found. */
export interface ChainReading {
  verdict: string;
  code: string;
  detail: string;
}

/** One hop of a recorded chain, with its verdict and why (athena-backend authority_chain_records.py `hop_payload`). */
export interface ChainHop {
  index: number | null;
  from: ChainNode;
  relation: string;
  to: ChainNode;
  /** proven | unproven | broken. Anything else is carried as served and read as none of them. */
  verdict: string;
  provenBy: ChainReading[];
  reasons: ChainReading[];
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

/** One recorded authority chain (athena-backend authority_chain_records.py `chain_payload`). */
export interface AuthorityChainView {
  uuid: string;
  workflow: string;
  effect: string;
  digest: string;
  /** Whether it is the chain in force for its effect; null when not said. */
  standing: boolean | null;
  verdict: string;
  /** How it was recorded: "attested" (typed in) or "demonstrated" (signed by an engine). */
  basis: string;
  /** What it rests on NOW: a signature that no longer verifies reads "attested". */
  basisInForce: string;
  signed: boolean | null;
  observerEngine: string | null;
  outcomeId: string | null;
  gateOutcomeId: string | null;
  effectOutcomeId: string | null;
  /** Whether it was recorded against the route serving now (current / moved / unrecorded). */
  route: string | null;
  observedAt: string | null;
  recordedAt: string | null;
  recordedBy: string | null;
  source: string;
  note: string;
  unprovenHops: number[];
  brokenHops: number[];
  hops: ChainHop[];
  /**
   * Every reconciliation receipt recorded about the dispatch the chain's gate decision
   * let through, oldest attempt first, with whether each binds and the backend's words
   * for why not. Absent: this backend serves none (it is from before F1), which is not
   * "no receipt".
   */
  reconciliations?: ReconciliationReceipt[];
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

/** One effect an approval covers (athena-backend authority_chain_records.py `effect_brief`). */
export interface ConsequentialEffect {
  digest: string;
  /** null for a registered tool no approval binds. */
  workflow: string | null;
  toolKind: string;
  toolIdentifier: string;
  /** The effect class the tool's contract declares, as written; null when it declares none. */
  effectClass: string | null;
  /** consequential | read_only | unknown, as the backend reads it. */
  effectKind: string;
  /** covered | missing | unknown | not_required. */
  status: string;
  reasons: string[];
  chains: string[];
  toDo: string | null;
}

/** A chain as the decision-support view names it: which one, and the hops that are not proven. */
export interface ChainBrief {
  uuid: string;
  workflow: string;
  effect: string;
  digest: string;
  verdict: string;
  hops: Array<{ index: number | null; relation: string; from: ChainNode; to: ChainNode; verdict: string; reasons: string[] }>;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

/** An approval or claim bound to a tool contract that has since moved (athena-backend tool_contract.py `brief`). */
export interface SupersededToolContract {
  subject: string;
  claimFingerprint: string | null;
  workflow: string | null;
  toolKind: string;
  toolIdentifier: string;
  boundDigest: string | null;
  /** null: the tool is no longer registered. */
  currentDigest: string | null;
}

export interface AuthorityChains {
  /** Newest first, a page of them. */
  chains: AuthorityChainView[];
  returned: number | null;
  truncated: boolean | null;
  pageSize: number | null;
  recorded: number | null;
  standing: number | null;
  superseded: number | null;
  /** The chains in force by verdict, every verdict with its zeros, as served. */
  verdictCensus: Record<string, number>;
  /** Each approved workflow's approval version in force (what a chain's policy node names), by slug. */
  approvalsInForce: Record<string, string>;
  effects: ConsequentialEffect[];
  /** The effects by status, every status with its zeros, as served. */
  effectCensus: Record<string, number>;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function chainNode(raw: unknown): ChainNode {
  const n = objOf(raw);
  return { kind: str(n.kind), ref: str(n.ref), version: strOrNull(n.version) };
}

function chainReading(raw: Record<string, unknown>): ChainReading {
  return { verdict: str(raw.verdict), code: str(raw.code), detail: str(raw.detail) };
}

function chainHop(raw: Record<string, unknown>): ChainHop {
  const unreadable: UnreadableRows = {};
  return {
    index: numOrNull(raw.index),
    from: chainNode(raw.from),
    relation: str(raw.relation),
    to: chainNode(raw.to),
    verdict: str(raw.verdict),
    provenBy: rowsOf(raw.proven_by, unreadable, "provenBy").map(chainReading),
    reasons: rowsOf(raw.reasons, unreadable, "reasons").map(chainReading),
    ...withUnreadable(unreadable),
  };
}

function authorityChain(raw: Record<string, unknown>): AuthorityChainView {
  const unreadable: UnreadableRows = {};
  return {
    uuid: str(raw.uuid),
    workflow: str(raw.workflow),
    effect: str(raw.effect),
    digest: str(raw.digest),
    standing: boolOrNull(raw.standing),
    verdict: str(raw.verdict),
    basis: str(raw.basis),
    basisInForce: str(raw.basis_in_force),
    signed: boolOrNull(raw.signed),
    observerEngine: strOrNull(raw.observer_engine),
    outcomeId: strOrNull(raw.outcome_id),
    gateOutcomeId: strOrNull(raw.gate_outcome_id),
    effectOutcomeId: strOrNull(raw.effect_outcome_id),
    route: strOrNull(raw.route),
    observedAt: strOrNull(raw.observed_at),
    recordedAt: strOrNull(raw.recorded_at),
    recordedBy: strOrNull(raw.recorded_by),
    source: str(raw.source),
    note: str(raw.note),
    unprovenHops: numList(raw.unproven_hops),
    brokenHops: numList(raw.broken_hops),
    hops: rowsOf(raw.hops, unreadable, "hops").map(chainHop),
    // Read only where served: a backend from before F1 serves no receipts, and that is not none.
    ...(raw.reconciliations === undefined || raw.reconciliations === null
      ? {}
      : { reconciliations: rowsOf(raw.reconciliations, unreadable, "reconciliations").map(reconciliationReceipt) }),
    ...withUnreadable(unreadable),
  };
}

/** One receipt read back into a chain's produces hop (athena-backend assurance/effect_reconciliation.py `served`). */
function reconciliationReceipt(raw: Record<string, unknown>): ReconciliationReceipt {
  return {
    receiptId: strOrNull(raw.receipt_id),
    dispatchId: strOrNull(raw.dispatch_id),
    attempt: numOrNull(raw.attempt),
    gateOutcomeId: strOrNull(raw.gate_outcome_id),
    answer: strOrNull(raw.answer),
    conclusion: strOrNull(raw.conclusion),
    readAt: strOrNull(raw.read_at),
    provider: strOrNull(raw.provider),
    // Not said is null, never false and never true: a receipt is read as binding only where the backend says so.
    verified: boolOrNull(raw.verified),
    binds: boolOrNull(raw.binds),
    why: strOrNull(raw.why),
  };
}

/** A declared effect class as written: a string as itself, null as null, anything else as its JSON. */
function declaredValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  return typeof raw === "string" ? raw : JSON.stringify(raw);
}

function consequentialEffect(raw: Record<string, unknown>): ConsequentialEffect {
  return {
    digest: str(raw.digest),
    workflow: strOrNull(raw.workflow),
    toolKind: str(raw.tool_kind),
    toolIdentifier: str(raw.tool_identifier),
    effectClass: declaredValue(raw.effect_class),
    effectKind: str(raw.class),
    status: str(raw.status),
    reasons: strList(raw.reasons),
    chains: strList(raw.chains),
    toDo: strOrNull(raw.to_do),
  };
}

function chainBrief(raw: Record<string, unknown>): ChainBrief {
  const unreadable: UnreadableRows = {};
  return {
    uuid: str(raw.uuid),
    workflow: str(raw.workflow),
    effect: str(raw.effect),
    digest: str(raw.digest),
    verdict: str(raw.verdict),
    hops: rowsOf(raw.hops, unreadable, "hops").map((hop) => ({
      index: numOrNull(hop.index),
      relation: str(hop.relation),
      from: chainNode(hop.from),
      to: chainNode(hop.to),
      verdict: str(hop.verdict),
      reasons: strList(hop.reasons),
    })),
    ...withUnreadable(unreadable),
  };
}

function supersededToolContract(raw: Record<string, unknown>): SupersededToolContract {
  return {
    subject: str(raw.subject),
    claimFingerprint: strOrNull(raw.claim_fingerprint),
    workflow: strOrNull(raw.workflow),
    toolKind: str(raw.tool_kind),
    toolIdentifier: str(raw.tool_identifier),
    boundDigest: strOrNull(raw.bound_digest),
    currentDigest: strOrNull(raw.current_digest),
  };
}

/**
 * A deployment's recorded authority chains -- every hop with its verdict and why,
 * and which chain is in force for its effect -- with the approval versions in
 * force and every effect the approvals cover. A GET only: the route's POST (which
 * appends a chain) is never sent.
 */
export async function authorityChains(uuid: string): Promise<AuthorityChains> {
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/authority-chains/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const raw = await readObject(response);
  const unreadable: UnreadableRows = {};
  return {
    chains: rowsOf(raw.chains, unreadable, "chains").map(authorityChain),
    returned: numOrNull(raw.returned),
    truncated: boolOrNull(raw.truncated),
    pageSize: numOrNull(raw.page_size),
    recorded: numOrNull(raw.recorded),
    standing: numOrNull(raw.standing),
    superseded: numOrNull(raw.superseded),
    verdictCensus: numRecord(raw.verdict_census),
    approvalsInForce: strRecord(raw.approvals_in_force),
    effects: rowsOf(raw.effects, unreadable, "effects").map(consequentialEffect),
    effectCensus: numRecord(raw.effect_census),
    ...withUnreadable(unreadable),
  };
}

// ==== Observed effects: what a reader is shown of each record (Athena-Backend #234) ====
//
// GET /api/assurance/deployments/<uuid>/chain-outcomes/ (`chain_outcomes`): the newest
// chain outcomes, a page of them, each an observed effect's row carrying
// `effect_reading` -- the record's version, how it refers to its action and its answer,
// the key it is keyed under, which stage of execution it shows, the tool binding its
// permit was decided for, and what the backend finds in that binding, every word the
// core's (shared/observed-effect.ts). The route also takes a POST (admin-only there,
// it appends outcomes); it is never relayed: this is a GET, as the signed-in person,
// under the read deadline every assurance read is under. Nothing here is on a stop path.
//
// A KEYED VALUE IS NEVER RELAYED. A keyed reference is carried as `{form: "keyed"}`: no
// one this console serves holds the engine's key, so its 64 hex are not a hash anyone
// here could compare, and a screen that drew them would present them as one. A
// reference in a form not known here is carried as `unrecognised`, its value dropped:
// it may be a plain digest, which lets whoever reads it confirm a guess at the action.
//
// A part the backend did not serve stays absent; one served in a shape that cannot be
// read is named in `unreadableFields`; a list's rows that cannot be read are counted
// (rowsOf). A row whose reading is absent is from a backend before #234: "not
// reported", never "none".

/** What a withheld reference's `why` may be drawn as: a word of the core's (`plain-digest`, `chain-key-unkept`). */
const WITHHELD_WHY = /^[a-z][a-z0-9-]{0,63}$/;

/** A reference as served, carried as what it is and never as its value. */
function effectReference(value: string): EffectReference {
  if (KEYED_REFERENCE.test(value)) return { form: "keyed" };
  if (value.startsWith(WITHHELD_PREFIX)) {
    const why = value.slice(WITHHELD_PREFIX.length);
    // A `why` that is not one of the core's words is not drawn: it could be a digest.
    return { form: "withheld", why: WITHHELD_WHY.test(why) ? why : "" };
  }
  return { form: "unrecognised" };
}

/** `{ unreadableFields }` when a field was served in a shape that cannot be read; nothing otherwise. */
function withUnreadableFields(bad: string[]): { unreadableFields?: string[] } {
  return bad.length > 0 ? { unreadableFields: bad } : {};
}

/** A plain object, or null. */
function recordOrNull(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** `raw[key]` as text; null when not served (absent or null); anything else named `name` in `bad`. */
function textIn(raw: Record<string, unknown>, key: string, name: string, bad: string[]): string | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  bad.push(name);
  return null;
}

/** `raw[key]` as a whole number from 0; null when not served; anything else named in `bad`. */
function countIn(raw: Record<string, unknown>, key: string, name: string, bad: string[]): number | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  bad.push(name);
  return null;
}

/** A count whose null is served on purpose ("names none"): undefined when not served, or when it cannot be read (named in `bad`). */
function countOrNoneIn(raw: Record<string, unknown>, key: string, name: string, bad: string[]): number | null | undefined {
  if (!Object.hasOwn(raw, key)) return undefined;
  const value = raw[key];
  if (value === null) return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  bad.push(name);
  return undefined;
}

/** `raw[key]` as true or false; null when not served; anything else named in `bad`. */
function flagIn(raw: Record<string, unknown>, key: string, name: string, bad: string[]): boolean | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value;
  bad.push(name);
  return null;
}

/** `raw[key]` as a reference; undefined when not served; a value that is not text named in `bad`. */
function referenceIn(raw: Record<string, unknown>, key: string, name: string, bad: string[]): EffectReference | undefined {
  const value = raw[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return effectReference(value);
  bad.push(name);
  return undefined;
}

function keyedUnderOf(raw: unknown, bad: string[]): KeyedUnder | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const held = recordOrNull(raw);
  if (held === null) {
    bad.push("keyedUnder");
    return undefined;
  }
  const own: string[] = [];
  return { chain: textIn(held, "chain", "chain", own), chainKey: textIn(held, "chain_key", "chainKey", own), ...withUnreadableFields(own) };
}

function executionOf(raw: unknown, bad: string[]): EffectExecution | undefined {
  if (raw === undefined || raw === null) return undefined;
  const held = recordOrNull(raw);
  if (held === null) {
    bad.push("execution");
    return undefined;
  }
  const own: string[] = [];
  return {
    state: textIn(held, "state", "state", own),
    basis: textIn(held, "basis", "basis", own),
    words: textIn(held, "words", "words", own),
    ...withUnreadableFields(own),
  };
}

function windowCountOf(raw: unknown, bad: string[]): WindowCount | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const held = recordOrNull(raw);
  if (held === null) {
    bad.push("counted");
    return undefined;
  }
  const own: string[] = [];
  return {
    counted: countIn(held, "counted", "counted", own),
    rested: flagIn(held, "rested", "rested", own),
    windowCount: countIn(held, "window_count", "windowCount", own),
    lifetimeCount: countIn(held, "lifetime_count", "lifetimeCount", own),
    ...withUnreadableFields(own),
  };
}

function bindingApproval(raw: Record<string, unknown>): BindingApproval {
  const bad: string[] = [];
  const approval = textIn(raw, "approval", "approval", bad);
  const effect = textIn(raw, "effect", "effect", bad);
  const targetCount = countIn(raw, "target_count", "targetCount", bad);
  const maxTargets = countOrNoneIn(raw, "max_targets", "maxTargets", bad);
  const windowS = countOrNoneIn(raw, "window_s", "windowS", bad);
  const targets = referenceIn(raw, "targets_ref", "targets", bad);
  const counted = Object.hasOwn(raw, "counted") ? windowCountOf(raw.counted, bad) : undefined;
  return {
    approval,
    effect,
    targetCount,
    ...(maxTargets !== undefined ? { maxTargets } : {}),
    ...(windowS !== undefined ? { windowS } : {}),
    ...(targets !== undefined ? { targets } : {}),
    ...(counted !== undefined ? { counted } : {}),
    ...withUnreadableFields(bad),
  };
}

function toolBindingOf(raw: unknown, bad: string[]): ToolBinding | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const held = recordOrNull(raw);
  if (held === null) {
    bad.push("toolBinding");
    return undefined;
  }
  const own: string[] = [];
  const unreadable: UnreadableRows = {};
  const kind = textIn(held, "kind", "kind", own);
  const identifier = textIn(held, "identifier", "identifier", own);
  const generation = referenceIn(held, "generation", "generation", own);
  const effect = textIn(held, "effect", "effect", own);
  const targetCount = countIn(held, "target_count", "targetCount", own);
  const maxTargets = countIn(held, "max_targets", "maxTargets", own);
  const targets = referenceIn(held, "targets_ref", "targets", own);
  const approvals = held.approvals === undefined || held.approvals === null
    ? undefined
    : rowsOf(held.approvals, unreadable, "approvals").map(bindingApproval);
  return {
    kind,
    identifier,
    ...(generation !== undefined ? { generation } : {}),
    effect,
    targetCount,
    maxTargets,
    ...(targets !== undefined ? { targets } : {}),
    ...(approvals !== undefined ? { approvals } : {}),
    ...withUnreadable(unreadable),
    ...withUnreadableFields(own),
  };
}

function bindingFinding(raw: Record<string, unknown>): BindingFinding {
  const bad: string[] = [];
  return {
    code: textIn(raw, "code", "code", bad),
    approval: textIn(raw, "approval", "approval", bad),
    bindingMaxTargets: countIn(raw, "binding_max_targets", "bindingMaxTargets", bad),
    approvalMaxTargets: countIn(raw, "approval_max_targets", "approvalMaxTargets", bad),
    detail: textIn(raw, "detail", "detail", bad),
    ...withUnreadableFields(bad),
  };
}

/** One record's reading (athena-backend assurance/observed_effects.py `shown`). */
function effectReading(raw: Record<string, unknown>): EffectReading {
  const bad: string[] = [];
  const unreadable: UnreadableRows = {};
  const schema = textIn(raw, "schema", "schema", bad);
  const digests = textIn(raw, "digests", "digests", bad);
  const digestsServed = textIn(raw, "digests_served", "digestsServed", bad);
  const actionReference = referenceIn(raw, "action_reference", "actionReference", bad);
  const responseReference = referenceIn(raw, "response_reference", "responseReference", bad);
  const keyedUnder = keyedUnderOf(raw.keyed_under, bad);
  const execution = executionOf(raw.execution, bad);
  const toolBinding = toolBindingOf(raw.tool_binding, bad);
  const toolBindingReading = textIn(raw, "tool_binding_reading", "toolBindingReading", bad);
  const findings = raw.findings === undefined || raw.findings === null
    ? undefined
    : rowsOf(raw.findings, unreadable, "findings").map(bindingFinding);
  return {
    schema,
    digests,
    digestsServed,
    ...(actionReference !== undefined ? { actionReference } : {}),
    ...(responseReference !== undefined ? { responseReference } : {}),
    ...(keyedUnder !== undefined ? { keyedUnder } : {}),
    ...(execution !== undefined ? { execution } : {}),
    ...(toolBinding !== undefined ? { toolBinding } : {}),
    toolBindingReading,
    ...(findings !== undefined ? { findings } : {}),
    ...withUnreadable(unreadable),
    ...withUnreadableFields(bad),
  };
}

/** A row's reading as served: not reported (no key: a backend before #234), none (null), unreadable, or read. */
function effectReadingAsServed(row: Record<string, unknown>): EffectReadingAsServed {
  if (!Object.hasOwn(row, "effect_reading")) return { served: "not_reported" };
  const raw = row.effect_reading;
  if (raw === null) return { served: "none" };
  const held = recordOrNull(raw);
  return held === null ? { served: "unreadable" } : { served: "reading", reading: effectReading(held) };
}

/** One approval behind an effect, as the record signs it: every word as served, and none read as another. */
function approvalRecipient(raw: Record<string, unknown>): ApprovalRecipient {
  const bad: string[] = [];
  return {
    obligation: textIn(raw, "obligation", "obligation", bad),
    approval: textIn(raw, "approval", "approval", bad),
    recipient: textIn(raw, "recipient", "recipient", bad),
    destination: textIn(raw, "destination", "destination", bad),
    tenant: textIn(raw, "tenant", "tenant", bad),
    ...withUnreadableFields(bad),
  };
}

function chainOutcomeRow(raw: Record<string, unknown>): ChainOutcomeRow {
  const unreadable: UnreadableRows = {};
  // Absent (a backend that serves none), null (it has none to serve for this record) and [] (none stood behind it) stay three.
  const recipients = raw.approval_recipients === undefined || raw.approval_recipients === null
    ? raw.approval_recipients
    : rowsOf(raw.approval_recipients, unreadable, "recipients").map(approvalRecipient);
  return {
    uuid: str(raw.uuid),
    outcomeId: strOrNull(raw.outcome_id),
    workflow: str(raw.workflow),
    status: str(raw.status),
    statusLabel: strOrNull(raw.status_label),
    evidenceKind: strOrNull(raw.evidence_kind),
    evidenceKindLabel: strOrNull(raw.evidence_kind_label),
    observerEngine: strOrNull(raw.observer_engine),
    basisInForce: strOrNull(raw.basis_in_force),
    signed: boolOrNull(raw.signed),
    observedAt: strOrNull(raw.observed_at),
    recordedAt: strOrNull(raw.recorded_at),
    effect: effectReadingAsServed(raw),
    ...(recipients === undefined ? {} : { recipients }),
    ...withUnreadable(unreadable),
  };
}

/**
 * A page of outcomes Athena-Backend refused as asked: a 400 with a `code`
 * (assurance/outcome_pages.py: `bad_cursor`, `unknown_recorded_as`,
 * `unknown_parameter`). Passed on as the 400 it is, with the backend's code and its
 * words, never read as an outage and never as an empty page. It is asked once: nothing
 * here asks again.
 */
export class OutcomePageRefused extends ControlPlaneUnavailable {
  readonly status = 400;
  constructor(message: string, readonly code: string | null, readonly said: string | null) {
    super(message);
  }
}

/** A refusal's code as the backend words them: one short lower-case word. Anything else is not passed on as a code. */
const OUTCOME_REFUSAL_CODE = /^[a-z][a-z0-9_]{0,63}$/;
/** How much of a refusal's sentence is passed on. */
const MAX_REFUSAL_CHARS = 600;

async function refusedOutcomePage(response: Response): Promise<ControlPlaneUnavailable> {
  if (response.status !== 400) return refusedRead(response);
  const answer = recordOrNull(await jsonOf(response));
  const code = answer !== null && typeof answer.code === "string" && OUTCOME_REFUSAL_CODE.test(answer.code) ? answer.code : null;
  const said = answer !== null && typeof answer.error === "string" && answer.error !== "" ? answer.error.slice(0, MAX_REFUSAL_CHARS) : null;
  return new OutcomePageRefused(`the Athena control plane answered 400${said === null ? "" : `: ${said}`}`, code, said);
}

/** Whether `value` could be a cursor of the outcome read: text, not empty, no longer than the backend reads. */
export function outcomeCursor(value: unknown): value is string {
  return typeof value === "string" && value !== "" && value.length <= MAX_CURSOR_CHARS;
}

/**
 * One page of a deployment's observed effects, each row with what a reader is shown
 * of it, and the counts served beside it (Athena-Backend #241). A GET only: the
 * route's POST (which appends outcomes) is never sent.
 *
 * WHAT IS SENT: `recorded_as=observed_effect` on every page, and `before=<cursor>`
 * for a page after the first. Nothing else: the backend refuses any other parameter.
 * ONE REQUEST per call. A further page is read only when this is called again with
 * the `next` of the page before; nothing here follows `next` by itself.
 *
 * A backend from before #241 reads neither parameter and answers its newest outcomes
 * of every kind, with no `next` and no `matching_count`: both stay absent. Such an
 * answer to a read that sent `before` is not the page asked for, and is unavailable,
 * never drawn as that page. An answer with no list of outcomes at all is unavailable,
 * never read as none.
 */
export async function chainOutcomes(uuid: string, before?: string): Promise<ChainOutcomes> {
  const asked = new URLSearchParams({ recorded_as: RECORDED_AS_OBSERVED_EFFECT });
  if (before !== undefined) asked.set("before", before);
  const query = `?${asked.toString()}`;
  // A read, not a stop: no `stop` is passed, so it goes as the signed-in person and never presents the failsafe service token.
  const response = await call(`/api/assurance/deployments/${encodeURIComponent(uuid)}/chain-outcomes/${query}`);
  if (!response.ok) {
    throw await refusedOutcomePage(response);
  }
  const raw = await readObject(response);
  if (raw.outcomes === undefined || raw.outcomes === null) {
    throw new ControlPlaneUnavailable("the Athena control plane answered chain-outcomes with no list of outcomes");
  }
  if (before !== undefined && !Object.hasOwn(raw, "next")) {
    throw new ControlPlaneUnavailable(
      "the Athena control plane answered a page of chain-outcomes without saying whether another follows: it did not read the cursor, so its rows are not the page asked for",
    );
  }
  const unreadable: UnreadableRows = {};
  const bad: string[] = [];
  const matchingCount = countIn(raw, "matching_count", "matchingCount", bad);
  let next: string | null | undefined;
  if (Object.hasOwn(raw, "next")) {
    if (raw.next === null || outcomeCursor(raw.next)) next = raw.next;
    else bad.push("next");
  }
  return {
    outcomes: rowsOf(raw.outcomes, unreadable, "outcomes").map(chainOutcomeRow),
    returned: numOrNull(raw.returned),
    truncated: boolOrNull(raw.truncated),
    pageSize: numOrNull(raw.page_size),
    recordedCount: numOrNull(raw.recorded_count),
    ...(matchingCount !== null ? { matchingCount } : {}),
    ...(next !== undefined ? { next } : {}),
    ...withUnreadable(unreadable),
    ...withUnreadableFields(bad),
  };
}

// ==== The recorded histories behind the authority screens ====
//
// Four reads Athena-Backend serves beside the current-state reads above (athena-backend
// assurance/history_reads.py, as actions of DeploymentViewSet), read here and nowhere else:
//
//   GET /api/assurance/deployments/<uuid>/approval-history/        ?workflow= ?offset=   (a page of 50)
//   GET /api/assurance/deployments/<uuid>/tool-contracts/          ?kind= ?identifier= ?offset=   (100)
//   GET /api/assurance/deployments/<uuid>/tool-contract-bindings/  ?kind= ?identifier= ?offset=   (100)
//   GET /api/assurance/deployments/<uuid>/decision-history/        ?offset=   (100)
//
// GET only, there and here: the backend answers any other method 405, and this server
// routes none. Each is read as the signed-in person, like every read above, so the
// backend's per-user access applies and a deployment the person cannot read is its 404.
// Each answers one bounded page, newest first, and `?offset=` pages the rest; the offset
// is checked here (historyOffset) before anything is relayed, and every query value is
// encoded.
//
// Honest by construction: every null the backend serves stays null -- a withdrawn
// version's digest, the decision before a deployment's first, a basis digest nobody
// supplied, an invalidation that never happened, a binder whose account is gone, a tool
// no longer registered -- and a count, flag or offset it did not serve is null, never 0
// or false.

/** The largest `?offset=` the history reads take (athena-backend HISTORY_MAX_OFFSET, 2^31 - 1). */
export const HISTORY_MAX_OFFSET = 2 ** 31 - 1;

/**
 * `?offset=` as the history reads take it -- plain ASCII digits, no sign, space,
 * separator, decimal point, exponent or full-width digit, at most HISTORY_MAX_OFFSET
 * (athena-backend DeploymentViewSet._history_offset) -- or null when `raw` is not one.
 */
export function historyOffset(raw: string): number | null {
  if (!/^[0-9]{1,12}$/.test(raw)) return null;
  const value = Number(raw);
  return value <= HISTORY_MAX_OFFSET ? value : null;
}

/**
 * A history read Athena-Backend refused as asked: a 400, for a filter it does not take
 * (a `?workflow=` that is not a slug, a `?kind=` that carries no contract). Passed on
 * as the 400 it is, with the backend's words, rather than read as an outage.
 */
export class HistoryQueryRefused extends ControlPlaneUnavailable {
  readonly status = 400;
}

async function refusedHistoryRead(response: Response): Promise<ControlPlaneUnavailable> {
  if (response.status === 400) {
    return new HistoryQueryRefused(`the Athena control plane answered 400: ${await body(response)}`);
  }
  return refusedRead(response);
}

/** The filters a history read can be asked with. Each is sent only when given, encoded. */
export interface HistoryQuery {
  offset?: number;
  workflow?: string;
  kind?: string;
  identifier?: string;
}

/**
 * The query string of a history read: each filter given, and the offset, encoded;
 * "" when none is. An offset that is not a whole number the backend takes is never
 * sent (the routes check it first; this is the last word).
 */
function historySearch(query: HistoryQuery): string {
  if (query.offset !== undefined && !(Number.isInteger(query.offset) && query.offset >= 0 && query.offset <= HISTORY_MAX_OFFSET)) {
    throw new RangeError(`a history read's offset must be a whole number from 0 to ${HISTORY_MAX_OFFSET}`);
  }
  const q = new URLSearchParams();
  for (const key of ["workflow", "kind", "identifier", "offset"] as const) {
    const value = query[key];
    if (value !== undefined) q.set(key, String(value));
  }
  const search = q.toString();
  return search ? `?${search}` : "";
}

/** GET one page of a history route, as the signed-in person, as the JSON object it answers. */
async function readHistory(path: string): Promise<Record<string, unknown>> {
  const response = await call(path);
  if (!response.ok) {
    throw await refusedHistoryRead(response);
  }
  return readObject(response);
}

/** The page every history read answers with: what it was read for, and how much of it this is. */
export interface HistoryPage {
  /** The deployment the backend answered for, as it names it; null when it named none. */
  deployment: string | null;
  /** How many rows this page holds. */
  returned: number | null;
  /** true: the history holds more than this page; `offset + returned` reads on. null: not said. */
  truncated: boolean | null;
  /** The most rows one page returns. */
  pageSize: number | null;
  /** Where this page starts, newest first. */
  offset: number | null;
}

function historyPage(raw: Record<string, unknown>): HistoryPage {
  return {
    deployment: strOrNull(raw.deployment),
    returned: numOrNull(raw.returned),
    truncated: boolOrNull(raw.truncated),
    pageSize: numOrNull(raw.page_size),
    offset: numOrNull(raw.offset),
  };
}

/** A tool one approval version bound, with the binding live when the version came into force. */
export interface ApprovalVersionTool {
  kind: string | null;
  identifier: string | null;
  /** The contract digest the version bound the tool under. */
  contractDigest: string | null;
  /** The binding live then: when it was bound, by whom (null: no binder on record), released and invalidated. */
  boundAt: string | null;
  boundBy: string | null;
  releasedAt: string | null;
  invalidatedAt: string | null;
  invalidationReason: string | null;
}

/** One recorded version of a workflow approval (athena-backend ApprovalVersion). */
export interface ApprovalVersion {
  /** The version's id: the one Achilles' gate route names. */
  version: string | null;
  workflow: string | null;
  /** The approval's digest; null once withdrawn. */
  digest: string | null;
  withdrawn: boolean | null;
  inForceFrom: string | null;
  /** The next version's in_force_from; null while no later version is recorded. */
  inForceUntil: string | null;
  recordedAt: string | null;
  /**
   * Who declared this version, once Athena-Backend records it (`declared_by`, added by
   * a later backend change). null when it serves none: the field absent, or null.
   */
  declaredBy: string | null;
  tools: ApprovalVersionTool[];
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

export interface ApprovalHistory extends HistoryPage {
  /** The `?workflow=` the backend answered for; null: every approval's. */
  workflow: string | null;
  versions: ApprovalVersion[];
  /** How many versions are recorded, whether or not all were returned. */
  versionCount: number | null;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function approvalVersionTool(raw: Record<string, unknown>): ApprovalVersionTool {
  return {
    kind: strOrNull(raw.kind),
    identifier: strOrNull(raw.identifier),
    contractDigest: strOrNull(raw.contract_digest),
    boundAt: strOrNull(raw.bound_at),
    boundBy: strOrNull(raw.bound_by),
    releasedAt: strOrNull(raw.released_at),
    invalidatedAt: strOrNull(raw.invalidated_at),
    invalidationReason: strOrNull(raw.invalidation_reason),
  };
}

function approvalVersion(raw: Record<string, unknown>): ApprovalVersion {
  const unreadable: UnreadableRows = {};
  return {
    version: strOrNull(raw.version),
    workflow: strOrNull(raw.workflow),
    digest: strOrNull(raw.digest),
    withdrawn: boolOrNull(raw.withdrawn),
    inForceFrom: strOrNull(raw.in_force_from),
    inForceUntil: strOrNull(raw.in_force_until),
    recordedAt: strOrNull(raw.recorded_at),
    declaredBy: strOrNull(raw.declared_by),
    tools: rowsOf(raw.tools, unreadable, "tools").map(approvalVersionTool),
    ...withUnreadable(unreadable),
  };
}

/**
 * Every recorded version of a deployment's workflow approvals -- or of one workflow's
 * (`workflow`) -- newest first, one page from `offset`. A GET only.
 */
export async function approvalHistory(uuid: string, filters: Pick<HistoryQuery, "workflow" | "offset"> = {}): Promise<ApprovalHistory> {
  const query = historySearch({ workflow: filters.workflow, offset: filters.offset });
  const raw = await readHistory(`/api/assurance/deployments/${encodeURIComponent(uuid)}/approval-history/${query}`);
  const unreadable: UnreadableRows = {};
  return {
    ...historyPage(raw),
    workflow: strOrNull(raw.workflow),
    versions: rowsOf(raw.versions, unreadable, "versions").map(approvalVersion),
    versionCount: numOrNull(raw.version_count),
    ...withUnreadable(unreadable),
  };
}

/** One tool contract recorded for a registration (athena-backend ToolContract, append-only). */
export interface ToolContractRecord {
  kind: string | null;
  identifier: string | null;
  digest: string | null;
  /** The canonical descriptor as recorded, verbatim; null when none was served. */
  contract: Record<string, unknown> | null;
  recordedAt: string | null;
  /** When the registration's next contract was recorded; null while none later is. */
  supersededAt: string | null;
  /** The registration's contract in force now; null: the tool is no longer registered. */
  currentDigest: string | null;
  /** Whether this row is the contract in force now. */
  inForce: boolean | null;
}

export interface ToolContractHistory extends HistoryPage {
  /** The `?kind=` and `?identifier=` the backend answered for; null: not narrowed by it. */
  kind: string | null;
  identifier: string | null;
  contracts: ToolContractRecord[];
  contractCount: number | null;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function toolContractRecord(raw: Record<string, unknown>): ToolContractRecord {
  const contract = raw.contract;
  return {
    kind: strOrNull(raw.kind),
    identifier: strOrNull(raw.identifier),
    digest: strOrNull(raw.digest),
    contract: contract && typeof contract === "object" && !Array.isArray(contract) ? (contract as Record<string, unknown>) : null,
    recordedAt: strOrNull(raw.recorded_at),
    supersededAt: strOrNull(raw.superseded_at),
    currentDigest: strOrNull(raw.current_digest),
    inForce: boolOrNull(raw.in_force),
  };
}

/**
 * Every tool contract recorded on a deployment -- or for one registration (`kind`,
 * `identifier`) -- newest first, one page from `offset`, for every tool, whether or
 * not an approval binds it. A GET only.
 */
export async function toolContractHistory(
  uuid: string,
  filters: Pick<HistoryQuery, "kind" | "identifier" | "offset"> = {},
): Promise<ToolContractHistory> {
  const query = historySearch({ kind: filters.kind, identifier: filters.identifier, offset: filters.offset });
  const raw = await readHistory(`/api/assurance/deployments/${encodeURIComponent(uuid)}/tool-contracts/${query}`);
  const unreadable: UnreadableRows = {};
  return {
    ...historyPage(raw),
    kind: strOrNull(raw.kind),
    identifier: strOrNull(raw.identifier),
    contracts: rowsOf(raw.contracts, unreadable, "contracts").map(toolContractRecord),
    contractCount: numOrNull(raw.contract_count),
    ...withUnreadable(unreadable),
  };
}

/** One binding of an approval or a claim to a tool contract, live or released (athena-backend ToolContractBinding). */
export interface ToolContractBindingRecord {
  /** "workflow" (an approval) or "claim" (an assurance claim), as served. */
  subject: string | null;
  workflow: string | null;
  claimFingerprint: string | null;
  kind: string | null;
  identifier: string | null;
  /** The contract digest it was bound under. */
  contractDigest: string | null;
  /** The contract in force now; null: the tool is no longer registered. */
  currentDigest: string | null;
  /** Not released. */
  live: boolean | null;
  /** For a live binding, whether the contract moved or the tool left; null on a released one, which holds nothing. */
  superseded: boolean | null;
  boundAt: string | null;
  /** null: no binder on record (bound by code, or the account is gone). */
  boundBy: string | null;
  releasedAt: string | null;
  /** When the invalidation engine first found it superseded, and why; null when it never has. */
  invalidatedAt: string | null;
  invalidationReason: string | null;
}

export interface ToolContractBindings extends HistoryPage {
  kind: string | null;
  identifier: string | null;
  bindings: ToolContractBindingRecord[];
  bindingCount: number | null;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function toolContractBindingRecord(raw: Record<string, unknown>): ToolContractBindingRecord {
  return {
    subject: strOrNull(raw.subject),
    workflow: strOrNull(raw.workflow),
    claimFingerprint: strOrNull(raw.claim_fingerprint),
    kind: strOrNull(raw.kind),
    identifier: strOrNull(raw.identifier),
    contractDigest: strOrNull(raw.contract_digest),
    currentDigest: strOrNull(raw.current_digest),
    live: boolOrNull(raw.live),
    superseded: boolOrNull(raw.superseded),
    boundAt: strOrNull(raw.bound_at),
    boundBy: strOrNull(raw.bound_by),
    releasedAt: strOrNull(raw.released_at),
    invalidatedAt: strOrNull(raw.invalidated_at),
    invalidationReason: strOrNull(raw.invalidation_reason),
  };
}

/**
 * Every binding of an approval or a claim to a tool contract on a deployment -- or on
 * one registration -- live, released and invalidated alike, newest first, one page
 * from `offset`. A GET only.
 */
export async function toolContractBindings(
  uuid: string,
  filters: Pick<HistoryQuery, "kind" | "identifier" | "offset"> = {},
): Promise<ToolContractBindings> {
  const query = historySearch({ kind: filters.kind, identifier: filters.identifier, offset: filters.offset });
  const raw = await readHistory(`/api/assurance/deployments/${encodeURIComponent(uuid)}/tool-contract-bindings/${query}`);
  const unreadable: UnreadableRows = {};
  return {
    ...historyPage(raw),
    kind: strOrNull(raw.kind),
    identifier: strOrNull(raw.identifier),
    bindings: rowsOf(raw.bindings, unreadable, "bindings").map(toolContractBindingRecord),
    bindingCount: numOrNull(raw.binding_count),
    ...withUnreadable(unreadable),
  };
}

/** One accepted change of the deployment's decision (athena-backend DecisionTransition). */
export interface DecisionTransitionRecord {
  revision: number | null;
  /** null: there was no decision before (the deployment's first). */
  fromDecision: string | null;
  /** null: no decision after it. */
  toDecision: string | null;
  /** What the decision was computed from; null when the writer supplied none. */
  basisDigest: string | null;
  createdAt: string | null;
  /** When a downstream consumer confirmed it; null: not yet. */
  deliveredAt: string | null;
}

export interface DecisionHistory extends HistoryPage {
  transitions: DecisionTransitionRecord[];
  transitionCount: number | null;
  /** How many rows of each list here could not be read (rowsOf); absent when every row was read. */
  unreadable?: UnreadableRows;
}

function decisionTransitionRecord(raw: Record<string, unknown>): DecisionTransitionRecord {
  return {
    revision: numOrNull(raw.revision),
    fromDecision: strOrNull(raw.from_decision),
    toDecision: strOrNull(raw.to_decision),
    basisDigest: strOrNull(raw.basis_digest),
    createdAt: strOrNull(raw.created_at),
    deliveredAt: strOrNull(raw.delivered_at),
  };
}

/**
 * Every accepted change of a deployment's decision, newest first by revision, one page
 * from `offset`: the transition log as the backend keeps it. The decision in force
 * stays decision-support's to publish. A GET only.
 */
export async function decisionHistory(uuid: string, filters: Pick<HistoryQuery, "offset"> = {}): Promise<DecisionHistory> {
  const query = historySearch({ offset: filters.offset });
  const raw = await readHistory(`/api/assurance/deployments/${encodeURIComponent(uuid)}/decision-history/${query}`);
  const unreadable: UnreadableRows = {};
  return {
    ...historyPage(raw),
    transitions: rowsOf(raw.transitions, unreadable, "transitions").map(decisionTransitionRecord),
    transitionCount: numOrNull(raw.transition_count),
    ...withUnreadable(unreadable),
  };
}

// ==== The recovery records (SPINE SP-1, the recovery screen) ====
//
// Two reads Athena-Backend serves (athena-backend assurance/recovery_record.py, routed in
// assurance/views.py), read here and nowhere else:
//
//   GET /api/assurance/deployments/<uuid>/recovery-records/   ?offset=   (a page of 50 incidents)
//   GET /api/assurance/findings/<uuid>/recovery-record/                  (one incident)
//
// An incident is a finding with a recovery record; each step is one S1 recovery state with
// the conditions that support it, each with its witness, its gaps, restrictions and release,
// the coverage it rests on, its residual uncertainty with the sources of each item, and the
// owner's acceptance as recorded. Each read goes as the signed-in person, like every read
// above, so the backend's per-user access applies and a deployment or finding the person
// cannot read is its 404, exactly as one that does not exist. GET only: the finding route
// also takes a POST there (the next steps, the owner's acceptance), and this server relays
// none -- the screen writes, accepts and offers nothing.
//
// Read whole or not at all: an incident, a step, or an item of a step's lists that is not
// what the backend serves is not dropped -- a step left out, or a gap, would read as one
// the record does not have -- and the read is answered as unavailable instead. A field the
// backend did not serve is null, never an empty list or a false.

/** A recovery record this server cannot read whole: answered as unavailable, never shown in part. */
function recoveryUnreadable(what: string): ControlPlaneUnavailable {
  return new ControlPlaneUnavailable(
    `the Athena control plane answered a recovery record whose ${what} cannot be read whole, so none of it is shown`,
  );
}

/** A plain object, or a refusal naming `what`. */
function recoveryObject(raw: unknown, what: string): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw recoveryUnreadable(what);
  return raw as Record<string, unknown>;
}

/** A list read whole by `read`: null when the backend served none, a refusal when it served something else. */
function recoveryList<T>(raw: unknown, what: string, read: (one: unknown) => T): T[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) throw recoveryUnreadable(what);
  return raw.map(read);
}

/** A string kept exactly as served (a gap, a restriction): anything else is a refusal. */
function recoveryText(raw: unknown, what: string): string {
  if (typeof raw !== "string") throw recoveryUnreadable(what);
  return raw;
}

function coverageInterval(raw: Record<string, unknown>): CoverageInterval {
  return { start: strOrNull(raw.start), end: strOrNull(raw.end) };
}

function recoveryCoverage(raw: unknown): RecoveryCoverage | null {
  if (raw === undefined || raw === null) return null;
  const coverage = recoveryObject(raw, "coverage");
  const manifest = coverage.manifest === undefined || coverage.manifest === null ? null : recoveryObject(coverage.manifest, "coverage manifest");
  let missing: Record<string, CoverageInterval[]> | null = null;
  if (coverage.missing !== undefined && coverage.missing !== null) {
    missing = {};
    for (const [source, left] of Object.entries(recoveryObject(coverage.missing, "coverage missing"))) {
      const intervals = recoveryList(left, "coverage missing", (one) => coverageInterval(recoveryObject(one, "coverage missing")));
      if (intervals === null) throw recoveryUnreadable("coverage missing");
      missing[source] = intervals;
    }
  }
  return {
    sources: manifest === null ? null : recoveryList(manifest.sources, "coverage sources", (one): CoverageSource => {
      const source = recoveryObject(one, "coverage sources");
      return { source: strOrNull(source.source), kind: strOrNull(source.kind), ...coverageInterval(source) };
    }),
    declaredGaps: manifest === null ? null : recoveryList(manifest.gaps, "coverage gaps", (one): CoverageGap => {
      const gap = recoveryObject(one, "coverage gaps");
      return { kind: strOrNull(gap.kind), subject: strOrNull(gap.subject), detail: strOrNull(gap.detail), ...coverageInterval(gap) };
    }),
    observedSources: numOrNull(coverage.observed_sources),
    requiredSources: numOrNull(coverage.required_sources),
    complete: boolOrNull(coverage.complete),
    missing,
    unknownInventory: recoveryList(coverage.unknown_inventory, "coverage unknown inventory", (one) => recoveryText(one, "coverage unknown inventory")),
  };
}

function recoveryCondition(raw: unknown): RecoveryCondition {
  const condition = recoveryObject(raw, "conditions");
  const witness = condition.witness === undefined || condition.witness === null ? null : recoveryObject(condition.witness, "witness");
  return {
    condition: strOrNull(condition.condition),
    witness: witness === null ? null : { kind: strOrNull(witness.kind), ref: strOrNull(witness.ref) },
  };
}

function residualUncertainty(raw: unknown): ResidualUncertainty {
  const item = recoveryObject(raw, "residual uncertainty");
  return {
    statement: strOrNull(item.statement),
    sources: recoveryList(item.sources, "residual uncertainty sources", (one) => {
      const source = recoveryObject(one, "residual uncertainty sources");
      return { kind: strOrNull(source.kind), ref: strOrNull(source.ref) };
    }),
  };
}

// ---- the incident's scope (SPINE SP-3), on the recovery reads and on a read of its own ----
//
// Athena-Backend keeps what an incident is believed to have affected as numbered
// revisions (athena-backend assurance/incident_scope.py). Each recovery step names the
// revision it was taken under, and both recovery reads carry, beside what they always
// did: the incident's current revision and every item a revision added and a later one
// removed (`scope_revision`, `scope_removed`); and on each step its own revision, what
// about the scope keeps it short of its recorded state now, what its scope gained and
// lost, and what its row recorded (`scope_revision`, `scope_gaps`, `scope_items`,
// `recorded`). One more read serves every revision of one incident:
//
//   GET /api/assurance/findings/<uuid>/scope-revisions/
//
// GET only, as the signed-in person. That route also takes a POST (the next revision);
// this server relays none.
//
// What is not known stays not known. `scope_removed`, `scope_items.added` and
// `scope_items.removed`, and a revision's `added` and `removed`, are null where the
// backend cannot establish them (no scope declared, a revision it cannot read): each
// stays null here, never an empty list, which would say nothing was added or removed.
// And a backend from before the scope was versioned serves none of these fields: the
// `scope` block is then left out altogether, so the screen can say "not reported".
//
// Read with caution, row by row (shared/unreadable-rows.ts). The recovery record's own
// lists above stay whole-or-nothing, as they were. The scope's lists do not: a row of
// one that cannot be read is counted in the block's `unreadable` and said on the screen,
// and can never fail the record it rides on or throw.

/** The keys a step carries its scope in, and those an incident does: any one served means the backend reports the scope. */
const STEP_SCOPE_KEYS = ["scope_revision", "scope_gaps", "scope_items", "recorded"];
const INCIDENT_SCOPE_KEYS = ["scope_revision", "scope_removed"];

/** A list of the scope's rows read by `read`: null when the backend served none, each unreadable row counted under `list`. */
function scopeRows<T>(raw: unknown, unreadable: UnreadableRows, list: string, read: (row: Record<string, unknown>) => T): T[] | null {
  if (raw === undefined || raw === null) return null;
  return rowsOf(raw, unreadable, list).map(read);
}

/** A list of the scope's words: null when the backend served none, each element that is not text counted under `list`. */
function scopeTexts(raw: unknown, unreadable: UnreadableRows, list: string): string[] | null {
  if (raw === undefined || raw === null) return null;
  return textsOf(raw, unreadable, list);
}

/**
 * A value the backend serves as a record (`scope_items`, `recorded`): null when it
 * served none; and when it served something that is not a record, null with
 * `unreadable[name]` saying so, so it reads as unread and never as absent.
 */
function scopeRecord(raw: unknown, unreadable: UnreadableRows, name: string): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  unreadable[name] = NOT_A_LIST;
  return null;
}

function scopeItemRef(raw: Record<string, unknown>): ScopeItemRef {
  return { kind: strOrNull(raw.kind), ref: strOrNull(raw.ref) };
}

function scopeItem(raw: Record<string, unknown>): ScopeItem {
  return { ...scopeItemRef(raw), assetKind: strOrNull(raw.asset_kind) };
}

function scopeRemovedItem(raw: Record<string, unknown>): ScopeRemovedItem {
  return {
    ...scopeItemRef(raw),
    added: numOrNull(raw.added),
    removed: numOrNull(raw.removed),
    removedBy: strOrNull(raw.removed_by),
    reason: strOrNull(raw.reason),
  };
}

/** What a step says of its scope, or null when the backend served none of it for this step. */
function stepScope(step: Record<string, unknown>): StepScope | null {
  if (!STEP_SCOPE_KEYS.some((key) => key in step)) return null;
  const unreadable: UnreadableRows = {};
  const items = scopeRecord(step.scope_items, unreadable, "scopeItems");
  const recorded = scopeRecord(step.recorded, unreadable, "recorded");
  const added = (row: Record<string, unknown>): ScopeAddedItem => ({
    ...scopeItemRef(row),
    revision: numOrNull(row.revision),
    coveredBy: scopeRows(row.covered_by, unreadable, "added.coveredBy", scopeItemRef),
  });
  const held: ScopeRecorded | null = recorded === null ? null : {
    state: strOrNull(recorded.state),
    gaps: scopeTexts(recorded.gaps, unreadable, "recorded.gaps"),
    release: strOrNull(recorded.release),
  };
  return {
    revision: numOrNull(step.scope_revision),
    gaps: scopeTexts(step.scope_gaps, unreadable, "gaps"),
    added: items === null ? null : scopeRows(items.added, unreadable, "added", added),
    removed: items === null ? null : scopeRows(items.removed, unreadable, "removed", scopeRemovedItem),
    recorded: held,
    ...withUnreadable(unreadable),
  };
}

/** What a recovery record says of its incident's scope, or null when the backend served none of it. */
function incidentScope(incident: Record<string, unknown>): IncidentScope | null {
  if (!INCIDENT_SCOPE_KEYS.some((key) => key in incident)) return null;
  const unreadable: UnreadableRows = {};
  return {
    revision: numOrNull(incident.scope_revision),
    removed: scopeRows(incident.scope_removed, unreadable, "removed", scopeRemovedItem),
    ...withUnreadable(unreadable),
  };
}

function scopeRevision(raw: Record<string, unknown>): ScopeRevision {
  const unreadable: UnreadableRows = {};
  return {
    ref: strOrNull(raw.ref),
    revision: numOrNull(raw.revision),
    supersedes: numOrNull(raw.supersedes),
    current: boolOrNull(raw.current),
    items: scopeRows(raw.items, unreadable, "items", scopeItem),
    added: scopeRows(raw.added, unreadable, "added", scopeItemRef),
    removed: scopeRows(raw.removed, unreadable, "removed", scopeItemRef),
    reason: strOrNull(raw.reason),
    evidence: scopeRows(raw.evidence, unreadable, "evidence", (one): ScopeEvidence => ({
      uuid: strOrNull(one.uuid), classification: strOrNull(one.classification),
    })),
    declaredBy: strOrNull(raw.declared_by),
    declaredAt: strOrNull(raw.declared_at),
    ...withUnreadable(unreadable),
  };
}

/**
 * Every revision of one incident's scope, oldest first as served, and the number of
 * the current one. A GET only: the backend's POST on this route (the next revision) is
 * not relayed. A row that cannot be read is counted, never thrown; an answer that is
 * not a JSON object is unavailability (503), like every read here.
 */
export async function findingScope(uuid: string): Promise<FindingScope> {
  const response = await call(`/api/assurance/findings/${encodeURIComponent(uuid)}/scope-revisions/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const raw = await readObject(response);
  const unreadable: UnreadableRows = {};
  return {
    deployment: strOrNull(raw.deployment),
    finding: strOrNull(raw.finding),
    current: numOrNull(raw.current),
    revisions: scopeRows(raw.revisions, unreadable, "revisions", scopeRevision),
    ...withUnreadable(unreadable),
  };
}

// ---- declaring an incident's next scope revision (SPINE SP-3; DASH-DECLARE) ----
//
// The write is the backend's own: POST /api/assurance/findings/<uuid>/scope-revisions/,
// admin-only there and recorded as the signed-in person, with the body exactly
// `{items, reason, evidence}` (athena-backend assurance/views.py scope_revisions,
// assurance/incident_scope.py declare). What a revision is declared FROM is read first,
// in one answer, from routes the backend already serves:
//
//   GET /api/assurance/findings/<uuid>/                          the incident's deployment and its own evidence
//   GET /api/assurance/assets/?deployment=<uuid>                 the deployment's assets, every page
//   GET /api/assurance/deployments/<uuid>/approved-workflows/    its approved workflows
//   GET /api/assurance/findings/<uuid>/scope-revisions/          the current revision, to say what changes
//
// Never a stop, and nothing a stop waits on.

/** A deployment's id as it may be put in a read's path: letters, digits, '-' and '_' (the backend's are uuids). */
const PATH_ID = /^[0-9A-Za-z][0-9A-Za-z_-]*$/;

function assetChoice(raw: Record<string, unknown>): { deployment: string | null; choice: ScopeAssetChoice | null } {
  const uuid = strOrNull(raw.uuid);
  return {
    deployment: strOrNull(raw.deployment_uuid),
    choice: uuid === null || !UUID_REF.test(uuid) ? null : {
      uuid, name: strOrNull(raw.name), kind: strOrNull(raw.kind), kindLabel: strOrNull(raw.kind_label), identifier: strOrNull(raw.identifier),
    },
  };
}

function evidenceChoice(raw: Record<string, unknown>): ScopeEvidenceChoice | null {
  const uuid = strOrNull(raw.uuid);
  if (uuid === null || !UUID_REF.test(uuid)) return null;
  return {
    uuid, classification: strOrNull(raw.classification), classificationLabel: strOrNull(raw.classification_label),
    summary: strOrNull(raw.summary), source: strOrNull(raw.source),
  };
}

/** Whether two ids name the same record: case and hyphens aside, as the backend serves a uuid's canonical form. */
function sameId(one: string, other: string): boolean {
  const canonical = (id: string) => id.toLowerCase().replace(/-/g, "");
  return canonical(one) === canonical(other);
}

/** Count `n` more rows of `list` that could not be read, beside whatever rowsOf counted. */
function countUnread(unreadable: UnreadableRows, list: string, n: number): void {
  if (n <= 0 || unreadable[list] === NOT_A_LIST) return;
  const held = unreadable[list];
  unreadable[list] = (typeof held === "number" ? held : 0) + n;
}

/** The revision a new one would supersede, from the scope's read: its number and items, or why they are not known. */
function currentOf(scope: FindingScope, unreadable: UnreadableRows): ScopeCurrent {
  const unread = scope.revisions === null ? NOT_A_LIST : scope.unreadable?.revisions;
  if (unread !== undefined) unreadable.revisions = unread;
  // Revisions that could not be read whole say nothing of which is current, nor that none is declared.
  if (scope.revisions === null || unread !== undefined) return { revision: scope.current, items: null };
  if (scope.current === null) return scope.revisions.length === 0 ? { revision: null, items: [] } : { revision: null, items: null };
  const current = scope.revisions.find((one) => one.revision === scope.current) ?? null;
  if (current === null) return { revision: scope.current, items: null };
  if (current.unreadable?.items !== undefined) unreadable["current.items"] = current.unreadable.items;
  return { revision: scope.current, items: current.items };
}

/**
 * What an incident's next scope revision can be declared from: the deployment's own
 * assets and approved workflows, the incident's own evidence, and the current revision.
 * Reads only, as the signed-in person, under the read deadline of the route that serves
 * it. A row that cannot be read is counted under its list, never offered; an asset the
 * backend answers for another deployment is counted and never offered either.
 */
export async function scopeChoices(uuid: string): Promise<ScopeChoices> {
  const response = await call(`/api/assurance/findings/${encodeURIComponent(uuid)}/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const finding = await readObject(response);
  const deployment = strOrNull(finding.deployment_uuid);
  if (deployment === null || !PATH_ID.test(deployment)) {
    throw new ControlPlaneUnavailable(
      "the Athena control plane answered this finding without a deployment id it issues, so what its scope can be declared from is not known",
    );
  }
  const unreadable: UnreadableRows = {};
  const evidence = rowsOf(finding.evidence, unreadable, "evidence").map(evidenceChoice);
  countUnread(unreadable, "evidence", evidence.filter((one) => one === null).length);

  const query = queryString({ deployment });
  const [assetRows, workflows, scope] = await Promise.all([
    pagedRows(`/api/assurance/assets/${query}`, { whole: true }),
    approvedWorkflows(deployment),
    findingScope(uuid),
  ]);
  const assets = rowsOf(assetRows, unreadable, "assets").map(assetChoice);
  const ours = assets.filter((one) => one.deployment !== null && sameId(one.deployment, deployment));
  countUnread(unreadable, "assets", ours.filter((one) => one.choice === null).length);
  if (workflows.unreadable?.approved !== undefined) unreadable.workflows = workflows.unreadable.approved;
  const slugs = workflows.approved.map((one): ScopeWorkflowChoice | null => (SLUG_REF.test(one.slug) ? { slug: one.slug, name: strOrNull(one.name) } : null));
  countUnread(unreadable, "workflows", slugs.filter((one) => one === null).length);
  return {
    deployment,
    finding: strOrNull(finding.uuid),
    assets: ours.map((one) => one.choice).filter((one): one is ScopeAssetChoice => one !== null),
    assetsElsewhere: assets.length - ours.length,
    workflows: slugs.filter((one): one is ScopeWorkflowChoice => one !== null),
    workflowsWhole: workflows.truncated === null ? null : !workflows.truncated,
    evidence: evidence.filter((one): one is ScopeEvidenceChoice => one !== null),
    current: currentOf(scope, unreadable),
    ...withUnreadable(unreadable),
  };
}

/** How long a refusal's body may take to arrive once its headers have, and how much of it is read: past either, it has no code. */
const REFUSAL_BODY_MS = 5_000;
const REFUSAL_BODY_BYTES = 64 * 1024;

/**
 * A refusal's code, read from its body within REFUSAL_BODY_MS and REFUSAL_BODY_BYTES: a
 * short identifier, or null. Past either bound the body is cancelled, which abandons the
 * backend's answer. Its detail is never kept.
 */
export async function refusalCode(response: Response): Promise<string | null> {
  const stream = response.body;
  if (stream === null) return null;
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((settle) => {
    timer = setTimeout(() => settle("late"), REFUSAL_BODY_MS);
  });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), late]);
      if (next === "late" || (!next.done && size + next.value.byteLength > REFUSAL_BODY_BYTES)) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      if (next.done) break;
      chunks.push(next.value);
      size += next.value.byteLength;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  let payload: unknown = null;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
  const code = objOf(payload).code;
  return typeof code === "string" && REFUSAL_CODE.test(code) ? code : null;
}

/**
 * What became of a declared revision: recorded (201); refused, with the backend's
 * status and its code (null when it named none this console reads); or sent and not
 * known -- no answer came, or one that is neither a recording nor a refusal (a 5xx, a
 * 2xx that is not 201), so it may have been recorded.
 */
export type ScopeDeclared =
  | { ok: true }
  | { ok: false; refused: true; status: 400 | 403 | 404 | 409; code: string | null }
  | { ok: false; refused: false; status: number | null };

/**
 * Declare the next revision of an incident's scope: the backend's POST, as the
 * signed-in person, with exactly `{items, reason, evidence}`. Never a stop. The answer's
 * body is not read on a recording (the screen reads the scope again), and on a refusal
 * only its code is: the backend's detail is never passed on. A person with no sign-in
 * the backend takes is ControlPlaneSignInRequired, raised before anything is recorded.
 */
export async function declareScope(uuid: string, declared: DeclareScopeBody): Promise<ScopeDeclared> {
  let response: Response;
  try {
    response = await call(`/api/assurance/findings/${encodeURIComponent(uuid)}/scope-revisions/`, {
      method: "POST",
      body: JSON.stringify({
        items: declared.items.map((item) => ({ kind: item.kind, ref: item.ref })),
        reason: declared.reason,
        evidence: [...declared.evidence],
      }),
    });
  } catch (cause) {
    // Sent, and no answer came back: it may have been recorded.
    if (cause instanceof ControlPlaneUnanswered) return { ok: false, refused: false, status: null };
    throw cause;
  }
  if (response.status === 201) {
    void response.body?.cancel().catch(() => undefined);
    return { ok: true };
  }
  if (response.status === 400 || response.status === 403 || response.status === 404 || response.status === 409) {
    return { ok: false, refused: true, status: response.status, code: await refusalCode(response) };
  }
  void response.body?.cancel().catch(() => undefined);
  if (response.status === 401) {
    // Not taken: the person's renewed token was refused too. Never passed on as a 401.
    throw new ControlPlaneSignInRequired("Athena-Backend did not take your sign-in for this declaration (it answered 401): sign in to it again");
  }
  return { ok: false, refused: false, status: response.status };
}

function recoveryStep(raw: unknown): RecoveryStep {
  const step = recoveryObject(raw, "steps");
  const scope = stepScope(step);
  return {
    ref: strOrNull(step.ref),
    version: numOrNull(step.version),
    state: strOrNull(step.state),
    reopens: strOrNull(step.reopens),
    conditions: recoveryList(step.conditions, "conditions", recoveryCondition),
    gaps: recoveryList(step.gaps, "gaps", (one) => recoveryText(one, "gaps")),
    restrictions: recoveryList(step.restrictions, "restrictions", (one) => recoveryText(one, "restrictions")),
    release: strOrNull(step.release),
    residualUncertainty: recoveryList(step.residual_uncertainty, "residual uncertainty", residualUncertainty),
    coverage: recoveryCoverage(step.coverage),
    acceptedBy: strOrNull(step.accepted_by),
    acceptedUntil: strOrNull(step.accepted_until),
    recordedBy: strOrNull(step.recorded_by),
    recordedAt: strOrNull(step.recorded_at),
    ...(scope === null ? {} : { scope }),
  };
}

/** What must follow an incident, as served; null for an answer that is not one: never read as nothing left to do. */
function followThrough(raw: unknown): FollowThrough | null {
  const told = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (typeof told.declared !== "boolean" || !Array.isArray(told.lists) || told.declared !== told.lists.length > 0) return null;
  const unread: UnreadableRows = {};
  const lists: FollowThroughList[] = [];
  for (const list of rowsOf(told.lists, unread, "lists")) {
    const answers = Object.fromEntries(FOLLOW_THROUGH_ANSWERS.map((answer) => [answer, numOrNull(list[answer])])) as FollowThroughList["answers"], odd: UnreadableRows = {};
    const lines = rowsOf(list.unanswered, odd, "unanswered").map((line) => ({ id: strOrNull(line.id), text: strOrNull(line.text) })), nameless = typeof odd.unanswered === "number" ? odd.unanswered : 0;
    // A line that cannot be read is still one that nobody answered: it stays, without a name.
    lists.push({ key: strOrNull(list.key), version: numOrNull(list.version), answers, unanswered: Array.isArray(list.unanswered) ? [...lines, ...Array.from({ length: nameless }, () => ({ id: null, text: null }))] : null });
  }
  if (unread.lists !== undefined) return null;
  return { declared: told.declared, lists };
}

function recoveryIncident(raw: unknown): RecoveryIncident {
  const incident = recoveryObject(raw, "incidents");
  const current = incident.current === undefined || incident.current === null ? null : recoveryObject(incident.current, "current step");
  const steps = recoveryList(incident.steps, "steps", recoveryStep);
  if (steps === null) throw recoveryUnreadable("steps");
  const scope = incidentScope(incident);
  return {
    finding: strOrNull(incident.finding),
    title: strOrNull(incident.title),
    severity: strOrNull(incident.severity),
    current: current === null ? null : { version: numOrNull(current.version), state: strOrNull(current.state), release: strOrNull(current.release) },
    steps,
    ...(scope === null ? {} : { scope }),
    ...(incident.follow_through === undefined ? {} : { followThrough: followThrough(incident.follow_through) }),
  };
}

/**
 * One page of a deployment's recovery records, from `offset`: each incident with every
 * step, oldest first, and how many incidents there are. A GET only.
 */
export async function recoveryRecords(uuid: string, filters: Pick<HistoryQuery, "offset"> = {}): Promise<RecoveryRecords> {
  const query = historySearch({ offset: filters.offset });
  const raw = await readHistory(`/api/assurance/deployments/${encodeURIComponent(uuid)}/recovery-records/${query}`);
  const incidents = recoveryList(raw.incidents, "list of incidents", recoveryIncident);
  if (incidents === null) throw recoveryUnreadable("list of incidents");
  return { ...historyPage(raw), incidents, incidentCount: numOrNull(raw.incident_count) };
}

/** One incident's recovery record, read by its finding: every step, oldest first. A GET only. */
export async function findingRecoveryRecord(uuid: string): Promise<FindingRecoveryRecord> {
  const response = await call(`/api/assurance/findings/${encodeURIComponent(uuid)}/recovery-record/`);
  if (!response.ok) {
    throw await refusedRead(response);
  }
  const raw = await readObject(response);
  return { deployment: strOrNull(raw.deployment), ...recoveryIncident(raw) };
}
