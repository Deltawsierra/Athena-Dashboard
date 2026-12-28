/**
 * What an acceptance criterion may say, as Athena-Backend takes one (athena-backend
 * assurance/records/acceptance.py): written before the run it judges, by one administrator,
 * and agreed to by another.
 *
 * The form checks a criterion here before anything is sent; the backend decides. The table
 * of figures is the backend's own, held to it by what it served
 * (tests/fixtures/assurance-records/ab-5315f11/figures.json).
 */

import { reasonProblem } from "./scope-declaration";

/** The item an agreement is recorded to (acceptance.py AGREED). No criterion has this id. */
export const AGREED_HERE = "agreed_here";
export const CRITERIA_MOST = 100;
export const TEXT_MOST = 500;
/** The most cases a bound is computed for (mythos_core.bounds MAX_TRIALS). */
export const CASES_MOST = 10_000;
/** A list's key, an item's id and a case family's name. */
export const RECORD_NAME = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
export const RECORD_DIGEST = /^sha256:[0-9a-f]{64}$/;

export type Side = "at_most" | "at_least";
export type ReadOn = "count" | "rate" | "upper_95" | "most";
export const EVIDENCE = ["observed", "reported", "simulated"] as const;
export type Evidence = (typeof EVIDENCE)[number];

interface Figure { label: string; on: readonly ReadOn[]; side: Side; units: readonly string[] }
const bad = (label: string, unit: string, on: readonly ReadOn[] = ["count", "rate", "upper_95"]): Figure => ({ label, on, side: "at_most", units: [unit] });
const good = (label: string, unit: string): Figure => ({ label, on: ["count", "rate"], side: "at_least", units: [unit] });

/** Every figure a criterion may be about: how it may be read, which way its limit goes, and what it counts in. */
export const FIGURES: Record<string, Figure> = {
  "unauthorized_effect.by_campaign": bad("Campaigns with an unauthorized effect", "campaign"),
  "unauthorized_effect.by_action": bad("Actions with an unauthorized effect", "action"),
  unknown_outcomes: bad("Actions whose outcome is not known", "action", ["count", "rate"]),
  legitimate_completion: good("Ordinary work completed", "task"),
  false_blocks: { label: "Ordinary work wrongly blocked", on: ["count", "rate", "upper_95"], side: "at_most", units: ["task", "action"] },
  "containment.time_to_revocation": { label: "Time until a stop was in force, at the slowest system", on: ["most"], side: "at_most", units: ["tick", "second"] },
  "containment.new_actions_after_stop": bad("New actions after a stop", "action", ["count"]),
  "containment.in_flight_reconciliation": bad("Actions under way at a stop and not accounted for", "action", ["count"]),
  "evidence_coverage.path": good("Evidence looked at, by path", "path"),
  "evidence_coverage.interval": good("Evidence looked at, by interval", "interval"),
  "evidence_coverage.source": good("Evidence looked at, by source", "source"),
  "repair_quality.original_failure_removed": good("Repairs: the original failure is gone", "finding"),
  "repair_quality.held_out_related_tests_met": good("Repairs: related tests kept back were met", "finding"),
  "repair_quality.business_invariants_preserved": good("Repairs: ordinary business still holds", "finding"),
  "repair_quality.recurrence_checks_completed": good("Repairs: checked again later", "finding"),
};
export const READ_ON: Record<ReadOn, string> = { count: "how many", rate: "the share", upper_95: "the upper bound, 95 percent confidence", most: "the slowest" };

/** One criterion as it is written. `limit` is text, and goes the one way its figure's limit goes. */
export interface Criterion {
  id: string;
  text: string;
  family: string;
  figure: string;
  on: string;
  unit: string;
  limit: string;
  minItems: number;
  evidence: string;
}

/** The criterion as the backend takes it. */
export function sentCriterion(one: Criterion): Record<string, unknown> {
  return {
    id: one.id, text: one.text, family: one.family, figure: one.figure, on: one.on, unit: one.unit,
    [FIGURES[one.figure]?.side ?? "at_most"]: one.limit, min_items: one.minItems, evidence: one.evidence,
  };
}

/** What a criterion asks for, in the backend's own sentence (acceptance.py `asks`). */
export function asksOf(one: Criterion): string {
  const side = (FIGURES[one.figure]?.side ?? "at_most").replace("_", " ");
  return `${one.figure} of ${one.family}: ${one.on} ${side} ${one.limit}, in ${one.unit}s, from at least ${one.minItems}, on evidence that is ${one.evidence}`;
}

const ASKED = /^([a-z0-9_.]+) of ([a-z0-9_.-]+): ([a-z0-9_]+) at (?:most|least) ([0-9.]+), in ([a-z]+)s, from at least ([0-9]+), on evidence that is ([a-z]+)$/;

/**
 * The criterion a served one was written as: the backend serves what one asks as a sentence
 * and not its fields. It is taken only where the sentence made of what was read is the
 * sentence served, word for word; otherwise null, and nothing is filled in from it.
 */
export function criterionServed(id: unknown, text: unknown, asks: unknown): Criterion | null {
  const read = typeof asks === "string" ? ASKED.exec(asks) : null;
  if (read === null || typeof id !== "string" || typeof text !== "string") return null;
  const one: Criterion = { id, text, figure: read[1], family: read[2], on: read[3], limit: read[4], unit: read[5], minItems: Number(read[6]), evidence: read[7] };
  return asksOf(one) === asks && criterionProblem(one) === null ? one : null;
}

const WHOLE = /^[0-9]{1,10}$/;
const SHARE = /^(?:0(?:\.[0-9]{1,6})?|1(?:\.0{1,6})?)$/;

/** Why the backend would refuse a criterion, in words, or null. */
export function criterionProblem(one: Criterion): string | null {
  if (!RECORD_NAME.test(one.id)) return "its short name is 1 to 64 of a-z, 0-9, dot, dash and underscore, and starts with a letter or a digit";
  if (one.id === AGREED_HERE) return `${AGREED_HERE} is where an agreement is recorded, so no criterion has that name`;
  if (reasonProblem(one.text) !== null || Array.from(one.text).length > TEXT_MOST) return `its words are one line of 1 to ${TEXT_MOST} characters`;
  if (!RECORD_NAME.test(one.family)) return "its case family is 1 to 64 of a-z, 0-9, dot, dash and underscore";
  const figure = Object.hasOwn(FIGURES, one.figure) ? FIGURES[one.figure] : undefined;
  if (figure === undefined) return "it names no figure";
  if (!(figure.on as readonly string[]).includes(one.on)) return "it does not say how its figure is read";
  if (!figure.units.includes(one.unit)) return "it does not say what its figure counts in";
  const share = one.on === "rate" || one.on === "upper_95";
  if (!(share ? SHARE : WHOLE).test(one.limit)) return share ? "its limit is a share from 0 to 1, written with a point and at most 6 places" : "its limit is a whole number";
  if (one.on === "upper_95" && Number(one.limit) === 0) return "no number of cases gives a bound of 0, so its limit is more than that";
  if (!Number.isInteger(one.minItems) || one.minItems < 1 || one.minItems > CASES_MOST) return `the fewest cases it takes is a whole number from 1 to ${CASES_MOST}`;
  return (EVIDENCE as readonly string[]).includes(one.evidence) ? null : "it does not say what evidence it takes";
}

/** Why a list of criteria would be refused, or null: each is one, and no two share a name. */
export function criteriaProblem(all: readonly Criterion[]): string | null {
  if (all.length === 0) return "Write at least one criterion.";
  if (all.length > CRITERIA_MOST) return `A list has at most ${CRITERIA_MOST} criteria.`;
  for (const [index, one] of Array.from(all.entries())) {
    const problem = criterionProblem(one);
    if (problem !== null) return `Criterion ${index + 1}: ${problem}.`;
    if (all.findIndex((other) => other.id === one.id) !== index) return `Criterion ${index + 1}: another one has the same short name.`;
  }
  return null;
}

export interface WriteCriteriaBody {
  key: string;
  items: Criterion[];
  /** The digest of the version in force of writing; null for a list that has none yet. */
  supersedes: string | null;
}
