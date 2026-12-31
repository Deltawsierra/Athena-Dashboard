/**
 * The watch of the start page (components/watch/Watch.tsx): the last 24 hours of each deployment, one ring each,
 * and what waits for a person. Worked out here from what the server answered, and from nothing else.
 *
 * TWO SOURCES. Where Athena-Backend keeps when somebody was heard, `/api/assurance/last-hours` answers all of it:
 * the changes, the stretches, what waits. Where it does not, each ring is what the decision's history alone can
 * say (`/api/assurance/deployments/<uuid>/decision-history`): the state from its last change on, and dots before
 * it and around a fine one, because nobody can say whether it was watched.
 *
 * WHAT IT NEVER SAYS. That somebody was watching where no answer says so; that a stretch was a gap where nobody
 * had asked to be told; a time for a state whose change is not on record; that a repair held where the backend did
 * not verify it. A state this console has no word for is not known, never fine.
 */
import type { StateKind } from "@/components/look/marks";
import { decisionLabel } from "@/components/authority/parts";
import { decisionSign } from "@/components/mythos/atoms";
import { backendSaysVerified, isCompensating } from "@/lib/repair";
import type { StartDeployment } from "@/lib/startAnswers";
import type { FindingRepair } from "@shared/repair-and-standing";

export const HOURS = 24;
const HOUR_MS = 3_600_000;
/** The rings the drawing holds. With more deployments, one of them stands for the rest. */
export const MOST_RINGS = 8;
/** How long the olive shoot stands on a system whose repair was verified. */
export const OLIVE_DAYS = 7;

/** How a stretch is drawn: heard or in force; nobody can say, or nobody was heard who should have been; nobody was expected. */
export type Drawn = "solid" | "dots" | "thin";
/** A stretch of a ring, in hours before now: `from` is the older end. */
export interface Stretch { from: number; to: number; kind: StateKind; drawn: Drawn }

export interface WatchRow {
  uuid: string;
  name: string;
  environment: string;
  kind: StateKind;
  /** The decision, in words. */
  words: string;
  /** Hours before now at which this state began; null: not on record, or never. */
  since: number | null;
  /** "since 9:04 AM", "never assessed", "since when is not known". */
  sinceWords: string;
  sinceFull?: string;
  stretches: Stretch[];
  /** The repair verified on it in the last days. */
  repaired: { times: number; at: string } | null;
}

/** One thing that waits for a person: what, one sentence why, and the way to it. */
export interface Waiting { key: string; kind: StateKind; title: string; why: string; go: string; href: string }

export interface WatchModel {
  rows: WatchRow[];
  /** The deployments past the ones drawn, for the ring that stands for them and the table below. */
  rest: WatchRow[];
  /** How many deployments wait for a person; null: not known. */
  waits: number | null;
  /** Deployments of which that could not be read. */
  waitsUnread: number;
  /** `waits` where it was read of every deployment listed, and a nought only where nothing was left out; null: not known. */
  waitsKnown: number | null;
  waiting: Waiting[];
  /** What the drawing shows and does not, in the words for beside it. */
  notes: string[];
  /** Whether when somebody was heard is in the drawing. */
  heard: boolean;
}

/* ---- the answer about the last hours, read strictly ---- */

const PIECES = ["heard", "not_heard", "not_due", "not_expected", "service_not_running", "not_known"] as const;
type PieceWord = (typeof PIECES)[number];
interface Piece { state: PieceWord; from: number; to: number }
export interface LastHoursOfOne {
  uuid: string; name: string; environment: string;
  known: boolean; decision: string | null; label: string | null; since: number | null;
  atStart: { known: boolean; decision: string | null };
  changes: Array<{ at: number; to: string | null }>;
  changesCut: boolean;
  together: Piece[];
  waits: { answer: "yes" | "nothing_found" | "not_known"; reasons: Array<{ reason: string; says: string; count: number | null; goTo: string }>; notRead: string[] };
}
export interface LastHours { from: number; until: number; deployments: LastHoursOfOne[]; cutSays: string | null; note: string; notLookedAt: string[] }

const record = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const instant = (value: unknown): number | null => {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? null : at;
};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function readOne(raw: unknown): LastHoursOfOne | null {
  const one = record(raw), state = record(one?.state), start = record(one?.state_at_start), waits = record(one?.waits);
  const uuid = text(one?.deployment);
  if (one === null || uuid === null || state === null) return null;
  const answer = waits?.answer;
  return {
    uuid, name: text(one.name) ?? "", environment: text(one.environment) ?? "",
    known: state.known === true, decision: text(state.decision), label: text(state.label), since: instant(state.since),
    atStart: { known: start?.known === true, decision: text(start?.decision) },
    changes: list(one.changes).flatMap((change) => {
      const at = instant(record(change)?.at);
      return at === null ? [] : [{ at, to: text(record(change)?.to) }];
    }),
    // A change whose time could not be read is a change that is not drawn: the rest of the ring says so.
    changesCut: one.changes_cut !== false || list(one.changes).some((change) => instant(record(change)?.at) === null),
    together: list(one.together).flatMap((piece) => {
      const it = record(piece), from = instant(it?.from), to = instant(it?.until);
      const word = PIECES.find((known) => known === it?.state) ?? "not_known";
      return from === null || to === null ? [] : [{ state: word, from, to }];
    }),
    waits: {
      answer: answer === "yes" || answer === "nothing_found" ? answer : "not_known",
      reasons: list(waits?.reasons).flatMap((reason) => {
        const it = record(reason), word = text(it?.reason), says = text(it?.says);
        return word === null || says === null ? [] : [{ reason: word, says, count: typeof it?.count === "number" ? it.count : null, goTo: text(it?.go_to) ?? "" }];
      }),
      notRead: list(waits?.not_read).filter((one): one is string => typeof one === "string"),
    },
  };
}

/** The answer of `/api/assurance/last-hours`; null when it is not one this console can read. */
export function readLastHours(body: unknown): LastHours | null {
  const raw = record(body), from = instant(raw?.from), until = instant(raw?.until);
  if (raw === null || from === null || until === null || until <= from || !Array.isArray(raw.deployments)) return null;
  const deployments = raw.deployments.map(readOne);
  if (deployments.some((one) => one === null)) return null;
  return {
    from, until, deployments: deployments as LastHoursOfOne[],
    cutSays: raw.cut === false ? null : text(raw.cut_says) ?? "More deployments are on record than this answer holds.",
    note: text(raw.note) ?? "", notLookedAt: list(raw.waits_not_looked_at).filter((one): one is string => typeof one === "string"),
  };
}

/* ---- words ---- */

const NOT_ASSESSED = "Not assessed, so there is no decision";
const nameOf = (one: { uuid: string; name?: string }) => one.name || `deployment ${one.uuid}`;
const about = (path: string, uuid: string) => `${path}?deployment=${encodeURIComponent(uuid)}`;

function sinceWords(at: number, now: number): { short: string; full: string } {
  const when = new Date(at), sameDay = when.toDateString() === new Date(now).toDateString();
  return {
    short: sameDay || now - at < HOURS * HOUR_MS
      ? `since ${when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
      : `since ${when.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(when.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) })}`,
    full: when.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }),
  };
}

/** What a decision alone asks of a person. A decision that is not here asks for nothing this console knows of. */
const ASKS: Record<string, { title: (name: string) => string; why: string; go: string; path: string }> = {
  needs_remediation: { title: (name) => `${name} needs a repair`, why: "Its release decision asks for one.", go: "Open the repair", path: "/authority/repairs" },
  not_recommended: { title: (name) => `${name} is not recommended for release`, why: "A person reads why, and decides what follows.", go: "Read the decision", path: "/authority/release" },
  needs_more_evidence: { title: (name) => `${name} needs more evidence`, why: "The gate at release asked for more than it was given.", go: "See what is missing", path: "/authority/release" },
  audit_incomplete: { title: (name) => `${name} is not assessed to the end`, why: "The gate at release found the assessment incomplete.", go: "See what was looked at", path: "/authority/looked" },
  paused: { title: (name) => `${name} is paused`, why: "It stays paused until a person ends it.", go: "Read the pause", path: "/assurance" },
};
/** Who comes first in the drawing: what is bad or stopped, then what asks to be looked at, then what nobody can say, then the fine ones. */
const FIRST: Record<StateKind, number> = { bad: 0, held: 1, look: 2, unk: 3, ok: 4 };

/** Where a reason the backend names leads to here. */
const GO_TO: Record<string, { path: string; go: string }> = {
  decision: { path: "/authority/release", go: "Read the decision" },
  findings: { path: "/assurance", go: "Open the findings" },
  coverage: { path: "/authority/looked", go: "See what was looked at" },
  scans: { path: "/athena", go: "Start a scan" },
  repair_plans: { path: "/authority/repairs", go: "Read the plan" },
  legal_obligations: { path: "/authority/obligations", go: "Read the law" },
  retests: { path: "/authority/records", go: "See the retest" },
};
const REASON_KIND: Record<string, StateKind> = { paused: "held", repair_asked: "bad" };

/* ---- the rings ---- */

/** Without a word of who was heard: the state from its last change on where it is not fine, and dots everywhere else. */
export function stretchesOfToday(kind: StateKind, since: number | null): Stretch[] {
  if (since === null || kind === "ok" || kind === "unk") return [{ from: HOURS, to: 0, kind: "unk", drawn: "dots" }];
  const cut = Math.min(since, HOURS);
  return [...(cut < HOURS ? [{ from: HOURS, to: cut, kind: "unk" as const, drawn: "dots" as const }] : []), { from: cut, to: 0, kind, drawn: "solid" }];
}

const DRAWN: Record<PieceWord, Drawn> = { heard: "solid", not_due: "solid", not_heard: "dots", service_not_running: "dots", not_known: "dots", not_expected: "thin" };

/** The state of each stretch laid over who was heard in it: a new stretch wherever either changes. */
export function stretchesHeard(one: LastHoursOfOne, from: number, until: number): Stretch[] {
  const ago = (at: number) => ((until - at) / (until - from)) * HOURS;
  const states: Array<{ from: number; kind: StateKind }> = [{
    from, kind: one.changesCut || !one.atStart.known ? "unk" : one.atStart.decision === null ? "unk" : decisionSign(one.atStart.decision),
  }];
  for (const change of [...one.changes].sort((a, b) => a.at - b.at)) {
    if (change.at > from && change.at < until) states.push({ from: change.at, kind: decisionSign(change.to) });
  }
  // The state now is the backend's own word: a list of changes that does not lead to it is not drawn as if it did.
  if (!one.known) states.splice(0, states.length, { from, kind: "unk" });
  const cuts = Array.from(new Set([from, until, ...states.map((state) => state.from), ...one.together.flatMap((piece) => [piece.from, piece.to])]))
    .filter((at) => at >= from && at <= until).sort((a, b) => a - b);
  const found: Stretch[] = [];
  for (let n = 0; n + 1 < cuts.length; n += 1) {
    const middle = (cuts[n] + cuts[n + 1]) / 2;
    const state = states.reduce((last, next) => (next.from <= middle ? next : last));
    const piece = one.together.find((it) => it.from <= middle && middle <= it.to);
    const drawn = DRAWN[piece?.state ?? "not_known"];
    const last = found[found.length - 1];
    if (last && last.kind === state.kind && last.drawn === drawn) last.to = ago(cuts[n + 1]);
    else found.push({ from: ago(cuts[n]), to: ago(cuts[n + 1]), kind: state.kind, drawn });
  }
  return found;
}

/* ---- a repair that was verified ---- */

/** Of the findings the backend serves: how many repairs of each deployment it verified in the last days, and when the last was. */
export function verifiedRepairs(findings: ReadonlyArray<{ deploymentUuid: string | null; repair?: FindingRepair | null }>, now: number): Map<string, { times: number; at: string }> {
  const found = new Map<string, { times: number; at: string }>();
  for (const { deploymentUuid, repair } of findings) {
    if (deploymentUuid === null || !repair || !backendSaysVerified(repair)) continue;
    const times = (Array.isArray(repair.properties) ? repair.properties : []).filter((one) => one.state === "verified_within_scope" && !isCompensating(one)).map((one) => one.recordedAt)
      .filter((at): at is string => at !== null && !Number.isNaN(Date.parse(at))).sort();
    const at = times[times.length - 1];
    if (at === undefined || now - Date.parse(at) > OLIVE_DAYS * 24 * HOUR_MS || Date.parse(at) > now) continue;
    const before = found.get(deploymentUuid);
    found.set(deploymentUuid, { times: (before?.times ?? 0) + 1, at: before && before.at > at ? before.at : at });
  }
  return found;
}

/* ---- the whole of it ---- */

/** A decision's newest change on record; undefined: still being read; null: none, or it could not be read; "not asked": it is past the drawing. */
export type LastChange = { at: string | null; to: string | null } | "not asked" | null | undefined;

export function watchModel({ deployments, now, lastHours, lastChange, repaired }: {
  deployments: readonly StartDeployment[];
  now: number;
  /** The answer about the last hours; null where the backend keeps none, or it could not be read. */
  lastHours: LastHours | null;
  /** Without it: the newest change of a deployment's decision. */
  lastChange: (uuid: string) => LastChange;
  repaired: ReadonlyMap<string, { times: number; at: string }>;
}): WatchModel {
  const heardOf = new Map((lastHours?.deployments ?? []).map((one) => [one.uuid, one]));
  const rows = deployments.map((one): WatchRow => {
    const heard = heardOf.get(one.uuid);
    const kind = decisionSign(one.decision);
    const words = one.decision === null ? NOT_ASSESSED : decisionLabel(one.decision, one.decisionLabel);
    const change = lastChange(one.uuid);
    // A change counts as the beginning of this state only when it led to it.
    const began = heard ? (heard.decision === one.decision ? heard.since : null)
      : change && change !== "not asked" && change.to === one.decision && change.at !== null && !Number.isNaN(Date.parse(change.at)) ? Date.parse(change.at) : null;
    const since = began !== null && began <= now ? (now - began) / HOUR_MS : null;
    const said = since === null ? null : sinceWords(began as number, now);
    // Only a system that is ready now carries the shoot: on one that waits for the next repair it would say too much.
    const ready = one.decision === "ready" || one.decision === "ready_restricted";
    return {
      uuid: one.uuid, name: nameOf(one), environment: one.environment ?? "", kind, words, since,
      sinceWords: said?.short ?? (one.decision === null ? "never assessed" : !heard && change === undefined ? "since…" : change === "not asked" ? "since when is on its page" : "since when is not known"),
      sinceFull: said?.full,
      stretches: heard && lastHours ? stretchesHeard(heard, lastHours.from, lastHours.until) : stretchesOfToday(kind, since),
      repaired: ready ? repaired.get(one.uuid) ?? null : null,
    };
  });
  rows.sort((a, b) => FIRST[a.kind] - FIRST[b.kind] || (a.since ?? Infinity) - (b.since ?? Infinity));
  const drawn = rows.length > MOST_RINGS ? rows.slice(0, MOST_RINGS - 1) : rows;

  const byUuid = new Map(deployments.map((one) => [one.uuid, one]));
  const waiting = rows.flatMap((row): Waiting[] => {
    const heard = heardOf.get(row.uuid);
    if (heard) {
      return heard.waits.reasons.map(({ reason, says, goTo }, n) => {
        const to = Object.hasOwn(GO_TO, goTo) ? GO_TO[goTo] : GO_TO.decision;
        return { key: `${row.uuid}-${reason}-${n}`, kind: REASON_KIND[reason] ?? "look", title: row.name, why: says, go: to.go, href: about(to.path, row.uuid) };
      });
    }
    const decision = byUuid.get(row.uuid)?.decision ?? "";
    if (!Object.hasOwn(ASKS, decision)) return [];
    const { title, why, go, path } = ASKS[decision];
    return [{ key: row.uuid, kind: row.kind, title: title(row.name), why, go, href: about(path, row.uuid) }];
  });
  const answers = lastHours === null ? null : lastHours.deployments.map((one) => one.waits);
  const waits = answers === null ? new Set(waiting.map((one) => one.key)).size
    : answers.length > 0 && answers.every((one) => one.answer === "not_known") ? null : answers.filter((one) => one.answer === "yes").length;
  const waitsUnread = answers?.filter((one) => one.answer === "not_known" || one.notRead.length > 0).length ?? 0;
  const ofEach = waitsUnread === 0 && (lastHours === null || (lastHours.cutSays === null && deployments.every((one) => heardOf.has(one.uuid))));
  return {
    rows: drawn, rest: rows.slice(drawn.length), waiting, waits, waitsUnread,
    // Without the last hours only the decisions are counted: a nought there does not say that nothing waits.
    waitsKnown: ofEach && (waits !== 0 || (lastHours !== null && lastHours.notLookedAt.length === 0)) ? waits : null,
    heard: lastHours !== null,
    notes: lastHours === null ? [] : [
      "Solid: somebody was heard. Dots: nobody was heard who should have been, or nobody can say. Thin: nobody was expected to report.",
      ...(lastHours.note ? [lastHours.note] : []), ...(lastHours.cutSays ? [lastHours.cutSays] : []),
      ...(lastHours.notLookedAt.length > 0 ? [`Not looked at for what waits: ${lastHours.notLookedAt.join("; ")}.`] : []),
    ],
  };
}

/** "14 more: 12 ready, 2 ready with restrictions": what the last ring stands for. */
export function restWords(rest: readonly WatchRow[]): string {
  const counts = new Map<string, number>();
  for (const { words } of rest) counts.set(words, (counts.get(words) ?? 0) + 1);
  return Array.from(counts, ([words, n]) => `${n} ${words.charAt(0).toLowerCase()}${words.slice(1)}`).join(", ");
}
/** The state the last ring's row is told by: the first that needs somebody. */
export const restKind = (rest: readonly WatchRow[]): StateKind => rest.reduce<StateKind>((first, one) => (FIRST[one.kind] < FIRST[first] ? one.kind : first), "ok");
