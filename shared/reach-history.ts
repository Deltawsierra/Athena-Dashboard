/**
 * The recorded reach history as this console's server hands it to the reach map
 * (client/src/components/authority/ReachMap.tsx): camelCase, every value the
 * backend did not serve kept null, never filled in here.
 *
 * Three reads stand behind it, and every word of their wire (paths and field
 * names) lives in one file, server/reach-history.ts. This file holds only the
 * console side of them, so a path or a field renamed at the backend changes that
 * one file and nothing here.
 */
import type { UnreadableRows } from "./unreadable-rows";

/** The code this console's server answers with when Athena-Backend does not serve a reach read (its 404). */
export const REACH_NOT_SERVED = "reach_history_not_served";
/** The code for a recorded chain the backend does not have for this deployment. */
export const CHAIN_NOT_FOUND = "chain_not_found";
/** The code for an instant that is not one exact ISO-8601 instant with an offset. */
export const INVALID_AT = "invalid_at";
/** The code for a filter of the changes read that is missing, repeated or too long. */
export const INVALID_EDGE = "invalid_edge";
/** The code for a parameter the backend refused, passed on with its words. */
export const BACKEND_REFUSED_PARAMETER = "backend_refused_parameter";

/** The longest edge target the changes read passes on: a permission or a gap's reference, as recorded. */
export const MAX_EDGE_TARGET_CHARS = 2048;

/**
 * One exact instant: a date, a time to the minute or finer, and an offset (Z or
 * +hh:mm). Anything else ("yesterday", a bare date, a time with no offset) is not
 * read as an instant here.
 */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function isInstant(value: unknown): value is string {
  return typeof value === "string" && INSTANT.test(value) && !Number.isNaN(Date.parse(value));
}

/** One end of a recorded edge, as the history names it at the instant read. */
export interface EdgeEnd {
  /** The asset's uuid; null for a permission or a gap, or when none was served. */
  uuid: string | null;
  /** The asset's kind as the history names it then; null when it names none. */
  kind: string | null;
  /** The asset's name as the history names it then; null when it names none: shown as unnamed, with its id. */
  name: string | null;
  /** The permission an action edge declares; null otherwise. */
  permission: string | null;
  /** True when the end is a reference discovery could not place (a gap). */
  gap: boolean;
}

/** One edge in force at the instant read, and the history row that records it. */
export interface RecordedEdge {
  /** The edge history row's id; null when none was served. */
  record: string | null;
  kind: string | null;
  source: EdgeEnd;
  target: EdgeEnd;
  inForceFrom: string | null;
  noticedAt: string | null;
}

/** The edges of one deployment in force at one instant. */
export interface EdgeHistoryAsOf {
  /** The instant the backend answered for. */
  at: string | null;
  /** From when the history covers the deployment; null: it never began (or the backend said nothing). */
  begun: string | null;
  /** Whether the instant is covered: false before `begun`; null when the backend said nothing. */
  covered: boolean | null;
  edges: RecordedEdge[];
  returned: number | null;
  total: number | null;
  /** True: some edges in force were left out of this page. Null: not said. */
  truncated: boolean | null;
  pageSize: number | null;
  nextOffset: number | null;
  unreadable?: UnreadableRows;
}

/** One recorded change of one edge. */
export interface EdgeChange {
  record: string | null;
  /** True: the edge came into force; false: it went out of force; null: not said. */
  inForce: boolean | null;
  noticedAt: string | null;
}

/** Every recorded change of one edge, oldest first. */
export interface EdgeChanges {
  changes: EdgeChange[];
  truncated: boolean | null;
  unreadable?: UnreadableRows;
}

/** One reading of a hop, and the edge history row it rests on (null: it rests on none, or none was served). */
export interface PathReading {
  verdict: string;
  code: string;
  detail: string;
  record: string | null;
}

/** One hop of the recorded path, with the assets the backend itself resolved its ends to. */
export interface PathHop {
  index: number | null;
  relation: string;
  from: { kind: string; ref: string };
  to: { kind: string; ref: string };
  verdict: string;
  /** The asset uuid the backend resolved the hop's source to; null: it resolved none. */
  resolvedSource: string | null;
  resolvedTarget: string | null;
  provenBy: PathReading[];
  reasons: PathReading[];
}

/** One recorded chain, read by its id: the recorded path. */
export interface RecordedPath {
  uuid: string | null;
  workflow: string | null;
  effect: string | null;
  verdict: string | null;
  effectOutcomeId: string | null;
  observedAt: string | null;
  /** The instant the hops were read against; null when none was served. */
  dispatchAt: string | null;
  hops: PathHop[];
  unreadable?: UnreadableRows;
}
