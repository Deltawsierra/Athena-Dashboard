/**
 * An incident's way back to service as Athena-Backend serves it (assurance/records/recovery_reads.py):
 * where its page is, and what may be said at the top of it. Read from the answer alone, and never more
 * than the answer says.
 */
import { list, obj, text, type Doc } from "@/lib/economics";
import { whole } from "@/lib/assuranceRecords";

/** The page of the ways back; with `finding`, of that one incident's. */
export const backHref = (deployment: string, finding?: string) =>
  `/authority/back?deployment=${encodeURIComponent(deployment)}${finding === undefined ? "" : `&finding=${encodeURIComponent(finding)}`}`;

export const OPEN = "open", NOT_OPEN = "not open", NOT_KNOWN = "not known", NO_LONGER = "no longer stands";
const GATES = 8;

/** Whether a gate lets service through: open, or accepted by a named person until an end. As served, and only where both agree. */
export const passes = (gate: Doc): boolean => gate.passes === true && (gate.reads === OPEN || obj(gate.accepted) !== null);

/**
 * Whether service may be called back. `back`: it was, and that stands. `fallen`: it was, and that no
 * longer stands. `may` only where the whole answer says so: all eight gates there, each open or
 * accepted, and nothing in between. An answer that does not hold together is `not_known`, never `may`.
 */
export interface Way { is: "back" | "may" | "not_yet" | "fallen" | "not_known"; missing: string[]; open: number; accepted: number; total: number }
export function wayOf(incident: Doc): Way {
  const gates = list(incident.gates).map(obj), missing = list(incident.between_here_and_service).map((one) => text(one) ?? "something that could not be read");
  const open = gates.filter((one) => one?.reads === OPEN).length, accepted = gates.filter((one) => one !== null && one.reads !== OPEN && obj(one.accepted) !== null).length;
  const reads = text(obj(incident.service)?.reads), out = { missing, open, accepted, total: gates.length };
  const through = gates.length === GATES && gates.every((one) => one !== null && passes(one)), agrees = whole(incident.open_count) === open && whole(incident.gate_count) === gates.length;
  if (reads === NO_LONGER) return { ...out, is: "fallen" };
  if (!agrees || !Array.isArray(incident.between_here_and_service) || through !== (missing.length === 0)) return { ...out, is: "not_known" };
  if (reads === "back") return { ...out, is: through ? "back" : "not_known" };
  return { ...out, is: through ? "may" : "not_yet" };
}

export const WAY_SAYS: Record<Way["is"], string> = {
  back: "Service is back.",
  may: "Service may be called back.",
  not_yet: "Service may not be called back yet.",
  fallen: "Service was called back, and that no longer stands.",
  not_known: "Whether service may be called back is not known.",
};

/** The backend's own sentence. One that says "recovered" while the incident is not marked so is not shown. */
export function headlineOf(incident: Doc): string | null {
  const said = text(incident.headline);
  return said !== null && /\brecovered\b/i.test(said) && incident.recovered !== true ? null : said;
}
