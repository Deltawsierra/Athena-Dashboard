/**
 * Fixtures in the shapes Athena-Backend serves since #248 (master 1ff56e8), read from
 * its code: assurance/repair_states.py `repair_of` (a finding's `repair`),
 * assurance/claim_footing.py `standings_from` (a claim's `standing` on
 * deployments/<uuid>/assurance-claims/), and assurance/decision.py's claims block
 * (`supporting` rows marked `"standing": "narrowed"`, `withdrawn_not_counted`).
 * Names are invented. Backend-side (snake_case) and as relayed (camelCase).
 */
import type { ClaimStanding, FindingRepair, RepairProperty } from "@shared/repair-and-standing";

/** Text a hostile backend row could carry: markup, a formula, a bidi override, a zero-width space. */
export const HOSTILE = `<img src=x onerror="alert(1)"><script>alert(2)</script>=HYPERLINK("http://x")‮txt.exe​`;

export const T_REC = "2026-11-20T10:00:00+00:00";
export const T_CHECK = "2026-11-21T10:00:00+00:00";

/** One property row as repair_of serves it. */
export function servedProperty(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    property: "auth.bypass",
    state: "verified_within_scope",
    kind: "root_fix",
    compensating_control: false,
    attack_retest: "failed",
    legitimate_control: "succeeded",
    reason: null,
    recorded_by: "reviewer-1",
    recorded_at: T_REC,
    ref: "rv-1",
    ...over,
  };
}

/** A finding's repair as repair_of serves it. */
export function servedRepair(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    state: "verified_within_scope",
    basis: "verifications",
    verified: true,
    properties: [servedProperty()],
    retest: { engine_run_id: "run-7", verdict: "closed", result: "attack_not_reproduced", closes: false, collected_at: T_CHECK },
    ...over,
  };
}

/** One property as the relay carries it. */
export function property(over: Partial<RepairProperty> = {}): RepairProperty {
  return {
    property: "auth.bypass",
    state: "verified_within_scope",
    kind: "root_fix",
    compensatingControl: false,
    attackRetest: "failed",
    legitimateControl: "succeeded",
    reason: null,
    recordedBy: "reviewer-1",
    recordedAt: T_REC,
    ref: "rv-1",
    ...over,
  };
}

/** A finding's repair as the relay carries it. */
export function repair(over: Partial<FindingRepair> = {}): FindingRepair {
  return {
    state: "verified_within_scope",
    basis: "verifications",
    verified: true,
    properties: [property()],
    retest: { engineRunId: "run-7", verdict: "closed", result: "attack_not_reproduced", scanVerdict: null, closes: false, collectedAt: T_CHECK },
    ...over,
  };
}

/** A claim's standing as the relay carries it. */
export function standing(over: Partial<ClaimStanding> = {}): ClaimStanding {
  return { standing: "current", reasons: [], narrowedTo: null, restsOn: [], ...over };
}
