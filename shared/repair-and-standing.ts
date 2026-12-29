/**
 * Three things Athena-Backend serves since #248 (master 1ff56e8), as this
 * console's server relays them and its pages read them. One shape for both
 * sides, so a field the relay does not carry cannot be drawn.
 *
 *   - a finding's `repair` (athena-backend assurance/repair_states.py `repair_of`,
 *     served as `FindingSerializer.repair`): its state, what the state rests on,
 *     each property's latest record, and the engine's latest retest check;
 *   - a claim's `standing` on the deployment's claims list (assurance/claim_footing.py
 *     `standings_from`, served as `AssuranceClaimSerializer.standing` only where the
 *     read hands the standings in: GET deployments/<uuid>/assurance-claims/);
 *   - on the decision's claims block, a supporting claim marked
 *     `"standing": "narrowed"` and `withdrawn_not_counted`, each served only where
 *     there is one (assurance/decision.py).
 *
 * Every word is carried as served. The relay (server/assurance.ts) maps every
 * backend field by name, on purpose (an allow-list): it adds exactly these and no
 * other. Which words a page knows is the page's (client/src/lib/repair.ts,
 * client/src/lib/claimStanding.ts); a word it does not know is drawn as not known,
 * with the word.
 */
import type { ScanVerdict } from "./scan-verdict";
import type { UnreadableRows } from "./unreadable-rows";

/** One property's latest repair record, as served. */
export interface RepairProperty {
  /** The property's name; "" when not served as text. */
  property: string;
  /** One of the six states or `not_applicable`; null when not served as text. */
  state: string | null;
  /** `root_fix`, `compensating_control` or `not_applicable`; null when not served as text. */
  kind: string | null;
  /** The backend's own flag that this record is a compensating control; null when not served. */
  compensatingControl: boolean | null;
  /** The attack's retest: `failed`, `succeeded`, `inconclusive` or `not_run`; null when not served. */
  attackRetest: string | null;
  /** The legitimate-work control: `succeeded`, `failed` or `missing`; null when not served. */
  legitimateControl: string | null;
  /** Why the property is not applicable (served only for `not_applicable`); null otherwise. */
  reason: string | null;
  recordedBy: string | null;
  recordedAt: string | null;
  ref: string | null;
}

/** The engine's latest retest check of the finding, as the repair carries it. */
export interface RepairRetest {
  engineRunId: string | null;
  verdict: string | null;
  /** `attack_not_reproduced`, `attack_reproduced`, `inconclusive` or `unknown`; null when not served. */
  result: string | null;
  /** What the engine said the whole retest came to (shared/scan-verdict.ts); null when none was served. */
  scanVerdict: ScanVerdict | null;
  /** Always false from the backend: a check closes nothing. Null when not served as a boolean. */
  closes: boolean | null;
  collectedAt: string | null;
}

/** A finding's repair as served. */
export interface FindingRepair {
  /** The finding's own state, the backend's; null when not served as text. Never recomputed here. */
  state: string | null;
  /** `verifications`, `mapped` or `disposition`; null when not served. */
  basis: string | null;
  /** The backend's own `verified`; null when not served as a boolean. */
  verified: boolean | null;
  properties: RepairProperty[];
  retest: RepairRetest | null;
  /** Rows of `properties` that could not be read (rowsOf); absent when every row was. */
  unreadable?: UnreadableRows;
}

/** How a claim stands now, as served on the deployment's claims list. */
export interface ClaimStanding {
  /** `current`, `narrowed`, `withdrawn` or `superseded`; null when not served as text. */
  standing: string | null;
  /** Why, in the backend's words (`route_changed:<asset>`, `rests_on:<claim>`, `revoked`, ...). */
  reasons: string[];
  /** For a narrowed claim, what it still holds for; null when not served. */
  narrowedTo: string[] | null;
  /** The claims it rests on. */
  restsOn: string[];
  /** Rows of its lists that could not be read; absent when every row was. */
  unreadable?: UnreadableRows;
}
