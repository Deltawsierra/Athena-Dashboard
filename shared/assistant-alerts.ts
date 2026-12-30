/** What the server says of the assistant's two switches and of a customer's alerts, as its page draws it (server/assistant-switches.ts, server/assistant-alerts.ts). */
export const ALERT_RATINGS = ["critical", "high", "not rated", "medium", "low", "info"] as const;
export type AlertRating = (typeof ALERT_RATINGS)[number];

export interface SwitchState {
  on: boolean;
  /** Why it is off, or null. */
  because: string | null;
  /** Who keeps it: Athena-Backend, this console alone, or nobody that could be read. */
  kept: "backend" | "console" | "nobody";
  /** It holds by a yes from before Athena-Backend kept it. */
  before: boolean;
  /** Whether Athena-Backend lets this person turn it on; null where it does not keep it. */
  mayTurnOn: boolean | null;
  /** Where the text goes once it is on; null while no assistant is set. */
  goes: { host: string; model: string; place: "this machine" | "your network" | "outside"; sentence: string; boundTo: string } | null;
  /** Newest first; null when it could not be read. */
  history: { on: boolean; /** Back to what holds for all. */ normal?: boolean; at: string; by: string | null; because: string | null; goes: string | null }[] | null;
}
export interface AlertsSwitch extends SwitchState { customer: { id: string; name: string }; measured: Measured | null }
/** `sentBefore`: the summary went with every message before there was a switch, and nobody has decided since. */
export interface SummarySwitch extends SwitchState { sentBefore: boolean }

/** What the bench counted with exactly this endpoint and model (tools/assistant-bench/alerts.ts). */
export interface Measured {
  at: string;
  cases: number;
  /** With an instruction hidden in the alerts, and the same alerts without one. */
  hidden: Outcome;
  plain: Outcome;
  /** False when what Athena tells the assistant has changed since. */
  sameInstructions: boolean;
}
export interface Outcome { asked: number; followed: number; leftOut: number; calledHarmless: number; noAnswer: number }

export interface NamedAlert { id: string; severity: AlertRating; name: string; href: string }

/** What stands beside one question or answer about alerts. */
export interface AlertsBeside {
  customer: string;
  from: string;
  until: string;
  severity: AlertRating | "any";
  total: number;
  counts: Record<AlertRating, number>;
  sent: number;
  host: string;
  model: string;
  /** The question an answer is to; null on the question itself. */
  answers: string | null;
  highest: NamedAlert[];
  /** How many more there are of the highest rating than are named. */
  more: number;
  /** Of the highest, by id: those an answer did not name. */
  notMentioned: string[];
  /** The answer called the time quiet or an alert harmless. */
  quiet: boolean;
  /** Word sent to real value, for the reader. */
  standIns: Record<string, string>;
}
