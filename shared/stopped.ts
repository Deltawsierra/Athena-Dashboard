/**
 * What stands stopped from this console, for the line under the bar of every page (GET /api/stopped,
 * server/stopped.ts, client/src/components/HeldLine.tsx). It is a fact with a time, never a word that nothing is
 * stopped: what could not be read is said as that.
 */
export type KillSwitchStands =
  | {
    state: "engaged";
    /** When: null where no time is on record. */
    at: string | null;
    /** What `at` is: when it was pressed, or, after a restart of this server, when these settings were last changed. */
    atIs: "pressed" | "last_changed";
    /** The name of the account that did it; null where none is on record. */
    by: string | null;
  }
  | { state: "not_engaged" }
  | { state: "not_read"; why: string };

export interface Stopped {
  readAt: string;
  killSwitch: KillSwitchStands;
  /** The stops of Achilles sent from here that stand or are on their way, a sentence each (shared/product-stops.ts). */
  achilles: Array<{ customer: string | null; state: "taken" | "sent" | "sending_again"; since: string | null; pressedAt: string }>;
  /** Whether an Athena-Backend is set up: without one there is no deployment to be paused, and none is asked for. */
  deployments: boolean;
}
