/**
 * Athena-Backend's answers for the chains that cite one observed effect, in its own
 * wire shape (assurance/authority_chain_records.py `citing_chains`, each chain as
 * `chain_payload` serves it). Every name is invented.
 */
export const DEP = "dep-citing";
/** The id of an observed effect: 32 lowercase hex digits. */
export const EFFECT = "0123456789abcdef0123456789abcdef";
export const OTHER_EFFECT = "fedcba9876543210fedcba9876543210";
export const CITING_ROUTE = (dep: string, outcome: string) => `/api/assurance/deployments/${dep}/chain-outcomes/${outcome}/citing-chains`;

export const chain = (uuid: string, over: Record<string, unknown> = {}) => ({
  uuid, workflow: "refunds", effect: "refund issued", digest: `sha256:${"4d".repeat(32)}`, standing: true, verdict: "proven",
  basis: "demonstrated", basis_in_force: "demonstrated", signed: true, observer_engine: "achilles", outcome_id: `out-${uuid}`,
  gate_outcome_id: "gate-1", effect_outcome_id: EFFECT, route: "current", observed_at: "2026-11-02T10:00:00+00:00",
  recorded_at: "2026-11-02T10:05:00+00:00", recorded_by: "alex", source: "achilles", note: "", unproven_hops: [], broken_hops: [],
  hops: [], ...over,
});

/** The backend's whole answer for these chains; the counts are theirs unless given. */
export const citing = (chains: Array<Record<string, unknown>>, over: Record<string, unknown> = {}) => ({
  effect_outcome_id: EFFECT, effect_recorded: true, matching_count: chains.length,
  standing_count: chains.filter((one) => one?.standing === true).length, returned: chains.length, truncated: false, page_size: 100, chains, ...over,
});
