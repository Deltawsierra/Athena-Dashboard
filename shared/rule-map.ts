/**
 * The rule map in the console's shape: which records could be evidence for a part of a
 * published rule, what each leaves out, and the state each rule is in today.
 *
 * Athena-Backend works all of it out (assurance/rule_map.py). The console draws it and
 * adds nothing: no score, no count of parts done, and no word that a rule is met.
 */

/** Why the map shows nothing, or that it does. */
export type RuleMap = RuleMapOff | RuleMapUnreadable | RuleMapOn;

/** As delivered: no map is on this installation. `detail` is the backend's sentence. */
export interface RuleMapOff { state: "off"; detail: string }

/** A map is switched on and cannot be shown. No row of it is. */
export interface RuleMapUnreadable { state: "unreadable"; code: string; detail: string }

export const RULE_STATES = ["out_of_date", "not_checked", "draft", "read_by_counsel"] as const;
export type RuleState = (typeof RULE_STATES)[number];

/** Each state in a word or two, as it is written beside the rule. */
export const RULE_STATE_WORDS: Record<RuleState, string> = {
  out_of_date: "Out of date",
  not_checked: "Not checked in time",
  draft: "Draft",
  read_by_counsel: "Read by counsel",
};

export interface ComingChange { kind: string; of: string; what: string; address: string; date: string | null }

/** What a rule's text is. The words for each are the backend's (`kindSays`). */
export const RULE_KINDS = ["law", "rule", "guidance"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export interface MappedRule {
  id: string;
  name: string;
  /** Null when the map, or an older backend, does not say. */
  kind: RuleKind | null;
  /** The backend's words for the kind, or that the map does not say it; null from an older backend. */
  kindSays: string | null;
  binds: string | null;
  addresses: string[];
  version: string;
  inForceSince: string;
  lastReadOn: string;
  readAgainBy: string;
  state: RuleState;
  why: string;
  coming: ComingChange[];
  /** The sentence that we hold no evidence for any part of this rule; null when we hold some. */
  noEvidence: string | null;
}

export interface MappedRow {
  rule: string;
  number: string;
  /** The part's own title, and whether it was read at its source: null where the map or the backend does not say. */
  title: string | null;
  readAtSource: string | null;
  asks: string;
  nothingOfOurs: boolean;
  records: { what: string; howToGetIt: string }[];
  notShown: string[];
  customerDoes: string;
}

export interface MappedPeriod { rule: string; number: string; theRuleSays: string; weKeep: string }

export interface RuleMapOn {
  state: "on";
  /** What stands over the whole map: that it is a draft no lawyer has read, until one has. */
  notice: string;
  mapVersion: number;
  digest: string;
  writtenOn: string;
  signed: boolean;
  rules: MappedRule[];
  rows: MappedRow[];
  periods: MappedPeriod[];
}

export const RULE_MAP_OUTPUTS = ["pdf", "json"] as const;
export type RuleMapOutput = (typeof RULE_MAP_OUTPUTS)[number];

/** The words of a rule-map answer that is not one: the code a page tells it by. */
export const RULE_MAP_NOT_SERVED = "rule_map_not_served";
