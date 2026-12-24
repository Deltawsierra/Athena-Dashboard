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
 * One exact instant, as Athena-Backend reads one: a date, a time to the second (a
 * fraction of up to six digits allowed) and an offset (Z or +hh:mm). Anything else
 * ("yesterday", a bare date, a time with no seconds or no offset) is not read as an
 * instant here, so this console never sends one the backend would refuse.
 */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export function isInstant(value: unknown): value is string {
  return typeof value === "string" && INSTANT.test(value) && !Number.isNaN(Date.parse(value));
}

/** A reference discovery could not place, as the history recorded it. */
export interface EdgeGap {
  reference: string | null;
  reasons: string[];
}

/** A component as the history named it: what a `component` row records. */
export interface EdgeComponent {
  kind: string | null;
  identifier: string | null;
  name: string | null;
}

/**
 * One end of a recorded edge, as the history names it at the instant read: an asset
 * (uuid, kind, name), a permission, a gap, or a component's naming. Every field not
 * served is null.
 */
export interface EdgeEnd {
  /** The asset's uuid; null for a permission, a gap or a component's naming, or when none was served. */
  uuid: string | null;
  /** The asset's kind as the history names it then; null when it names none. */
  kind: string | null;
  /** The asset's name as the history names it then; null when it names none: shown as unnamed, with its id. */
  name: string | null;
  /** The permission an action edge declares; null otherwise. */
  permission: string | null;
  /** The reference discovery could not place, when the end is one (a gap); null otherwise. */
  gap: EdgeGap | null;
  /** The component a `component` row names; null otherwise. */
  component: EdgeComponent | null;
}

/** One edge in force at the instant read, and the history row that records it. */
export interface RecordedEdge {
  /** The edge history row's id; null when none was served. */
  record: string | null;
  kind: string | null;
  source: EdgeEnd;
  /** Null: the record names no target (a `declares` row), or the backend could not read it (`unreadable`). */
  target: EdgeEnd | null;
  inForceFrom: string | null;
  noticedAt: string | null;
  /** The backend's own words when it could not read this row's recorded target; null otherwise. */
  unreadable: string | null;
}

/** The edges of one deployment in force at one instant. */
export interface EdgeHistoryAsOf {
  /** The instant the backend answered for. */
  at: string | null;
  /** From when the history covers the deployment; null: it never began (or the backend said nothing). */
  begun: string | null;
  /** Whether the instant is covered: false before `begun`; null when the backend said nothing. */
  covered: boolean | null;
  /** Null: the backend served no list (history unknown at this instant), which is not an empty one. */
  edges: RecordedEdge[] | null;
  returned: number | null;
  total: number | null;
  /** True: some edges in force were left out of this page. Null: not said. */
  truncated: boolean | null;
  pageSize: number | null;
  offset: number | null;
  nextOffset: number | null;
  /** How many rows of this page Athena-Backend itself could not read; null when it did not say. Kept apart from `unreadable`. */
  backendUnreadable: number | null;
  /** Rows this console could not read, by list. */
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
  /** Null: nothing was ever recorded for this edge (the history never began), which is not an empty list. */
  changes: EdgeChange[] | null;
  /** From when the history covers the deployment; null: it never began, or not said. */
  begun: string | null;
  truncated: boolean | null;
  unreadable?: UnreadableRows;
}

/** One reading of a hop, and the edge history rows it rests on. */
export interface PathReading {
  verdict: string;
  code: string;
  detail: string;
  /** The one row it rests on; null when it rests on none, on more than one, or none was served. */
  record: string | null;
  /** Every row it rests on; empty for none, or when none was served. */
  records: string[];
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
