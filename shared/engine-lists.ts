/**
 * What this console's server and its pages share of the engine's own lists (server/engine-lists.ts):
 * the codes that say why one is not in hand, and what became of a write.
 */
export const ENGINE_LISTS = ["kept", "value-sources", "ai-routes", "exposed-persons", "assistant-reach", "alert-policy", "log-batches"] as const;
export type EngineList = (typeof ENGINE_LISTS)[number];

export const ENGINE_NOT_CONFIGURED = "engine_not_configured";
export const ENGINE_NOT_SERVED = "engine_not_served";
export const ENGINE_REFUSED_KEY = "engine_refused_key";
export const ENGINE_LATE = "engine_late";
export const ENGINE_NO_ANSWER = "engine_no_answer";
export const ENGINE_UNREADABLE = "engine_unreadable";
/** A write the engine refused, in its words; and one whose outcome nobody can say. */
export const ENGINE_REFUSED = "engine_refused";
export const ENGINE_OUTCOME_UNKNOWN = "engine_outcome_unknown";

/** The five kinds a rule can be chosen for, the four rules, and the days the engine takes (athena-engine engine/kept.py). */
export const KEPT_KINDS = ["ai_route_requests", "gateway_records", "assistant_lists", "exposed_person_notices", "value_sources"] as const;
export const KEPT_RULES = ["keep", "shorten", "count only", "do not write"] as const;
export const KEPT_DAYS_LEAST = 7, KEPT_DAYS_MOST = 3650;
/** A shorter end reaches what is already kept only so many days after it was chosen. */
export const KEPT_GRACE_DAYS = 7;

export const PEOPLE_READ_REFUSED = "Only administrators and operators read this list or change it. Nothing was changed.";

/** What a row of the table of alerts can allow, and the longest hold two people can agree on (athena-engine engine/alert_policy.py). */
export const ALERT_KINDS = ["word_in_request", "count_over_time", "answer_shows_it", "two_sources"] as const;
export const ALERT_ACTIONS = ["note", "slow_down", "hold_address"] as const;
export const ALERT_SECONDS_MOST = 86_400;
/** What this console takes of two logs together: its own limit, below the engine's. */
export const LOGS_MOST = 80_000;
