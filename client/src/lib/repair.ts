/**
 * A finding's repair in words (athena-backend #248, assurance/repair_states.py), as
 * the relay carries it (shared/repair-and-standing.ts). Every state is the backend's:
 * nothing here computes one. A word this console does not know is drawn as not
 * known, with the word as served; a field not served says so.
 *
 *   - "verified within scope" is drawn only where the backend says so -- its state
 *     AND its own `verified` -- and beside it what it rests on: the attack's retest
 *     failed (the attack no longer works) AND the legitimate-work control succeeded
 *     (ordinary work still does);
 *   - a compensating control is labelled as that, never drawn as a fix;
 *   - `inconclusive` is its own word, never a mark of success;
 *   - `not applicable` shows its recorded reason;
 *   - where the finding's older displays (its status, the closure gate's verdict) and
 *     the repair state disagree, both are said (components/Disagreement.tsx), neither
 *     picked.
 */
import type { FindingRepair, RepairProperty, RepairRetest } from "@shared/repair-and-standing";
import { NOT_SAID, SCAN_WORD_LABEL, causesInWords } from "@shared/scan-verdict";
import type { DisagreeingSide } from "@/components/Disagreement";

/** The six states and `not_applicable`, each in plain words. */
export const REPAIR_STATE_WORDS: Readonly<Record<string, string>> = {
  open: "Open: no repair is on record",
  contained: "Contained: a compensating control limits the attack; the defect is still there",
  repaired_pending_verification: "Repaired, pending verification: a fix is said to be in, and no retest has shown both that the attack no longer works and that ordinary work still does",
  verified_within_scope: "Verified within scope",
  invalidated: "Invalidated: a verification that no longer stands (the finding was seen again after it, or its disposition is invalidated)",
  incomplete: "Incomplete: the attack still works, or the legitimate-work control is missing or did not succeed",
  not_applicable: "Not applicable",
};

/** What a state is, in words; a word not known here is said as not known, with the word. */
export function repairStateWords(state: string | null): string {
  if (state === null) return "Repair state not served";
  return Object.hasOwn(REPAIR_STATE_WORDS, state) ? REPAIR_STATE_WORDS[state] : `Repair state not known: "${state}" is not a state this console knows`;
}

/** Whether a state is one this console knows. */
export function knownRepairState(state: string | null): boolean {
  return state !== null && Object.hasOwn(REPAIR_STATE_WORDS, state);
}

/** What the finding's state is read from (`basis`). */
const BASIS_WORDS: Readonly<Record<string, string>> = {
  verifications: "read from the repair verifications recorded per property",
  mapped: "mapped from what the finding has always recorded (its status and the closure gate's verdict); no repair verification is recorded",
  disposition: "read from the finding's disposition",
};

export function repairBasisWords(basis: string | null): string {
  if (basis === null) return "what it is read from is not served";
  return Object.hasOwn(BASIS_WORDS, basis) ? BASIS_WORDS[basis] : `what it is read from is not known ("${basis}")`;
}

const KIND_WORDS: Readonly<Record<string, string>> = {
  root_fix: "Root fix",
  compensating_control: "Compensating control: it limits the attack and is not a fix",
  not_applicable: "Not applicable",
};

/** Whether the record is a compensating control, by its kind or by the backend's own flag. */
export function isCompensating(p: Pick<RepairProperty, "kind" | "compensatingControl">): boolean {
  return p.kind === "compensating_control" || p.compensatingControl === true;
}

export function repairKindWords(p: Pick<RepairProperty, "kind" | "compensatingControl">): string {
  if (isCompensating(p)) return KIND_WORDS.compensating_control;
  if (p.kind === null) return "Kind not served";
  return Object.hasOwn(KIND_WORDS, p.kind) ? KIND_WORDS[p.kind] : `Kind not known ("${p.kind}")`;
}

const ATTACK_WORDS: Readonly<Record<string, string>> = {
  failed: "failed (the attack no longer works)",
  succeeded: "succeeded (the attack still works)",
  inconclusive: "inconclusive",
  not_run: "not run",
};

export function attackRetestWords(value: string | null): string {
  if (value === null) return "not served";
  return Object.hasOwn(ATTACK_WORDS, value) ? ATTACK_WORDS[value] : `not known ("${value}")`;
}

const CONTROL_WORDS: Readonly<Record<string, string>> = {
  succeeded: "succeeded (ordinary work still works)",
  failed: "failed (ordinary work broke)",
  missing: "missing (no control was run)",
};

export function legitimateControlWords(value: string | null): string {
  if (value === null) return "not served";
  return Object.hasOwn(CONTROL_WORDS, value) ? CONTROL_WORDS[value] : `not known ("${value}")`;
}

/** What "verified within scope" rests on, said beside it. */
export const VERIFIED_RESTS_ON = "the attack's retest failed (the attack no longer works) and the legitimate-work control succeeded (ordinary work still does)";

/** What a mapped "verified within scope" rests on: the closure gate's verified closure. */
export const VERIFIED_MAPPED_RESTS_ON =
  "the closure gate's verified closure: the replayed attack's effect and every variant are gone, and legitimate use is retained";

/** Whether a property's own record holds both halves of what "verified within scope" rests on. */
export function propertyHoldsVerified(p: RepairProperty): boolean {
  return p.attackRetest === "failed" && p.legitimateControl === "succeeded";
}

const RETEST_RESULT_WORDS: Readonly<Record<string, string>> = {
  attack_not_reproduced: "attack not reproduced",
  attack_reproduced: "attack reproduced",
  inconclusive: "inconclusive",
};

/** The engine's latest retest check, as the repair carries it: what it says of the attack, and that it closes nothing. */
export function repairRetestWords(retest: RepairRetest): string {
  const result = retest.result === null
    ? "what it says of the attack is not served"
    : Object.hasOwn(RETEST_RESULT_WORDS, retest.result) ? RETEST_RESULT_WORDS[retest.result] : `not known ("${retest.result}")`;
  const where = [retest.engineRunId ? `run ${retest.engineRunId}` : null, retest.collectedAt ? `collected ${retest.collectedAt}` : null]
    .filter((one) => one !== null)
    .join(", ");
  const closes = retest.closes === false
    ? "It closes nothing."
    : retest.closes === null
      ? "Whether it closes anything is not served."
      : "Served as closing something; this console draws no closure from a retest check.";
  const causes = retest.scanVerdict ? causesInWords(retest.scanVerdict) : null;
  const cameTo = retest.scanVerdict ? `${SCAN_WORD_LABEL[retest.scanVerdict.word]}${causes === null ? "" : `, ${causes}`}` : NOT_SAID;
  return `Latest engine retest check${where ? ` (${where})` : ""}: ${result}. What it came to: ${cameTo}. ${closes}`;
}

/** Whether the backend says the finding is verified within scope: its state AND its own `verified`. */
export function backendSaysVerified(repair: FindingRepair): boolean {
  return repair.state === "verified_within_scope" && repair.verified === true;
}

/** Where the repair's state and its own `verified` say different things. */
export function repairSelfDisagreement(repair: FindingRepair): DisagreeingSide[] | null {
  const stateSays = repair.state === "verified_within_scope";
  const flagSays = repair.verified === true;
  if (stateSays === flagSays) return null;
  return [
    { source: "The repair's state", says: repairStateWords(repair.state) },
    { source: "The repair's verified flag", says: repair.verified === null ? "not served" : repair.verified ? "verified" : "not verified" },
  ];
}

/** Where a property's state and its own record disagree: verified within scope on a record that does not hold it, or a compensating control drawn as verified. */
export function propertyDisagreement(p: RepairProperty): DisagreeingSide[] | null {
  if (p.state !== "verified_within_scope") return null;
  if (isCompensating(p)) {
    return [
      { source: "This property's state", says: repairStateWords(p.state) },
      { source: "Its record", says: repairKindWords(p) },
    ];
  }
  if (propertyHoldsVerified(p)) return null;
  return [
    { source: "This property's state", says: repairStateWords(p.state) },
    { source: "Its record", says: `the attack's retest ${attackRetestWords(p.attackRetest)}; the legitimate-work control ${legitimateControlWords(p.legitimateControl)}` },
  ];
}

/** What the finding's older displays say: its status and the closure gate's verdict. */
export interface OlderDisplays {
  status: string;
  closureStanding: string | null;
}

/** The closure gate's verdicts that hold back a verified closure. */
const GATE_HOLDS_BACK = new Set(["not_closable", "closed_without_retest"]);
/** The repair states that are no closure. */
const NOT_A_REPAIR = new Set(["open", "incomplete", "invalidated"]);

/**
 * Where the finding's older displays and its repair state disagree, every side; null
 * where they do not. Neither is picked: both are drawn as served.
 *   - the closure gate says verified closed, and the repair state is not verified within scope;
 *   - the repair state is verified within scope, and the gate holds a closure back;
 *   - the finding's status is closed, and the repair state is open, incomplete or invalidated.
 */
export function olderDisplaysDisagree(old: OlderDisplays, repair: FindingRepair): DisagreeingSide[] | null {
  const sides: DisagreeingSide[] = [];
  const verified = repair.state === "verified_within_scope";
  if (old.closureStanding === "verified_closed" && !verified) {
    sides.push({ source: "The closure gate", says: "verified closed" });
  } else if (verified && old.closureStanding !== null && GATE_HOLDS_BACK.has(old.closureStanding)) {
    sides.push({ source: "The closure gate", says: old.closureStanding === "not_closable" ? "its retest evidence does not carry a closure" : "closed without a retest" });
  }
  if (old.status === "closed" && repair.state !== null && NOT_A_REPAIR.has(repair.state)) {
    sides.push({ source: "The finding's status", says: "closed" });
  }
  if (sides.length === 0) return null;
  return [...sides, { source: "The repair record", says: repairStateWords(repair.state) }];
}
