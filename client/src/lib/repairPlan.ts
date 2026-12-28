/**
 * The plan of a repair as Athena-Backend serves it (assurance/records/repair_plans.py): where its
 * page is, and what may be said at the top of it. Read from the answer alone, and never more than
 * the answer says.
 */
import { list, obj, text, type Doc } from "@/lib/economics";

/** The page of the plans; with `finding`, of the plan for that one. */
export const repairHref = (deployment: string, finding?: string) =>
  `/authority/repairs?deployment=${encodeURIComponent(deployment)}${finding === undefined ? "" : `&finding=${encodeURIComponent(finding)}`}`;

export const STANDS = "stands", DOES_NOT_STAND = "does not stand", NOT_TRIED = "not tried";

/** What one of the two tests reads: the backend's word for it, and why. */
export interface TestRead { reads: string | null; because: string | null }
export function testOf(plan: Doc, name: "attack" | "ordinary_work"): TestRead {
  const test = obj(obj(plan.tests)?.[name]);
  return { reads: text(test?.reads), because: text(test?.because) };
}

/**
 * Whether the repair may be called done, as the backend says it. `may` only where the whole answer
 * says so: the newest version, readable, with its yes, nothing missing and both tests standing. An
 * answer that says yes and does not hold together is `not_known`, never `may`.
 */
export interface Verdict { is: "may" | "not_yet" | "not_known"; missing: string[]; open: string[] }
export function verdictOf(plan: Doc): Verdict {
  const texts = (value: unknown) => list(value).map((one) => text(one) ?? "something that could not be read");
  const missing = texts(plan.missing), open = texts(plan.still_open);
  if (plan.may_be_called_done === false) return { is: "not_yet", missing, open };
  const whole = plan.may_be_called_done === true && plan.newest === true && plan.readable === true && Array.isArray(plan.missing) && missing.length === 0 && Array.isArray(plan.still_open)
    && obj(plan.yes) !== null && testOf(plan, "attack").reads === STANDS && testOf(plan, "ordinary_work").reads === STANDS;
  return { is: whole ? "may" : "not_known", missing, open };
}

export const SAYS: Record<Verdict["is"], string> = {
  may: "This repair may be called done.",
  not_yet: "This repair may not be called done yet.",
  not_known: "Whether this repair may be called done is not known.",
};
