/**
 * What a scan or a retest came to, in the six words every product shares
 * (mythos_core.scan_verdict; the engine sends them as `scan_verdict`), read as the
 * engine sent them and drawn by their own labels. No word is worked out here.
 *
 *   - "Finding closed on retest" stands only where the engine said that word: the
 *     retest did not report the finding again AND ordinary work still succeeded. The
 *     engine's older verdict `closed` alone says the first half (NOT_REPORTED_AGAIN);
 *   - a word that is missing from a verdict, or that this reader does not know, reads
 *     "Audit incomplete", never a favourable one;
 *   - an answer or a record without a verdict at all has none, and is said as not
 *     said by the engine then (NOT_SAID).
 *
 * Not a release decision, and not what a person decided about a finding.
 */
export const SCAN_WORDS = [
  "no_finding_in_checks_run", "finding_open", "finding_closed_on_retest", "not_tested", "not_run", "audit_incomplete",
] as const;
export type ScanWord = (typeof SCAN_WORDS)[number];

export const SCAN_WORD_LABEL: Readonly<Record<ScanWord, string>> = {
  no_finding_in_checks_run: "No finding in the checks run",
  finding_open: "Finding open",
  finding_closed_on_retest: "Finding closed on retest",
  not_tested: "Not tested",
  not_run: "Not run",
  audit_incomplete: "Audit incomplete",
};

/** The words each of the two can come to. */
const WORDS_OF: Readonly<Record<"scan" | "retest", readonly ScanWord[]>> = {
  scan: ["no_finding_in_checks_run", "finding_open", "not_run", "audit_incomplete"],
  retest: ["finding_open", "finding_closed_on_retest", "not_tested", "not_run", "audit_incomplete"],
};

/** Why, as the core's closed list says each cause. A cause not listed here is shown as it was sent. */
const CAUSE_WORDS: Readonly<Record<string, string>> = {
  stopped: "the scan ended before it was done",
  run_unknown: "it is not established that this scan ran",
  coverage_not_recorded: "what this scan checked is not recorded",
  record_unreadable: "part of the record cannot be read",
  check_failed: "a check failed",
  check_interrupted: "a check began and did not finish",
  check_not_reached: "a check was never reached",
  precondition_not_met: "a check lacked something it needed",
  probes_lost: "a check lost some of its probes",
  probes_not_counted: "a check did not count its probes",
  nothing_inspected: "a check looked at nothing",
  short_of_population: "a check covered less than it set out to",
  list_not_read_to_end: "a list was not read to its end",
  positive_control_not_shown: "the engine's own control check is not shown to have worked",
  discovery_incomplete: "the scan could not read the whole site",
  login_not_held: "the scan was given a login, and it is not shown to have lasted",
  finding_unrated: "a finding has no severity rating",
  retest_inconclusive: "the retest could not tell",
  ordinary_work_not_checked: "whether ordinary work still succeeds was not checked",
  ordinary_work_failed: "ordinary work failed in the retest",
  seen_since: "the finding was seen again after its retest",
  risk_accepted: "the risk was accepted, and the finding stands",
  contained: "the finding is contained, and not repaired",
  premise_moved: "what the finding rested on has changed",
};

export interface ScanVerdict {
  word: ScanWord;
  /** Words that hold beside it: a finding stands, and the scan did not see everything as well. */
  also: ScanWord[];
  causes: string[];
}

/** No verdict came with this record or this answer. */
export const NOT_SAID = "not said by the engine then";
/** What the engine's verdict `closed` says by itself. */
export const NOT_REPORTED_AGAIN = "Not reported again on retest";
export const NOT_REPORTED_AGAIN_SENTENCE = "the retest did not report it again";

const isWord = (value: unknown): value is ScanWord => typeof value === "string" && (SCAN_WORDS as readonly string[]).includes(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The most each verdict of a retest can come to: a word that says more is not taken over it. */
const AT_MOST: Readonly<Record<string, ScanWord>> = { closed: "finding_closed_on_retest", still_open: "finding_open", inconclusive: "audit_incomplete" };
const WORST_FIRST: readonly ScanWord[] = ["finding_open", "audit_incomplete", "not_run", "not_tested", "finding_closed_on_retest", "no_finding_in_checks_run"];

/** A verdict as sent (`word`, `also`, `causes`), or null when none was. What cannot be read is "Audit incomplete". */
export function scanVerdictOf(raw: unknown, subject: "scan" | "retest"): ScanVerdict | null {
  if (raw === null || raw === undefined) return null;
  const sent = typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (!isWord(sent.word) || !WORDS_OF[subject].includes(sent.word)) return { word: "audit_incomplete", also: [], causes: ["record_unreadable"] };
  return {
    word: sent.word,
    also: listOf(sent.also).filter(isWord),
    // A cause is a word, or (as Athena-Backend serves it) an object that names it.
    causes: listOf(sent.causes).flatMap((one) => {
      const cause = one !== null && typeof one === "object" ? (one as Record<string, unknown>).cause : one;
      return typeof cause === "string" && cause !== "" ? [cause] : [];
    }),
  };
}

/** A retest's verdict beside the engine's older one: never a word that says more than that one does. */
export function retestVerdictOf(raw: unknown, verdict: string | null): ScanVerdict | null {
  const read = scanVerdictOf(raw, "retest");
  if (read === null) return null;
  const most = verdict !== null && Object.hasOwn(AT_MOST, verdict) ? AT_MOST[verdict] : "audit_incomplete";
  return WORST_FIRST.indexOf(most) < WORST_FIRST.indexOf(read.word) ? { ...read, word: most } : read;
}

/** Why a verdict is what it is, in words; null where it named no cause. */
export function causesInWords(verdict: ScanVerdict): string | null {
  const said = verdict.causes.map((cause) => (Object.hasOwn(CAUSE_WORDS, cause) ? CAUSE_WORDS[cause] : cause));
  return said.length > 0 ? said.join("; ") : null;
}

/** A finding whose retest the engine answered `closed` (its stored status is `fixed`), and what that retest came to. */
export interface RetestedFinding { status: string; fixedScanWord?: string | null }

export const closedOnRetest = (finding: RetestedFinding): boolean =>
  finding.status === "fixed" && finding.fixedScanWord === "finding_closed_on_retest";
export const notReportedAgain = (finding: RetestedFinding): boolean => finding.status === "fixed" && !closedOnRetest(finding);

/** The sentence older rows keep as a finding's note, and what it is said as. The stored text stays. */
const OLD_NOTE = "the engine went back to the target and the finding was gone";
export const CLOSED_DETAIL = `the engine went back to the target, and ${NOT_REPORTED_AGAIN_SENTENCE}`;
export const noteAsSaid = (note: string | null | undefined): string | null => note?.replace(OLD_NOTE, CLOSED_DETAIL) ?? null;
