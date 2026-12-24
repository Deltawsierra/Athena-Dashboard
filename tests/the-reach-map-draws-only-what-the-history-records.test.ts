import { describe, it, expect } from "vitest";

import {
  afterTheFix, buildReachMap, edgeKey, firstRemovalAfter, layoutReachMap, pathSteps, reachTable, usedEdges,
} from "@/components/authority/reachMapModel";
import type { EdgeHistoryAsOf, PathHop, RecordedEdge, RecordedPath } from "@shared/reach-history";

/**
 * The reach map's model (client/src/components/authority/reachMapModel.ts), on the
 * console's shapes of what the backend recorded (shared/reach-history.ts):
 *
 *   - a node or a line exists only for an edge the history holds in force, of a kind
 *     this map draws; every other recorded edge is listed with why it is not drawn;
 *   - a node the history does not name is unnamed, with its id, and an end with no
 *     kind sits only where the edge kind itself places it;
 *   - history that never began, a time it does not cover, and an answer that does
 *     not say, are each their own state, never an empty map;
 *   - a step of the recorded path is drawn only over the edge row its own reading
 *     cites, never by matching a hop's name to a node;
 *   - "after the fix" reads an edge removed only when the history records it removed;
 *   - the layout is the same for the same records, and the table holds the drawing's edges.
 */

const AGENT = "agent-1";
const ACCOUNT = "account-1";
const TOOL = "tool-1";

const END = { uuid: null, kind: null, name: null, permission: null, gap: null, component: null };
const asset = (uuid: string | null, kind: string | null, name: string | null) => ({ ...END, uuid, kind, name });
const permission = (name: string) => ({ ...END, permission: name });
const gap = (reference = "payments-v2", reasons = ["not_found"]) => ({ ...END, gap: { reference, reasons } });
const component = (kind: string, identifier: string, name: string) => ({ ...END, component: { kind, identifier, name } });
const edge = (record: string | null, kind: string | null, source: RecordedEdge["source"], target: RecordedEdge["target"], unreadable: string | null = null): RecordedEdge => ({
  record, kind, source, target, inForceFrom: "2026-10-01T00:00:00Z", noticedAt: "2026-10-01T00:00:00Z", unreadable,
});
const history = (edges: RecordedEdge[] | null, over: Partial<EdgeHistoryAsOf> = {}): EdgeHistoryAsOf => ({
  at: "2026-11-02T10:00:00Z", begun: "2026-10-01T00:00:00Z", covered: true, edges,
  returned: edges?.length ?? 0, total: edges?.length ?? null, truncated: false, pageSize: 500, offset: 0, nextOffset: null,
  backendUnreadable: 0, ...over,
});

const RECORDED: RecordedEdge[] = [
  edge("1", "invokes", asset(AGENT, "agent", "support-agent"), asset(TOOL, "tool", "payments")),
  edge("2", "identity", asset(AGENT, "agent", "support-agent"), asset(ACCOUNT, "service_account", "refunds-account")),
  edge("3", "action", asset(TOOL, "tool", "payments"), permission("payments:refund")),
];

const hop = (index: number, relation: string, from: string, to: string, records: (string | null)[]): PathHop => ({
  index, relation, from: { kind: "agent", ref: from }, to: { kind: "tool", ref: to }, verdict: "proven",
  resolvedSource: null, resolvedTarget: null,
  provenBy: records.map((record) => ({ verdict: "proven", code: "reach_in_force_at_dispatch", detail: "", record, records: record === null ? [] : [record] })), reasons: [],
});
const chain = (hops: PathHop[]): RecordedPath => ({
  uuid: "ch-1", workflow: "refunds", effect: "refund issued", verdict: "proven", effectOutcomeId: "out-1",
  observedAt: "2026-11-02T10:00:00Z", dispatchAt: "2026-11-02T10:00:00Z", hops,
});

describe("the map holds only what the history records", () => {
  it("draws each recorded edge of a drawn kind between the ends the history names, and nothing else", () => {
    const map = buildReachMap(history(RECORDED));
    expect(map.state).toBe("drawn");
    expect(map.edges.map((one) => [one.record, one.kind, one.from, one.to])).toEqual([
      ["1", "invokes", AGENT, TOOL],
      ["2", "identity", AGENT, ACCOUNT],
      ["3", "action", TOOL, `permission:${TOOL}:payments:refund`],
    ]);
    expect(map.nodes.map((one) => [one.id, one.column, one.label]).sort()).toEqual([
      [ACCOUNT, "account", "refunds-account"],
      [AGENT, "agent", "support-agent"],
      [`permission:${TOOL}:payments:refund`, "permission", "payments:refund"],
      [TOOL, "tool", "payments"],
    ]);
    expect(map.notDrawn).toEqual([]);
  });

  it("lists every recorded edge it does not draw, with why, and draws no line for any of them", () => {
    const map = buildReachMap(history([
      ...RECORDED,
      edge("4", "inferred", asset("agent-2", "agent", "report-agent"), asset(TOOL, "tool", "payments")),
      edge("5", "tool_gap", asset(AGENT, "agent", "support-agent"), gap()),
      edge("6", "component", asset(TOOL, "tool", "payments"), component("tool", "payments@v1", "payments")),
      edge("7", "invokes", asset(AGENT, "agent", "support-agent"), asset("store-1", "data_store", "orders")),
      edge("8", null, asset(AGENT, "agent", "support-agent"), asset(TOOL, "tool", "payments")),
    ]));
    expect(map.edges.map((one) => one.record)).toEqual(["1", "2", "3"]);
    expect(map.notDrawn.map((one) => one.record)).toEqual(["4", "5", "6", "7", "8"]);
    expect(map.notDrawn[0].why).toMatch(/inferred/);
    expect(map.notDrawn[3].why).toMatch(/not an agent, account, tool or permission/);
    // The inferred edge's agent and the data store appear nowhere on the map.
    expect(map.nodes.map((one) => one.id)).not.toContain("agent-2");
    expect(map.nodes.map((one) => one.id)).not.toContain("store-1");
  });

  it("shows a node the history does not name as unnamed, with its id", () => {
    const map = buildReachMap(history([edge("1", "invokes", asset(AGENT, "agent", "support-agent"), asset(TOOL, "tool", null))]));
    const tool = map.nodes.find((one) => one.id === TOOL);
    expect(tool?.name).toBeNull();
    expect(tool?.label).toBe(`unnamed (${TOOL})`);
  });

  it("places an end with no kind only where the edge kind itself places it, and draws none it cannot place", () => {
    const map = buildReachMap(history([
      edge("1", "identity", asset(AGENT, null, null), asset(ACCOUNT, null, null)),
      edge("2", "reach", asset("principal-1", null, null), asset(TOOL, null, null)),
      edge("3", "invokes", asset(null, "agent", "no id"), asset(TOOL, "tool", "payments")),
    ]));
    expect(map.edges.map((one) => one.record)).toEqual(["1"]);
    expect(map.nodes.find((one) => one.id === AGENT)?.column).toBe("agent");
    expect(map.nodes.find((one) => one.id === ACCOUNT)?.column).toBe("account");
    expect(map.notDrawn.map((one) => one.record)).toEqual(["2", "3"]);
  });

  it("says history that never began, a time it does not cover, and an answer that does not say, each as itself, never as an empty map", () => {
    expect(buildReachMap(history(RECORDED, { begun: null })).state).toBe("not_begun");
    expect(buildReachMap(history([], { covered: false })).state).toBe("not_covered");
    expect(buildReachMap(history(RECORDED, { covered: null })).state).toBe("not_said");
    for (const over of [{ begun: null }, { covered: false }, { covered: null }]) {
      const map = buildReachMap(history(RECORDED, over));
      expect(map.edges).toEqual([]);
      expect(map.state).not.toBe("drawn");
    }
    // An answer that covered the time and served nothing is drawn: nothing was recorded then.
    expect(buildReachMap(history([])).state).toBe("drawn");
  });

  it("reads a page left short, a page that does not say, and rows it could not read as partial, with the counts", () => {
    expect(buildReachMap(history(RECORDED)).partial.isPartial).toBe(false);
    expect(buildReachMap(history(RECORDED, { truncated: true, returned: 3, total: 9 })).partial).toMatchObject({
      isPartial: true, truncated: true, returned: 3, total: 9,
    });
    expect(buildReachMap(history(RECORDED, { truncated: null })).partial.isPartial).toBe(true);
    expect(buildReachMap(history(RECORDED, { unreadable: { edges: 2 } })).partial).toMatchObject({ isPartial: true, unreadable: 2 });
  });
});

describe("every target shape the history serves", () => {
  it("lists a component row with the component it names, a gap with its reference and reasons, and a row with no target as naming none", () => {
    const map = buildReachMap(history([
      ...RECORDED,
      edge("6", "component", asset(TOOL, "tool", "payments"), component("tool", "payments@v1", "payments")),
      edge("7", "tool_gap", asset(AGENT, "agent", "support-agent"), gap("payments-v2", ["not_found", "ambiguous"])),
      edge("8", "declares", asset(TOOL, "tool", "payments"), null),
      edge("9", "invokes", asset(AGENT, "agent", "support-agent"), null),
    ]));
    expect(map.edges.map((one) => one.record)).toEqual(["1", "2", "3"]);
    const listed = Object.fromEntries(map.notDrawn.map((one) => [one.record, one]));
    expect(listed["6"]).toMatchObject({ target: "component tool payments@v1 named payments" });
    expect(listed["6"].why).toMatch(/names the nodes/);
    expect(listed["7"]).toMatchObject({ source: "support-agent", target: "unplaced reference payments-v2 (not_found, ambiguous)" });
    expect(listed["8"].target).toBe("no target recorded");
    expect(listed["9"].why).toBe("the record names no target, so there is nothing to draw it to");
  });

  it("lists a row the backend could not read with the backend's own words, and never draws it", () => {
    const map = buildReachMap(history([
      ...RECORDED,
      edge("10", "component", asset(TOOL, "tool", "payments"), null, "the recorded target of this row could not be read, so it is not shown"),
    ], { backendUnreadable: 1 }));
    const row = map.notDrawn.find((one) => one.record === "10")!;
    expect(row.why).toBe("Athena-Backend could not read this row: the recorded target of this row could not be read, so it is not shown");
    expect(map.partial).toMatchObject({ isPartial: true, backendUnreadable: 1, unreadable: 0 });
  });

  it("reads a covered time served with no list of edges as its own case, and an uncovered time with none as not covered", () => {
    expect(buildReachMap(history(null)).state).toBe("not_listed");
    expect(buildReachMap(history(null, { covered: false, total: null })).state).toBe("not_covered");
    expect(buildReachMap(history(null, { begun: null, covered: false, total: null })).state).toBe("not_begun");
  });
});

describe("the recorded path is drawn only over the rows its readings cite", () => {
  const map = buildReachMap(history(RECORDED));

  it("draws a step over the edge whose row its reading cites", () => {
    const [step] = pathSteps(chain([hop(1, "invokes", "support-agent", "payments", ["1"])]), map);
    expect(step.step).toBe(2);
    expect(step.notRecorded).toBe(false);
    expect(step.records).toEqual([{ record: "1", status: "drawn", edge: map.edges[0] }]);
  });

  it("draws a step over every row a reading cites in its list, when it cites more than one and names no single row", () => {
    const many: PathHop = {
      ...hop(2, "performs", "a", "b", []),
      provenBy: [{ verdict: "proven", code: "action_in_force_at_dispatch", detail: "", record: null, records: ["2", "3"] }],
    };
    const [step] = pathSteps(chain([many]), map);
    expect(step.notRecorded).toBe(false);
    expect(step.records.map((one) => [one.record, one.status])).toEqual([["2", "drawn"], ["3", "drawn"]]);
  });

  it("says a step whose readings cite no row is not recorded, and draws nothing for it", () => {
    const [step] = pathSteps(chain([hop(0, "invokes", "support-agent", "payments", [null])]), map);
    expect(step.notRecorded).toBe(true);
    expect(step.records).toEqual([]);
    expect(usedEdges([step])).toEqual([]);
  });

  it("never matches a hop's names to a node: names that match a drawn edge exactly draw nothing without a row", () => {
    const steps = pathSteps(chain([hop(0, "invokes", "support-agent", "payments", [])]), map);
    expect(usedEdges(steps)).toEqual([]);
  });

  it("says a cited row that is not in force at this time as such, and as not read when the read was partial", () => {
    const [whole] = pathSteps(chain([hop(0, "invokes", "a", "b", ["99"])]), map);
    expect(whole.records[0].status).toBe("not_in_force");
    const [partial] = pathSteps(chain([hop(0, "invokes", "a", "b", ["99"])]), buildReachMap(history(RECORDED, { truncated: true })));
    expect(partial.records[0].status).toBe("not_read");
    const [notDrawn] = pathSteps(
      chain([hop(0, "invokes", "a", "b", ["4"])]),
      buildReachMap(history([...RECORDED, edge("4", "inferred", asset("x", "agent", "x"), asset(TOOL, "tool", "payments"))])),
    );
    expect(notDrawn.records[0].status).toBe("not_drawn");
  });
});

describe("after the fix", () => {
  const before = buildReachMap(history(RECORDED));
  const steps = pathSteps(chain([hop(1, "invokes", "a", "b", ["1"]), hop(2, "through_identity", "a", "b", ["2"]), hop(3, "performs", "a", "b", ["3"])]), before);
  const used = usedEdges(steps);
  const action = used.find((one) => one.kind === "action")!;

  it("defaults to the first recorded change after the dispatch that took a used edge out of force, and to none when there is none", () => {
    const dispatch = "2026-11-02T10:00:00Z";
    expect(firstRemovalAfter(dispatch, [
      [{ record: "1", inForce: true, noticedAt: "2026-10-01T00:00:00Z" }, { record: "11", inForce: false, noticedAt: "2026-11-05T00:00:00Z" }],
      [{ record: "3", inForce: false, noticedAt: "2026-11-01T00:00:00Z" }, { record: "12", inForce: false, noticedAt: "2026-11-03T09:30:00Z" }],
      [{ record: "13", inForce: true, noticedAt: "2026-11-02T12:00:00Z" }],
    ])).toBe("2026-11-03T09:30:00Z");
    expect(firstRemovalAfter(dispatch, [[{ record: "1", inForce: true, noticedAt: "2026-10-01T00:00:00Z" }]])).toBeNull();
    expect(firstRemovalAfter(null, [[{ record: "1", inForce: false, noticedAt: "2026-11-05T00:00:00Z" }]])).toBeNull();
  });

  it("reads a used edge removed only when the history records it removed, and narrowed when only the permission went", () => {
    const after = buildReachMap(history(RECORDED.slice(0, 2), { at: "2026-11-04T00:00:00Z" }));
    const changes = new Map(used.map((one) => [one.key, [{ record: "x", inForce: true, noticedAt: "2026-10-01T00:00:00Z" }]]));
    changes.set(action.key, [{ record: "3", inForce: true, noticedAt: "2026-10-01T00:00:00Z" }, { record: "21", inForce: false, noticedAt: "2026-11-03T09:30:00Z" }]);
    const fix = afterTheFix(used, after, changes, "2026-11-02T10:00:00Z");
    expect(fix.edges.map((one) => [one.edge.record, one.status])).toEqual([["1", "still_in_force"], ["2", "still_in_force"], ["3", "removed"]]);
    expect(fix.edges[2].removedAt).toBe("2026-11-03T09:30:00Z");
    expect(fix.narrowed).toBe(true);
  });

  it("never reads an edge missing from a later map as removed when no removal is recorded, or when the read was partial or its changes unread", () => {
    const after = buildReachMap(history(RECORDED.slice(0, 2), { at: "2026-11-04T00:00:00Z" }));
    const none = afterTheFix([action], after, new Map([[action.key, [{ record: "3", inForce: true, noticedAt: "2026-10-01T00:00:00Z" }]]]), "2026-11-02T10:00:00Z");
    expect(none.edges[0].status).toBe("not_recorded");
    const unread = afterTheFix([action], after, new Map([[action.key, null]]), "2026-11-02T10:00:00Z");
    expect(unread.edges[0].status).toBe("not_read");
    const partial = afterTheFix([action], buildReachMap(history(RECORDED.slice(0, 2), { truncated: true })), new Map([[action.key, []]]), "2026-11-02T10:00:00Z");
    expect(partial.edges[0].status).toBe("not_read");
    expect(none.narrowed || unread.narrowed || partial.narrowed).toBe(false);
  });

  it("keys an edge by kind, source and target, so the same edge is found again at another time", () => {
    expect(action.key).toBe(edgeKey("action", TOOL, "payments:refund"));
    expect(action.query).toEqual({ kind: "action", source: TOOL, target: "payments:refund" });
  });
});

describe("layout and table form", () => {
  it("lays out the same records the same way, whatever order they were served in", () => {
    const one = layoutReachMap(buildReachMap(history(RECORDED)).nodes);
    const other = layoutReachMap(buildReachMap(history([...RECORDED].reverse())).nodes);
    const positions = (layout: typeof one) => Array.from(layout.placed.entries()).map(([id, at]) => [id, at.x, at.y]).sort();
    expect(positions(other)).toEqual(positions(one));
    expect([other.width, other.height]).toEqual([one.width, one.height]);
  });

  it("holds in its table exactly the edges the drawing draws", () => {
    const map = buildReachMap(history(RECORDED));
    const rows = reachTable(map);
    expect(rows.map((row) => row.record).sort()).toEqual(map.edges.map((one) => one.record).sort());
    expect(rows.find((row) => row.record === "2")).toMatchObject({ from: "support-agent", relation: "acts as", to: "refunds-account" });
  });
});
