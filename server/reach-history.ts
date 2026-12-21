/**
 * The reach map's three reads of Athena-Backend, and every word of their wire.
 *
 * The reach map (client/src/components/authority/ReachMap.tsx) draws what one
 * deployment could reach as of a chosen instant and marks the path one recorded
 * chain took. It may draw nothing it has to infer, so it reads only what the
 * backend recorded:
 *
 *   GET /api/assurance/deployments/<uuid>/edge-history/?at=<instant>[&offset=]
 *       the edges in force at that instant (assurance.models.AuthorityEdgeVersion)
 *   GET /api/assurance/deployments/<uuid>/edge-history/changes/?kind=&source=&target=
 *       every recorded change of one edge, oldest first
 *   GET /api/assurance/deployments/<uuid>/authority-chains/<chain>/
 *       one recorded chain, with the assets the backend resolved each hop to and
 *       the edge history row each reading rests on
 *
 * This is the ONE file that knows those paths and field names: when the backend
 * names one differently, this file changes and nothing else does. Everything
 * leaves here in the console's shapes (shared/reach-history.ts).
 *
 * Reads only, as the signed-in person, under the read deadline every assurance
 * read is under (server/routes.ts boundedRelayRead on /api/assurance). Nothing
 * here writes, locks or queues, and no stop, pause, stand-down, terminate or
 * revoke goes through this file or waits on it.
 *
 * A backend that does not serve these reads answers 404: that is said as
 * REACH_NOT_SERVED, never as an empty map.
 */
import type { Request, Response } from "express";

import { asyncHandler } from "./auth";
import { HISTORY_MAX_OFFSET, historyOffset } from "./assurance";
import { body, call, ControlPlaneRefused, ControlPlaneSignInRequired, ControlPlaneUnavailable } from "./control-plane";
import { rowsOf, withUnreadable, type UnreadableRows } from "@shared/unreadable-rows";
import {
  BACKEND_REFUSED_PARAMETER, CHAIN_NOT_FOUND, INVALID_AT, INVALID_EDGE, MAX_EDGE_TARGET_CHARS, REACH_NOT_SERVED, isInstant,
  type EdgeChange, type EdgeChanges, type EdgeEnd, type EdgeHistoryAsOf, type PathHop, type PathReading, type RecordedEdge,
  type RecordedPath,
} from "@shared/reach-history";

// ---- the backend's paths ----

// Each written out whole, so a reader (and tests/the-service-token-rides-on-every-stop-and-on-nothing-else.test.ts) sees the path as sent.
export const BACKEND_PATHS = {
  edgeHistory: (uuid: string) => `/api/assurance/deployments/${encodeURIComponent(uuid)}/edge-history/`,
  edgeChanges: (uuid: string) => `/api/assurance/deployments/${encodeURIComponent(uuid)}/edge-history/changes/`,
  chain: (uuid: string, chain: string) => `/api/assurance/deployments/${encodeURIComponent(uuid)}/authority-chains/${encodeURIComponent(chain)}/`,
} as const;

// ---- reading the wire ----

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const flag = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
/** A row id: the backend's ids are integers or strings; either is carried as a string, nothing else as one. */
const rowId = (v: unknown): string | null =>
  typeof v === "number" && Number.isFinite(v) ? String(v) : text(v);
const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Each element of a list of words that is a string; anything else in it is not one of them. */
const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((one): one is string => typeof one === "string") : []);

/**
 * One end as the history serves it: a node `{uuid, kind, name}`, `{gap: {reference,
 * reasons}}`, `{permission}` or `{component: {kind, identifier, name}}`. Whatever is
 * not served is null.
 */
function edgeEnd(raw: unknown): EdgeEnd {
  const end = object(raw);
  const gap = object(end?.gap);
  const component = object(end?.component);
  return {
    uuid: text(end?.uuid),
    kind: text(end?.kind),
    name: text(end?.name),
    permission: text(end?.permission),
    gap: gap ? { reference: text(gap.reference), reasons: words(gap.reasons) } : null,
    component: component ? { kind: text(component.kind), identifier: text(component.identifier), name: text(component.name) } : null,
  };
}

function recordedEdge(raw: Record<string, unknown>): RecordedEdge {
  return {
    record: rowId(raw.record),
    kind: text(raw.kind),
    source: edgeEnd(raw.source),
    // Null on the wire is a row that names no target, or one the backend could not read: kept null.
    target: raw.target === null || raw.target === undefined ? null : edgeEnd(raw.target),
    inForceFrom: text(raw.in_force_from),
    noticedAt: text(raw.noticed_at),
    unreadable: text(raw.unreadable),
  };
}

/** A list the backend served as null (or not at all) is null here, never an empty list; anything else is read row by row. */
function listOrNull<T>(raw: unknown, unreadable: UnreadableRows, list: string, read: (row: Record<string, unknown>) => T): T[] | null {
  if (raw === null || raw === undefined) return null;
  return rowsOf(raw, unreadable, list).map(read);
}

export function edgeHistoryOf(raw: Record<string, unknown>): EdgeHistoryAsOf {
  const unreadable: UnreadableRows = {};
  const edges = listOrNull(raw.edges, unreadable, "edges", recordedEdge);
  return {
    at: text(raw.at),
    begun: text(raw.begun),
    covered: flag(raw.covered),
    edges,
    returned: count(raw.returned),
    total: count(raw.total),
    truncated: flag(raw.truncated),
    pageSize: count(raw.page_size),
    offset: count(raw.offset),
    nextOffset: count(raw.next_offset),
    backendUnreadable: count(raw.unreadable),
    ...withUnreadable(unreadable),
  };
}

export function edgeChangesOf(raw: Record<string, unknown>): EdgeChanges {
  const unreadable: UnreadableRows = {};
  const changes = listOrNull(raw.changes, unreadable, "changes", (row): EdgeChange => ({
    record: rowId(row.record),
    inForce: flag(row.in_force),
    noticedAt: text(row.noticed_at),
  }));
  return { changes, begun: text(raw.begun), truncated: flag(raw.truncated), ...withUnreadable(unreadable) };
}

function chainNode(raw: unknown): { kind: string; ref: string } {
  const node = object(raw);
  return { kind: text(node?.kind) ?? "", ref: text(node?.ref) ?? "" };
}

function readings(raw: unknown, unreadable: UnreadableRows, list: string): PathReading[] {
  return rowsOf(raw, unreadable, list).map((row) => ({
    verdict: text(row.verdict) ?? "",
    code: text(row.code) ?? "",
    detail: text(row.detail) ?? "",
    record: rowId(row.record),
    records: Array.isArray(row.records) ? row.records.map(rowId).filter((one): one is string => one !== null) : [],
  }));
}

export function recordedPathOf(raw: Record<string, unknown>): RecordedPath {
  const unreadable: UnreadableRows = {};
  const hops: PathHop[] = rowsOf(raw.hops, unreadable, "hops").map((hop) => {
    const resolved = object(hop.resolved);
    return {
      index: count(hop.index),
      relation: text(hop.relation) ?? "",
      from: chainNode(hop.from),
      to: chainNode(hop.to),
      verdict: text(hop.verdict) ?? "",
      resolvedSource: text(resolved?.source_uuid),
      resolvedTarget: text(resolved?.target_uuid),
      provenBy: readings(hop.proven_by, unreadable, "hops.provenBy"),
      reasons: readings(hop.reasons, unreadable, "hops.reasons"),
    };
  });
  return {
    uuid: text(raw.uuid),
    workflow: text(raw.workflow),
    effect: text(raw.effect),
    verdict: text(raw.verdict),
    effectOutcomeId: text(raw.effect_outcome_id),
    observedAt: text(raw.observed_at),
    dispatchAt: text(raw.dispatch_at),
    hops,
    ...withUnreadable(unreadable),
  };
}

// ---- asking ----

/** The backend did not serve this read (its 404): this backend does not serve reach history yet. */
export class ReachNotServed extends ControlPlaneUnavailable {}
/** The backend has no such chain for this deployment (its 404 on the one-chain read). */
export class ChainNotFound extends ControlPlaneUnavailable {}
/**
 * The backend refused a parameter (its 400). `words` is what it said, as it said it:
 * `{"error", "code"}` gives its sentence and its code; a body with no code (a bad
 * offset is `{"offset": "..."}`) gives each field's words. Never read as an outage.
 */
export class ReachParameterRefused extends ControlPlaneUnavailable {
  constructor(readonly words: string, readonly backendCode: string | null) {
    super(`Athena-Backend refused this read: ${words}`);
  }
}

/** The backend's words in a 400's body. */
export function refusalOf(raw: string): { words: string; backendCode: string | null } {
  let parsed: unknown = null;
  try { parsed = JSON.parse(raw); } catch { /* not JSON: its text is its words */ }
  const said = object(parsed);
  if (!said) return { words: raw.trim() || "no reason was given", backendCode: null };
  if (typeof said.error === "string" && said.error !== "") return { words: said.error, backendCode: text(said.code) };
  const fields = Object.entries(said).map(([field, value]) => {
    const what = typeof value === "string" ? value : Array.isArray(value) ? words(value).join(" ") : JSON.stringify(value);
    return `${field}: ${what}`;
  });
  return { words: fields.join("; ") || "no reason was given", backendCode: text(said.code) };
}

async function readReach(path: string, onNotFound: (message: string) => Error): Promise<Record<string, unknown>> {
  const response = await call(path);
  if (response.status === 404) throw onNotFound(`the Athena control plane answered 404: ${await body(response)}`);
  if (response.status === 400) {
    const { words: said, backendCode } = refusalOf(await body(response));
    throw new ReachParameterRefused(said, backendCode);
  }
  if (response.status === 403) {
    throw new ControlPlaneRefused(`the Athena control plane answered 403: ${await body(response)}`, 403);
  }
  if (!response.ok) {
    const message = `the Athena control plane answered ${response.status}: ${await body(response)}`;
    // A 401 the person's renewed token still drew: their backend sign-in ended (as server/assurance.ts reads it).
    if (response.status === 401) {
      throw new ControlPlaneSignInRequired(`${message} (Athena-Backend no longer takes your sign-in: sign in to it again)`);
    }
    throw new ControlPlaneUnavailable(message);
  }
  const payload = await response.json().catch(() => null);
  const read = object(payload);
  if (!read) throw new ControlPlaneUnavailable("the Athena control plane returned a body that was not a JSON object");
  return read;
}

const notServed = (message: string) => new ReachNotServed(message);

export async function edgeHistory(uuid: string, at: string, offset?: number): Promise<EdgeHistoryAsOf> {
  const query = new URLSearchParams({ at });
  if (offset !== undefined) query.set("offset", String(offset));
  return edgeHistoryOf(await readReach(`${BACKEND_PATHS.edgeHistory(uuid)}?${query.toString()}`, notServed));
}

export async function edgeChanges(uuid: string, edge: { kind: string; source: string; target: string }): Promise<EdgeChanges> {
  const query = new URLSearchParams({ kind: edge.kind, source: edge.source, target: edge.target });
  return edgeChangesOf(await readReach(`${BACKEND_PATHS.edgeChanges(uuid)}?${query.toString()}`, notServed));
}

export async function recordedPath(uuid: string, chain: string): Promise<RecordedPath> {
  return recordedPathOf(await readReach(BACKEND_PATHS.chain(uuid, chain), (message) => new ChainNotFound(message)));
}

// ---- this console's routes ----

/** A chain id as it may go in a read's path: what the deployment ids are held to (client/src/pages/Authority.tsx). */
const CHAIN_ID = /^[0-9A-Za-z][0-9A-Za-z_-]*$/;

/** The one value of a query parameter, or why it cannot be read. */
function one(req: Request, key: string): { value?: string; repeated: boolean } {
  const raw = req.query[key];
  if (raw === undefined) return { repeated: false };
  if (typeof raw !== "string") return { repeated: true };
  return { value: raw, repeated: false };
}

function refuse(res: Response, status: number, code: string, error: string): void {
  res.status(status).json({ error, code });
}

/** Any parameter but `allowed`: refused here, as the backend refuses one, never read as none. */
function others(req: Request, res: Response, allowed: readonly string[]): boolean {
  const extra = Object.keys(req.query).filter((name) => !allowed.includes(name));
  if (extra.length === 0) return false;
  refuse(res, 400, "unknown_parameter", `this read takes ${allowed.map((name) => `\`${name}\``).join(", ")} and nothing else: ${extra.join(", ")} was sent`);
  return true;
}

/**
 * The handlers of this console's three reach routes (registered in server/routes.ts
 * beside the authority reads), relayed as GETs. `assuranceUnavailable` is the
 * assurance routes' own answer to a refused or failed read, so these say an outage,
 * a refusal and a missing sign-in exactly as the authority screens do.
 */
export function reachHistoryHandlers(assuranceUnavailable: (res: Response, cause: unknown) => boolean) {
  const answer = (res: Response, cause: unknown) => {
    if (cause instanceof ReachNotServed) {
      refuse(res, 404, REACH_NOT_SERVED, "This backend does not serve reach history yet.");
      return true;
    }
    if (cause instanceof ChainNotFound) {
      refuse(res, 404, CHAIN_NOT_FOUND, "Athena-Backend has no recorded chain with this id for this deployment.");
      return true;
    }
    if (cause instanceof ReachParameterRefused) {
      res.status(400).json({ error: cause.message, code: BACKEND_REFUSED_PARAMETER, backendCode: cause.backendCode });
      return true;
    }
    return assuranceUnavailable(res, cause);
  };

  const edgeHistoryRead = asyncHandler(async (req, res) => {
    if (others(req, res, ["at", "offset"])) return;
    const at = one(req, "at");
    if (at.repeated || !isInstant(at.value)) {
      refuse(res, 400, INVALID_AT, "`at` must be given once, as one exact instant with an offset, for example 2026-11-02T10:00:00Z.");
      return;
    }
    const rawOffset = one(req, "offset");
    let offset: number | undefined;
    if (rawOffset.repeated || (rawOffset.value !== undefined && historyOffset(rawOffset.value) === null)) {
      refuse(res, 400, "invalid_offset", `?offset= must be given once, as plain digits, a whole number from 0 to ${HISTORY_MAX_OFFSET}`);
      return;
    }
    if (rawOffset.value !== undefined) offset = historyOffset(rawOffset.value) ?? undefined;
    try {
      res.json(await edgeHistory(req.params.uuid, at.value, offset));
    } catch (cause) {
      if (answer(res, cause)) return;
      throw cause;
    }
  });

  const edgeChangesRead = asyncHandler(async (req, res) => {
    if (others(req, res, ["kind", "source", "target"])) return;
    const edge: Record<string, string> = {};
    for (const key of ["kind", "source", "target"] as const) {
      const got = one(req, key);
      if (got.repeated || !got.value || got.value.length > MAX_EDGE_TARGET_CHARS) {
        refuse(res, 400, INVALID_EDGE, `\`${key}\` must be given once, not empty, and at most ${MAX_EDGE_TARGET_CHARS} characters long.`);
        return;
      }
      edge[key] = got.value;
    }
    try {
      res.json(await edgeChanges(req.params.uuid, { kind: edge.kind, source: edge.source, target: edge.target }));
    } catch (cause) {
      if (answer(res, cause)) return;
      throw cause;
    }
  });

  const chainRead = asyncHandler(async (req, res) => {
    if (others(req, res, [])) return;
    if (!CHAIN_ID.test(req.params.chain)) {
      refuse(res, 400, "invalid_chain", "This is not a chain id Athena-Backend issues, so no chain is read for it.");
      return;
    }
    try {
      res.json(await recordedPath(req.params.uuid, req.params.chain));
    } catch (cause) {
      if (answer(res, cause)) return;
      throw cause;
    }
  });

  return { edgeHistoryRead, edgeChangesRead, chainRead };
}
