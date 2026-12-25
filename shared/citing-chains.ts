/**
 * Which recorded authority chains cite one observed effect, as this console's server
 * carries Athena-Backend's answer (server/citing-chains.ts).
 *
 * A chain names the effect it cites; this is the other direction, asked by the effect's
 * own id because the chain list stops at the newest hundred. The counts are the
 * backend's, over every chain that cites the effect, whichever the page holds. A count
 * or a word it did not serve is null, never 0 and never filled in.
 */
import type { UnreadableRows } from "./unreadable-rows";

/** An observed effect's id: 32 lowercase hex digits, as every signed outcome is given one. */
export const OUTCOME_ID = /^[0-9a-f]{32}$/;

/** This console's code for a backend that does not route the read. */
export const CITING_CHAINS_NOT_SERVED = "citing_chains_not_served";
/** This console's code for a deployment the backend does not show this person. */
export const DEPLOYMENT_NOT_FOUND = "deployment_not_found";
export const INVALID_OUTCOME = "invalid_outcome";

/** One chain that cites the effect. */
export interface CitingChain {
  uuid: string;
  workflow: string;
  effect: string;
  verdict: string;
  /** Whether it is the chain in force for its effect; null: not said. */
  standing: boolean | null;
  recordedAt: string | null;
}

export interface CitingChains {
  effectOutcomeId: string;
  /** Whether the deployment holds an observed effect under this id; null: not said. */
  effectRecorded: boolean | null;
  /** Every chain that cites it. */
  matchingCount: number | null;
  /** Those of them in force. */
  standingCount: number | null;
  returned: number | null;
  truncated: boolean | null;
  pageSize: number | null;
  /** Newest first. */
  chains: CitingChain[];
  unreadable?: UnreadableRows;
}
