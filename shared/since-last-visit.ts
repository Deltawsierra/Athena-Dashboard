/**
 * What is new since somebody's last visit: which findings and which scans of this console's own record it is.
 *
 * One rule for each, read by the server that counts them (server/since-last-visit.ts) and by the lists the counts lead
 * to (client/src/pages/Risks.tsx, Tests.tsx), so a count and its list are the same rows.
 *
 * WHAT IT DOES NOT SAY. A finding that a retest did not report again is no confirmed repair: only one whose retest the
 * engine called closed is. And it says of nobody that they closed a finding: a retest does. It may say in whose hands one
 * repaired finding was, its owner.
 */
import { NOT_KNOWN_STATUS } from "./engine-record";
import { closedOnRetest, type RetestedFinding } from "./scan-verdict";

type Time = Date | string | number | null | undefined;
/** After `since`; false where no time is recorded. */
const after = (at: Time, since: Date): boolean => at !== null && at !== undefined && new Date(at).getTime() > since.getTime();

export const FINDING_NEWS = ["new", "confirmed", "back"] as const;
export type FindingNews = (typeof FINDING_NEWS)[number];
export interface DatedFinding extends RetestedFinding { firstSeenAt?: Time; fixedAt?: Time; reopenedAt?: Time }

/** Whether this finding is one of the new ones, of the repairs a later check confirmed, or of those that came back. */
export function isFindingNews(which: FindingNews, finding: DatedFinding, since: Date): boolean {
  if (which === "new") return after(finding.firstSeenAt, since);
  if (which === "back") return after(finding.reopenedAt, since);
  return closedOnRetest(finding) && after(finding.fixedAt, since);
}

export const SCAN_NEWS = ["ended", "amiss", "unknown"] as const;
export type ScanNews = (typeof SCAN_NEWS)[number];
export interface DatedScan { status: string; startedAt: Time; completedAt: Time; findings?: unknown }

const ENDED: ReadonlySet<string> = new Set(["completed", "failed", "aborted", "refused"]);
/** What the engine says of a scan that ran to its end and did not do its work. */
const WORK_NOT_DONE: ReadonlySet<unknown> = new Set(["not_tested", "not_run", "audit_incomplete"]);

function workNotDone(findings: unknown): boolean {
  const said = (findings as { scanVerdict?: { word?: unknown; also?: unknown } | null } | null | undefined)?.scanVerdict;
  return WORK_NOT_DONE.has(said?.word) || (Array.isArray(said?.also) && said.also.some((word) => WORK_NOT_DONE.has(word)));
}

/**
 * Whether this scan ended since then; ended, and not as it should (`amiss`); or was put down since then as one the
 * engine does not know, so how it ended is not known. One that began since then and has ended, ended since then.
 */
export function isScanNews(which: ScanNews, scan: DatedScan, since: Date): boolean {
  if (!after(scan.completedAt ?? scan.startedAt, since)) return false;
  if (which === "unknown") return scan.status === NOT_KNOWN_STATUS;
  return ENDED.has(scan.status) && (which === "ended" || scan.status !== "completed" || workNotDone(scan.findings));
}

/** A scan that has ended, began before then, and has no time of its end: whether it is new is not known. */
export const endNotDated = (scan: DatedScan, since: Date): boolean =>
  (ENDED.has(scan.status) || scan.status === NOT_KNOWN_STATUS) && (scan.completedAt === null || scan.completedAt === undefined) && !after(scan.startedAt, since);

/** So many of one client's findings. */
export interface OfClient { clientId: string; clientName: string; count: number }

/** A repaired finding and its owner while it was repaired. `openHours`: from when it was found, or last came back, to the check that confirmed the repair. */
export interface InWhoseHands { title: string; name: string; openHours: number }

/** The answer of GET /api/since-last-visit. */
export type SinceLastVisit = { show: false } | {
  show: true;
  /** When the last thing this console recorded of the reader before this visit was. */
  since: string;
  findings: Record<FindingNews, OfClient[]>;
  /** Of the new ones. `unrated`: no severity is recorded. */
  newBySeverity: { critical: number; high: number; unrated: number };
  scans: Record<ScanNews, number> & { notDated: number };
  /** Of the most serious repair among the confirmed ones, or null: nobody is named where it cannot be told. */
  hands: InWhoseHands | null;
};

/** What follows `/findings?` and `/tests?` for these rows alone. */
export const findingNewsQuery = (which: FindingNews, clientId: string, since: string): string =>
  new URLSearchParams({ client: clientId, news: which, since }).toString();
export const scanNewsQuery = (which: ScanNews, since: string): string => new URLSearchParams({ news: which, since }).toString();

/** What an address asks a list for, or null: a word or a time it does not know narrows nothing. */
export function newsAsked<T extends string>(search: string, words: readonly T[]): { which: T; since: Date } | null {
  const asked = new URLSearchParams(search);
  const which = words.find((one) => one === asked.get("news")), since = new Date(asked.get("since") ?? "");
  return which === undefined || Number.isNaN(since.getTime()) ? null : { which, since };
}
