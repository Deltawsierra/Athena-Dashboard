/**
 * The reach map's model, layout and table form: pure functions over what the
 * backend recorded (shared/reach-history.ts), with no React, so the drawing and
 * the tables are made from one model and tested without a screen.
 *
 * Nothing here infers. A node or a line exists only for an edge the history
 * holds as in force at the instant read; a step of the recorded path is drawn
 * only over the edge whose history row its own reading cites, never by matching
 * a hop's name to a node; and what is recorded but not drawn is listed with why.
 */
import type { EdgeChange, EdgeEnd, EdgeHistoryAsOf, PathHop, RecordedPath } from "@shared/reach-history";

/** The kinds this version draws: agents, the accounts they act as, tools, permissions, and the effect. */
export const COLUMNS = [
  { key: "agent", label: "Agents" },
  { key: "account", label: "Accounts" },
  { key: "tool", label: "Tools" },
  { key: "permission", label: "Permissions" },
  { key: "effect", label: "Effect" },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]["key"];

/** The edge kinds drawn, as the backend spells them (assurance/authority_chain.py EDGE_*), and how each reads. */
export const DRAWN_EDGE_KINDS: Record<string, string> = {
  identity: "acts as",
  invokes: "invokes",
  reach: "reaches by effective access",
  action: "declares the permission",
};

/** Why an edge kind the history keeps is not drawn. */
const NOT_DRAWN_KINDS: Record<string, string> = {
  inferred: "only an inferred edge joins these; nothing declared it, so it is not drawn",
  identity_gap: "an identity reference discovery could not place",
  tool_gap: "a tool reference discovery could not place",
  declares: "a component declares its permissions; the permissions are drawn, not this",
  component: "a component exists under this name; it names the nodes and is not an edge",
};

const ASSET_COLUMNS: Record<string, ColumnKey> = {
  agent: "agent",
  service_account: "account",
  tool: "tool",
  mcp_server: "tool",
  skill: "tool",
};

/** Where an end with no kind served sits, by what the edge kind itself says of it, and nothing else. */
const ROLE_COLUMNS: Record<string, { source?: ColumnKey; target?: ColumnKey }> = {
  identity: { source: "agent", target: "account" },
  invokes: { source: "agent", target: "tool" },
  reach: { target: "tool" },
  action: { target: "permission" },
};

export interface MapNode {
  id: string;
  column: ColumnKey;
  kind: string | null;
  name: string | null;
  /** The asset's uuid, a permission, or the effect: what the node is shown with when it has no name. */
  ref: string;
  /** What the node reads as: its name, or that it is unnamed, with its id. */
  label: string;
}

export interface MapEdge {
  /** The edge's identity across instants: kind, source and target. */
  key: string;
  record: string | null;
  kind: string;
  relation: string;
  from: string;
  to: string;
  inForceFrom: string | null;
  /** What the changes read is asked with, for this edge. */
  query: { kind: string; source: string; target: string };
}

export interface NotDrawn {
  record: string | null;
  kind: string | null;
  /** The source and the target as the history recorded them, in words. */
  source: string;
  target: string;
  why: string;
}

export type MapState =
  /** The history never began: nothing records what was in force at any time. */
  | "not_begun"
  /** The instant is before the history began. */
  | "not_covered"
  /** The backend did not say whether the instant is covered: nothing is drawn. */
  | "not_said"
  /** The backend said the instant is covered and served no list of edges: nothing is drawn. */
  | "not_listed"
  | "drawn";

export interface ReachMapModel {
  at: string | null;
  begun: string | null;
  state: MapState;
  nodes: MapNode[];
  edges: MapEdge[];
  notDrawn: NotDrawn[];
  /** How much of what is in force was read: the counts as served, and the rows that could not be read. */
  partial: {
    truncated: boolean | null;
    returned: number | null;
    total: number | null;
    /** Rows this console could not read. */
    unreadable: number;
    /** Rows Athena-Backend itself could not read, as it counted them; null when it did not say. */
    backendUnreadable: number | null;
    isPartial: boolean;
  };
}

function unnamed(ref: string): string {
  return `unnamed (${ref})`;
}

/** One end as the history recorded it, in words: what the tables show for an edge not drawn. */
export function endText(end: EdgeEnd | null): string {
  if (end === null) return "no target recorded";
  if (end.gap !== null) {
    const reasons = end.gap.reasons.length > 0 ? ` (${end.gap.reasons.join(", ")})` : "";
    return `unplaced reference ${end.gap.reference ?? "not recorded"}${reasons}`;
  }
  if (end.component !== null) {
    const { kind, identifier, name } = end.component;
    return `component ${kind ?? "kind not recorded"} ${identifier ?? "identifier not recorded"} named ${name ?? "nothing"}`;
  }
  if (end.permission !== null) return `permission ${end.permission}`;
  if (end.uuid !== null) return end.name ?? unnamed(end.uuid);
  return "not recorded";
}

function endColumn(end: EdgeEnd, kind: string, role: "source" | "target"): ColumnKey | null {
  if (end.gap !== null || end.component !== null) return null;
  if (end.permission !== null) return role === "target" && kind === "action" ? "permission" : null;
  if (end.uuid === null) return null;
  if (end.kind !== null) return ASSET_COLUMNS[end.kind] ?? null;
  return ROLE_COLUMNS[kind]?.[role] ?? null;
}

function endNode(end: EdgeEnd, column: ColumnKey, owner: string): MapNode {
  if (column === "permission" && end.permission !== null) {
    return { id: `permission:${owner}:${end.permission}`, column, kind: "permission", name: end.permission, ref: end.permission, label: end.permission };
  }
  const id = end.uuid as string;
  return { id, column, kind: end.kind, name: end.name, ref: id, label: end.name ?? unnamed(id) };
}

export function edgeKey(kind: string, source: string, target: string): string {
  return `${kind}\u0000${source}\u0000${target}`;
}

/** Every row of the read this console could not read, over every list it counted (a list that was not one counts 1). */
function unreadableCount(history: EdgeHistoryAsOf): number {
  return Object.values(history.unreadable ?? {}).reduce<number>((sum, held) => sum + (typeof held === "number" ? held : 1), 0);
}

/** The map of what the history holds in force at the instant read. */
export function buildReachMap(history: EdgeHistoryAsOf): ReachMapModel {
  const unreadable = unreadableCount(history);
  const backendUnreadable = history.backendUnreadable;
  const partial = {
    truncated: history.truncated,
    returned: history.returned,
    total: history.total,
    unreadable,
    backendUnreadable,
    isPartial: history.truncated !== false || unreadable > 0 || (backendUnreadable ?? 0) > 0,
  };
  const base = { at: history.at, begun: history.begun, partial };
  if (history.begun === null) return { ...base, state: "not_begun", nodes: [], edges: [], notDrawn: [] };
  if (history.covered === false) return { ...base, state: "not_covered", nodes: [], edges: [], notDrawn: [] };
  if (history.covered !== true) return { ...base, state: "not_said", nodes: [], edges: [], notDrawn: [] };
  if (history.edges === null) return { ...base, state: "not_listed", nodes: [], edges: [], notDrawn: [] };

  const nodes = new Map<string, MapNode>();
  const edges: MapEdge[] = [];
  const notDrawn: NotDrawn[] = [];
  for (const edge of history.edges) {
    const kind = edge.kind;
    const said = { record: edge.record, kind, source: endText(edge.source), target: endText(edge.target) };
    if (edge.unreadable !== null) {
      notDrawn.push({ ...said, why: `Athena-Backend could not read this row: ${edge.unreadable}` });
      continue;
    }
    if (kind === null || !(kind in DRAWN_EDGE_KINDS)) {
      notDrawn.push({ ...said, why: (kind && NOT_DRAWN_KINDS[kind]) ?? "an edge kind this map does not draw" });
      continue;
    }
    if (edge.target === null) {
      notDrawn.push({ ...said, why: "the record names no target, so there is nothing to draw it to" });
      continue;
    }
    const fromColumn = endColumn(edge.source, kind, "source");
    const toColumn = endColumn(edge.target, kind, "target");
    if (fromColumn === null || toColumn === null) {
      notDrawn.push({ ...said, why: "one end is not an agent, account, tool or permission the history names, so it is not drawn" });
      continue;
    }
    const from = endNode(edge.source, fromColumn, "");
    const to = endNode(edge.target, toColumn, from.id);
    nodes.set(from.id, nodes.get(from.id) ?? from);
    nodes.set(to.id, nodes.get(to.id) ?? to);
    const target = edge.target.permission ?? (edge.target.uuid as string);
    edges.push({
      key: edgeKey(kind, from.id, target),
      record: edge.record,
      kind,
      relation: DRAWN_EDGE_KINDS[kind],
      from: from.id,
      to: to.id,
      inForceFrom: edge.inForceFrom,
      query: { kind, source: from.id, target },
    });
  }
  return { ...base, state: "drawn", nodes: Array.from(nodes.values()), edges, notDrawn };
}

// ---- the recorded path ----

export type RecordStatus =
  /** The row is an edge drawn on this map. */
  | "drawn"
  /** The row is in force and recorded, but of a kind or with an end this map does not draw. */
  | "not_drawn"
  /** The read was partial, so the row may be among what was not read. */
  | "not_read"
  /** The read was whole and the row is not in force at this instant. */
  | "not_in_force";

export interface StepRecord {
  record: string;
  status: RecordStatus;
  edge: MapEdge | null;
}

export interface PathStep {
  step: number;
  hop: PathHop;
  /** The edge history rows the step's readings cite, each with what became of it on this map. */
  records: StepRecord[];
  /** True when no reading of the step cites an edge history row: the step is not recorded in the edge history. */
  notRecorded: boolean;
}

export function pathSteps(path: RecordedPath, map: ReachMapModel): PathStep[] {
  const byRecord = new Map(map.edges.filter((edge) => edge.record !== null).map((edge) => [edge.record as string, edge]));
  const notDrawn = new Set(map.notDrawn.map((row) => row.record).filter((record): record is string => record !== null));
  return path.hops.map((hop, position) => {
    // Every row a reading rests on (`records`), or its one row when it names no list.
    const cited = [...hop.provenBy, ...hop.reasons].flatMap((reading) =>
      reading.records.length > 0 ? reading.records : reading.record !== null ? [reading.record] : [],
    );
    const records = Array.from(new Set(cited)).map((record): StepRecord => {
      const edge = byRecord.get(record) ?? null;
      if (edge) return { record, status: "drawn", edge };
      if (notDrawn.has(record)) return { record, status: "not_drawn", edge: null };
      return { record, status: map.partial.isPartial ? "not_read" : "not_in_force", edge: null };
    });
    return { step: (hop.index ?? position) + 1, hop, records, notRecorded: records.length === 0 };
  });
}

/** The edges the recorded path is drawn over on this map, once each. */
export function usedEdges(steps: PathStep[]): MapEdge[] {
  const seen = new Map<string, MapEdge>();
  for (const step of steps) for (const one of step.records) if (one.edge) seen.set(one.edge.key, one.edge);
  return Array.from(seen.values());
}

/** Which step each drawn edge carries, for its label: "Step 2", or "Steps 2, 3". */
export function stepsOnEdges(steps: PathStep[]): Map<string, number[]> {
  const on = new Map<string, number[]>();
  for (const step of steps) {
    for (const one of step.records) {
      if (!one.edge) continue;
      const list = on.get(one.edge.key) ?? [];
      if (!list.includes(step.step)) list.push(step.step);
      on.set(one.edge.key, list);
    }
  }
  return on;
}

// ---- after the fix ----

/**
 * The first recorded change after the dispatch that took an edge the path used
 * out of force: the instant "after the fix" is read at by default. Null when the
 * history records none (or the dispatch instant is not known): then nothing is
 * chosen for the operator.
 */
export function firstRemovalAfter(dispatchAt: string | null, changes: EdgeChange[][]): string | null {
  if (dispatchAt === null) return null;
  const from = Date.parse(dispatchAt);
  if (Number.isNaN(from)) return null;
  let first: { at: number; iso: string } | null = null;
  for (const list of changes) {
    for (const change of list) {
      if (change.inForce !== false || change.noticedAt === null) continue;
      const at = Date.parse(change.noticedAt);
      if (Number.isNaN(at) || at <= from) continue;
      if (first === null || at < first.at) first = { at, iso: change.noticedAt };
    }
  }
  return first?.iso ?? null;
}

export type AfterStatus =
  /** The edge is in force at the later instant. */
  | "still_in_force"
  /** The history records it going out of force after the dispatch, at or before the later instant. */
  | "removed"
  /** The later read was partial, or the edge's changes could not be read: what became of it is not known. */
  | "not_read"
  /** Not in force at the later instant, and no removal of it is recorded. */
  | "not_recorded";

export interface AfterEdge {
  edge: MapEdge;
  status: AfterStatus;
  /** The recorded change that took it out of force, when there is one. */
  removedAt: string | null;
}

export interface AfterModel {
  edges: AfterEdge[];
  /** The account and tool edges the path used remain, and a permission it used was removed. */
  narrowed: boolean;
}

export function afterTheFix(
  used: MapEdge[],
  after: ReachMapModel,
  changes: Map<string, EdgeChange[] | null>,
  dispatchAt: string | null,
): AfterModel {
  const inForce = new Set(after.edges.map((edge) => edge.key));
  const until = after.at === null ? Number.NaN : Date.parse(after.at);
  const from = dispatchAt === null ? Number.NaN : Date.parse(dispatchAt);
  const edges = used.map((edge): AfterEdge => {
    if (after.state === "drawn" && inForce.has(edge.key)) return { edge, status: "still_in_force", removedAt: null };
    const list = changes.get(edge.key);
    const removal = (list ?? []).find((change) => {
      if (change.inForce !== false || change.noticedAt === null) return false;
      const at = Date.parse(change.noticedAt);
      return !Number.isNaN(at) && !Number.isNaN(until) && !Number.isNaN(from) && at > from && at <= until;
    });
    if (removal && after.state === "drawn") return { edge, status: "removed", removedAt: removal.noticedAt };
    if (after.state !== "drawn" || after.partial.isPartial || list === null || list === undefined) {
      return { edge, status: "not_read", removedAt: null };
    }
    return { edge, status: "not_recorded", removedAt: null };
  });
  const permissions = edges.filter((one) => one.edge.kind === "action");
  const others = edges.filter((one) => one.edge.kind !== "action");
  const narrowed =
    permissions.some((one) => one.status === "removed") && others.length > 0 && others.every((one) => one.status === "still_in_force");
  return { edges, narrowed };
}

// ---- layout ----

export const LAYOUT = { columnWidth: 200, nodeWidth: 160, nodeHeight: 36, rowHeight: 56, pad: 20, head: 30 } as const;

export interface Placed {
  node: MapNode;
  x: number;
  y: number;
}

export interface Layout {
  width: number;
  height: number;
  placed: Map<string, Placed>;
}

const byName = (a: MapNode, b: MapNode) => {
  const unnamedA = a.name === null ? 1 : 0;
  const unnamedB = b.name === null ? 1 : 0;
  if (unnamedA !== unnamedB) return unnamedA - unnamedB;
  const name = (a.name ?? "").localeCompare(b.name ?? "");
  return name !== 0 ? name : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/**
 * Fixed columns by kind, nodes in a column by name and then id, one row each: the
 * same records always draw the same picture, and nothing is placed by a guess.
 */
export function layoutReachMap(nodes: MapNode[]): Layout {
  const placed = new Map<string, Placed>();
  let rows = 0;
  COLUMNS.forEach((column, index) => {
    const inColumn = nodes.filter((node) => node.column === column.key).sort(byName);
    rows = Math.max(rows, inColumn.length);
    inColumn.forEach((node, row) => {
      placed.set(node.id, {
        node,
        x: LAYOUT.pad + index * LAYOUT.columnWidth,
        y: LAYOUT.pad + LAYOUT.head + row * LAYOUT.rowHeight,
      });
    });
  });
  return {
    width: LAYOUT.pad * 2 + (COLUMNS.length - 1) * LAYOUT.columnWidth + LAYOUT.nodeWidth,
    height: LAYOUT.pad * 2 + LAYOUT.head + Math.max(rows, 1) * LAYOUT.rowHeight,
    placed,
  };
}

// ---- table form ----

export interface ReachRow {
  record: string | null;
  from: string;
  relation: string;
  to: string;
  inForceFrom: string | null;
}

export function reachTable(map: ReachMapModel): ReachRow[] {
  const nodes = new Map(map.nodes.map((node) => [node.id, node]));
  const label = (id: string) => nodes.get(id)?.label ?? id;
  return map.edges
    .map((edge) => ({ record: edge.record, from: label(edge.from), relation: edge.relation, to: label(edge.to), inForceFrom: edge.inForceFrom }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || (a.record ?? "").localeCompare(b.record ?? ""));
}

/** What a record's status says, in words. */
export const RECORD_STATUS_TEXT: Record<RecordStatus, string> = {
  drawn: "drawn on the map",
  not_drawn: "recorded, of a kind this map does not draw",
  not_read: "not read: the read of this time was partial",
  not_in_force: "not in force at this time",
};

export const AFTER_STATUS_TEXT: Record<AfterStatus, string> = {
  still_in_force: "still in force",
  removed: "removed",
  not_read: "not known: not read",
  not_recorded: "not in force, and no removal is recorded",
};

export const NOT_RECORDED_STEP = "This step is not recorded in the edge history.";

/** A recorded edge as a reader may compare it with the map: its row, or that it has none. */
export function recordLabel(record: string | null): string {
  return record === null ? "row not recorded" : `row ${record}`;
}
