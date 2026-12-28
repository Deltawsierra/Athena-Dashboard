/**
 * What a client authorises, in the terms the server and the client's page share: the host a
 * site's address names, which hosts an engagement's scope covers, whether a testing window can
 * be set, and what Athena-Backend said of the scans an act left without authority.
 */

/**
 * The host a recorded site names, or null if it does not name one.
 *
 * Sites are stored as URLs typed by a person, so this has to survive a bare
 * hostname as well as a URL. It does not invent a scheme for anything with a
 * colon in it: "engine.internal:8099" parses as a scheme, which is the same
 * trap the settings screen's URL validation fell into.
 */
export function hostOf(url: string): string | null {
  const raw = (url ?? "").trim();
  if (!raw) return null;
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname || null;
  } catch {
    return null;
  }
}

/** Each host the sites name, once, in the order they come; a site whose address names none is left out. */
export function hostsOf(sites: ReadonlyArray<{ url: string }>): string[] {
  return Array.from(new Set(sites.map((site) => hostOf(site.url)).filter((host): host is string => host !== null)));
}

const plainHost = (host: string) => host.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");

/** Whether two entries of a scope are one: Athena-Backend reads "*.shop.example" as "shop.example". */
export const sameEntry = (a: string, b: string): boolean => plainHost(a) === plainHost(b);

/**
 * The entries of a scope that cover `host`: the host itself, or a domain it is under. How
 * Athena-Backend reads a scope (an entry with no dot in it covers nothing there), for saying
 * what an act would leave covered. Athena-Backend decides, with a stricter reading than this.
 */
export function coveredBy(host: string, scope: readonly string[]): string[] {
  const asked = plainHost(host);
  return scope.filter((entry) => {
    const allowed = plainHost(entry);
    return allowed.includes(".") && (asked === allowed || asked.endsWith(`.${allowed}`));
  });
}

/** The longest testing window that can be set here, in days. */
export const WINDOW_DAYS_MOST = 365;
export const DAY_MS = 24 * 60 * 60_000;

/** Why this testing window cannot be set, in words, or null. */
export function windowProblem(start: Date, end: Date, now = Date.now()): string | null {
  const from = start.getTime();
  const to = end.getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return "The start and the end are both needed.";
  if (to <= from) return "The window ends before it starts.";
  if (to <= now) return "This end has passed already. To end the testing now, close the window.";
  if (to - from > WINDOW_DAYS_MOST * DAY_MS) return `A window is ${WINDOW_DAYS_MOST} days at most.`;
  return null;
}

/** What Athena-Backend said of one scan its engagement no longer authorises. */
export interface EndedScan {
  /** Athena-Backend's id of the scan. */
  scanId: string;
  /** `stopped`: the engine confirmed the Stop. `owed`: asked, not confirmed yet. Anything else, or null, is not known. */
  state: string | null;
  detail: string;
}

/** What Athena-Backend said of the open scans an act left without authority; `scans` is null when it could not say which. */
export interface EndedScans {
  scans: EndedScan[] | null;
  /** How many of the scans it named could not be read from its answer. */
  unreadable: number;
  detail: string;
}

// ==== What the page of one client reads, and what an act on it answers ====

/** A site as the page of its client lists it; `host` is null when its address names none. */
export interface ClientSite {
  id: string;
  name: string;
  url: string;
  environment: string;
  host: string | null;
}

/** A scan or a retest of a client that may be running, as the server holds it in memory. */
export interface ClientRun {
  kind: "scan" | "retest";
  /** The recorded test: a scan's own, or the one a retest is of. A scan's Stop goes by it. */
  testId: string;
  /** What a Stop names at the engine; null when the engine gave the run no id. A retest's Stop goes by it. */
  runId: string | null;
  /** The address it tests; null when it is not on record. */
  target: string | null;
  startedAt: string | null;
}

/** GET /api/clients/:id/sites-and-runs: all of it from this dashboard, nothing asked of Athena-Backend. */
export interface ClientSitesAndRuns {
  client: {
    id: string; name: string; company: string; email: string; phone: string | null; notes: string | null;
    backendEngagementId: number | null; testingWindowStart: string | null; testingWindowEnd: string | null;
  };
  sites: ClientSite[];
  /** Null when this server has not read its recorded scans yet: which run is not known. Never read as none. */
  runs: ClientRun[] | null;
  /** Retests being asked of the engine now: no Stop can name them yet. */
  starting: number;
}

/**
 * What became of a run after its authority was taken away. "stopped": the engine, or Athena-Backend
 * from it, said that the run is not running. "asked": its Stop was taken, and no end of it is
 * confirmed. "not_known": neither.
 */
export type RunAfterState = "stopped" | "asked" | "not_known";
export interface RunAfter extends ClientRun {
  state: RunAfterState;
  detail: string;
}

/** What taking a site out, or closing a testing window, answers: also when Athena-Backend did not take it. */
export interface AuthorityTaken {
  /** Whether Athena-Backend took it; null when the client has no engagement there, so there was nothing to take. */
  taken: boolean | null;
  /** Why not, in Athena-Backend's or the network's words; empty when it was taken. */
  detail: string;
  /** Hosts taken out; empty for a window. */
  hosts: string[];
  /** The scope as Athena-Backend answered it, or as it was sent; null when it is not known. */
  scopeLeft: string[] | null;
  /** The runs that lost their authority, each sent its Stop from here; null when which run was not known. */
  runs: RunAfter[] | null;
  /** Scans Athena-Backend named that no row here records. */
  elsewhere: EndedScan[];
  /**
   * What Athena-Backend said of its open scans: its sentence, or null when it said nothing of them
   * (an older one, or an answer that could not be read): which of them it stops is then not known.
   */
  backendSaid: string | null;
  /** Whether Athena-Backend named every scan it stops; false when it could not say which, or a row of its answer could not be read. */
  backendNamed: boolean;
  /** Whether it is off this dashboard's own record too: the site's row gone, or the window's end written. */
  recordedHere: boolean;
}

/** The runs whose target `scope` covers and `left` covers no more. `scope` null: not known, so those on `hosts` themselves. */
export function runsLosing<T extends { target: string | null }>(
  runs: readonly T[], hosts: readonly string[], scope: readonly string[] | null,
): T[] {
  const left = (scope ?? []).filter((entry) => !hosts.some((host) => sameEntry(host, entry)));
  return runs.filter((run) => {
    const host = run.target === null ? null : hostOf(run.target);
    return host !== null && coveredBy(host, hosts).length > 0 && coveredBy(host, left).length === 0;
  });
}
