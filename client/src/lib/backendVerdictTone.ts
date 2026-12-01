/**
 * The colour of a pill that carries Athena-Backend's verdict on a scan.
 *
 * The backend serves one of four verdict words (athena-backend
 * pentest/models.py, ordered READY < READY_RESTRICTED < NEEDS_REMEDIATION <
 * BLOCKED) with its own label. The pill shows those words verbatim; this only
 * chooses the colour beside them. Every collected verdict used to be drawn in
 * the tone of a completed run, so "Requires remediation" and "Not recommended
 * for production" stood in a green pill, and green beside a verdict reads as
 * approval.
 *
 * The tone follows the word the backend served, exactly as served. A word
 * this dashboard does not know -- a new verdict, another spelling, no word at
 * all -- is neutral: it is never given the tone of READY by default.
 */
import type { StatusTone } from "@/components/mythos/atoms";

const TONE_BY_VERDICT: ReadonlyMap<string, StatusTone> = new Map<string, StatusTone>([
  ["READY", "complete"],
  ["READY_RESTRICTED", "review"],
  ["NEEDS_REMEDIATION", "attention"],
  ["BLOCKED", "critical"],
]);

/** The tone for the backend's verdict word; neutral for anything but the four words it serves. */
export function backendVerdictTone(verdict: unknown): StatusTone {
  return typeof verdict === "string" ? TONE_BY_VERDICT.get(verdict) ?? "neutral" : "neutral";
}
