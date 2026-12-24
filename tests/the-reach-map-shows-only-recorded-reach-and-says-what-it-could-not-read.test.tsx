// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import Authority from "@/pages/Authority";
import {
  NOT_RECORDED_KINDS, NOT_SERVED_TEXT, RECORDED_ONLY, ReachMapView, SIMULATED, type Read, type ReachMapViewProps,
} from "@/components/authority/ReachMap";
import { NOT_RECORDED_STEP, buildReachMap, pathSteps, usedEdges } from "@/components/authority/reachMapModel";
import { getQueryFn, queryClient as appQueryClient } from "@/lib/queryClient";
import type { EdgeChanges, EdgeHistoryAsOf, RecordedEdge, RecordedPath } from "@shared/reach-history";

/**
 * The reach map screen (client/src/components/authority/ReachMap.tsx):
 *
 *   - it says on the view that it shows only recorded reach, that the map may be
 *     incomplete, and that data stores and downstream systems are not recorded;
 *   - a backend that does not serve reach history is said so, and nothing is drawn;
 *   - a failed, partial, uncovered or never begun read is said as itself, never drawn
 *     as an empty map;
 *   - the recorded path is told apart by line style and a Step label as well as by
 *     colour, a step with no recorded edge says so and has no line, and the tables
 *     hold the same edges as the drawing;
 *   - after the fix, a removed edge is a dotted line labelled Removed; with no removal
 *     recorded, the view says so and leaves the time to the operator;
 *   - in sample mode the screen carries the sample marking and "Simulated
 *     environment", and reads nothing.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const END = { uuid: null, kind: null, name: null, permission: null, gap: null, component: null };
const asset = (uuid: string, kind: string, name: string | null) => ({ ...END, uuid, kind, name });
const edge = (record: string, kind: string, source: RecordedEdge["source"], target: RecordedEdge["target"], unreadable: string | null = null): RecordedEdge => ({
  record, kind, source, target, inForceFrom: "2026-10-01T00:00:00Z", noticedAt: "2026-10-01T00:00:00Z", unreadable,
});
const EDGES: RecordedEdge[] = [
  edge("1", "invokes", asset("a-1", "agent", "support-agent"), asset("t-1", "tool", "payments")),
  edge("2", "identity", asset("a-1", "agent", "support-agent"), asset("s-1", "service_account", "refunds-account")),
  edge("3", "action", asset("t-1", "tool", "payments"), { ...END, permission: "payments:refund" }),
  edge("4", "invokes", asset("a-2", "agent", "report-agent"), asset("t-2", "tool", null)),
];
const page = (edges: RecordedEdge[] | null, over: Partial<EdgeHistoryAsOf> = {}): EdgeHistoryAsOf => ({
  at: "2026-11-02T10:00:00Z", begun: "2026-10-01T00:00:00Z", covered: true, edges,
  returned: edges?.length ?? 0, total: edges?.length ?? null, truncated: false, pageSize: 500, offset: 0, nextOffset: null,
  backendUnreadable: 0, ...over,
});
const reading = (record: string | null) => ({ verdict: "proven", code: "c", detail: "d", record, records: record === null ? [] : [record] });
const PATH: RecordedPath = {
  uuid: "ch-1", workflow: "refunds", effect: "refund issued", verdict: "proven", effectOutcomeId: "out-1",
  observedAt: "2026-11-02T10:00:00Z", dispatchAt: "2026-11-02T10:00:00Z",
  hops: [
    { index: 0, relation: "authenticated_as", from: { kind: "person", ref: "p" }, to: { kind: "user", ref: "u" }, verdict: "proven", resolvedSource: null, resolvedTarget: null, provenBy: [reading(null)], reasons: [] },
    { index: 1, relation: "invokes", from: { kind: "agent", ref: "support-agent" }, to: { kind: "tool", ref: "payments" }, verdict: "proven", resolvedSource: "a-1", resolvedTarget: "t-1", provenBy: [reading("1")], reasons: [] },
    { index: 2, relation: "performs", from: { kind: "service_account", ref: "refunds-account" }, to: { kind: "action", ref: "payments:refund" }, verdict: "proven", resolvedSource: null, resolvedTarget: null, provenBy: [reading("3")], reasons: [] },
  ],
};
const ok = <T,>(data: T): Read<T> => ({ state: "ready", data });

function props(over: Partial<ReachMapViewProps> = {}): ReachMapViewProps {
  const before = over.before ?? ok(page(EDGES));
  const used = before.state === "ready" ? usedEdges(pathSteps(PATH, buildReachMap(before.data))) : [];
  return {
    sample: false,
    chains: ok([{ uuid: "ch-1", label: "refunds · refund issued" }]),
    chain: "ch-1",
    onChain: () => {},
    path: ok(PATH),
    at: "2026-11-02T10:00:00Z",
    atFrom: "dispatch",
    onAt: () => {},
    before,
    changes: new Map(used.map((one) => [one.key, ok<EdgeChanges>({ changes: [], begun: "2026-10-01T00:00:00Z", truncated: false })])),
    after: null,
    afterFrom: "none",
    onAfter: () => {},
    afterMap: null,
    ...over,
  };
}

const view = (over: Partial<ReachMapViewProps> = {}) => render(<ReachMapView {...props(over)} />);
const before = () => screen.getByTestId("reach-before");
const after = () => screen.getByTestId("reach-after");

describe("what the view says it shows", () => {
  it("says it shows only recorded reach, that it may be incomplete, and that data stores and downstream systems are not recorded", () => {
    view();
    expect(screen.getByTestId("reach-recorded-only").textContent).toBe(RECORDED_ONLY);
    expect(RECORDED_ONLY).toMatch(/may be incomplete/);
    expect(screen.getByTestId("reach-not-recorded-kinds").textContent).toBe(NOT_RECORDED_KINDS);
  });

  it("names the marked path the recorded path, and links it to no finding", () => {
    view();
    expect(screen.getByTestId("reach-path").textContent).toMatch(/The recorded path/);
    expect(document.body.textContent).toMatch(/not linked to any finding/);
    expect(document.body.textContent).not.toMatch(/attack/i);
  });
});

describe("what the view shows when it cannot draw", () => {
  it("says a backend that does not serve reach history so, and draws nothing", () => {
    view({ before: { state: "not_served" }, path: { state: "not_found" } });
    expect(screen.getByTestId("reach-not-served").textContent).toContain(NOT_SERVED_TEXT);
    expect(screen.queryByTestId("reach-drawing")).toBeNull();
    expect(screen.queryByTestId("reach-tables")).toBeNull();
    expect(screen.queryByTestId("reach-map-failed")).toBeNull();
  });

  it("says each failure as itself, never as an empty map", () => {
    const cases: Array<[Partial<ReachMapViewProps>, string, RegExp]> = [
      [{ before: { state: "error", message: "the Athena control plane answered 502" } }, "reach-map-failed", /could not be read: the Athena control plane answered 502\. Nothing is drawn/],
      [{ before: ok(page([], { begun: null })) }, "reach-map-not-begun", /History not begun.*not a map with nothing reachable/],
      [{ before: ok(page([], { covered: false })) }, "reach-map-not-covered", /Not covered at this time: reach is recorded from 2026-10-01T00:00:00Z/],
      [{ before: ok(page(EDGES, { covered: null })) }, "reach-map-not-said", /did not say whether/],
      [{ before: { state: "loading" } }, "reach-map-loading", /Reading the recorded reach/],
    ];
    for (const [over, testId, said] of cases) {
      view(over);
      expect(within(before()).getByTestId(testId).textContent, testId).toMatch(said);
      expect(within(before()).queryByTestId("reach-drawing"), testId).toBeNull();
      expect(within(before()).queryByTestId("reach-map-none-recorded"), testId).toBeNull();
      cleanup();
    }
  });

  it("states a partial read with its counts, and draws what was read", () => {
    view({ before: ok(page(EDGES, { truncated: true, returned: 4, total: 11 })) });
    expect(within(before()).getByTestId("reach-map-partial").textContent).toMatch(/Partial: 4 of 11 recorded edges in force were read/);
    expect(within(before()).getByTestId("reach-drawing")).toBeTruthy();
    view({ before: ok({ ...page(EDGES), unreadable: { edges: 2 } }) });
    expect(screen.getAllByTestId("reach-map-partial")[1].textContent).toMatch(/2 rows could not be read here\./);
  });

  it("says the rows Athena-Backend itself could not read in the same place, apart from the rows this console could not read", () => {
    view({ before: ok({ ...page(EDGES, { backendUnreadable: 3 }), unreadable: { edges: 1 } }) });
    const said = within(before()).getByTestId("reach-map-partial").textContent ?? "";
    expect(said).toMatch(/1 row could not be read here\./);
    expect(said).toMatch(/3 rows could not be read by Athena-Backend\./);
  });

  it("says a covered time served with no list of edges as its own case, and unknown history as not covered, never as an empty map", () => {
    view({ before: ok(page(null)) });
    expect(within(before()).getByTestId("reach-map-not-listed").textContent).toMatch(/served no list of edges.*not a map with nothing reachable/);
    expect(within(before()).queryByTestId("reach-map-none-recorded")).toBeNull();
    cleanup();
    view({ before: ok(page(null, { covered: false, total: null })) });
    expect(within(before()).getByTestId("reach-map-not-covered")).toBeTruthy();
    expect(within(before()).queryByTestId("reach-drawing")).toBeNull();
  });

  it("shows the backend's own words for a read it refused, not as an outage", () => {
    view({ before: { state: "error", message: "Athena-Backend refused this read: offset: ?offset= must be a whole number from 0." } });
    expect(within(before()).getByTestId("reach-map-failed").textContent).toMatch(/Athena-Backend refused this read: offset: \?offset= must be a whole number from 0\./);
    expect(within(before()).getByTestId("reach-map-failed").textContent).not.toMatch(/unavailable|did not answer/);
  });

  it("lists a component row, a gap and a row with no target under recorded and not drawn, with what each names", () => {
    const gapEnd = { ...END, gap: { reference: "payments-v2", reasons: ["not_found"] } };
    const componentEnd = { ...END, component: { kind: "tool", identifier: "payments@v1", name: "payments" } };
    view({ before: ok(page([
      ...EDGES,
      edge("20", "component", asset("t-1", "tool", "payments"), componentEnd),
      edge("21", "tool_gap", asset("a-1", "agent", "support-agent"), gapEnd),
      edge("22", "declares", asset("t-1", "tool", "payments"), null),
      edge("23", "component", asset("t-3", "tool", null), null, "the recorded target of this row could not be read, so it is not shown"),
    ])) });
    const rows = screen.getAllByTestId("reach-not-drawn-row").map((one) => one.textContent ?? "");
    expect(rows.find((one) => one.startsWith("row 20"))).toMatch(/to component tool payments@v1 named payments/);
    expect(rows.find((one) => one.startsWith("row 21"))).toMatch(/to unplaced reference payments-v2 \(not_found\)/);
    expect(rows.find((one) => one.startsWith("row 22"))).toMatch(/to no target recorded/);
    expect(rows.find((one) => one.startsWith("row 23"))).toMatch(/Athena-Backend could not read this row: the recorded target of this row could not be read/);
    expect(within(before()).getAllByTestId(/^reach-(path-)?edge$/).map((one) => one.getAttribute("data-record"))).not.toContain("20");
  });

  it("says a chain the backend does not have, and draws the map without a path", () => {
    view({ path: { state: "not_found" } });
    expect(screen.getByTestId("reach-path-not-found").textContent).toMatch(/no recorded chain with this id/);
    expect(within(before()).getByTestId("reach-drawing")).toBeTruthy();
    expect(screen.queryAllByTestId("reach-path-edge")).toEqual([]);
  });

  it("says a time with nothing recorded in force as what was recorded, not as nothing reachable", () => {
    view({ before: ok(page([])), path: null });
    expect(within(before()).getByTestId("reach-map-none-recorded").textContent).toMatch(/No reach is recorded as in force at 2026-11-02T10:00:00Z\. That is what was recorded, not a finding that nothing was reachable/);
  });
});

describe("the recorded path, without colour", () => {
  it("draws each recorded step as a thick dashed line with an arrow and a Step label, apart from the thin solid edges", () => {
    view();
    const drawing = within(before()).getByTestId("reach-drawing");
    expect(drawing.getAttribute("role")).toBe("img");
    expect(drawing.querySelector("title")?.textContent).toMatch(/Reach map/);
    expect(drawing.querySelector("desc")?.textContent).toMatch(/thick dashed line/);
    const path = within(before()).getAllByTestId("reach-path-edge");
    expect(path.map((one) => one.getAttribute("data-record")).sort()).toEqual(["1", "3"]);
    for (const one of path) {
      const line = one.querySelector("line")!;
      expect(line.getAttribute("stroke-dasharray")).toBe("9 5");
      expect(Number(line.getAttribute("stroke-width"))).toBeGreaterThan(2);
      expect(line.getAttribute("marker-end")).toMatch(/^url\(#/);
    }
    expect(path.map((one) => one.querySelector("g > text")?.textContent).sort()).toEqual(["Step 2", "Step 3"]);
    const plain = within(before()).getAllByTestId("reach-edge");
    expect(plain.every((one) => one.querySelector("line")!.getAttribute("stroke-dasharray") === null)).toBe(true);
    expect(within(before()).getByTestId("reach-legend").textContent).toMatch(/Recorded path: thick dashed line with arrows, labelled Step N/);
  });

  it("says a step with no recorded edge is not recorded, and draws no line for it", () => {
    view();
    const row = screen.getAllByTestId("reach-path-row").find((one) => one.getAttribute("data-step") === "1")!;
    expect(row.getAttribute("data-not-recorded")).toBe("true");
    expect(within(row).getByTestId("reach-step-not-recorded").textContent).toBe(NOT_RECORDED_STEP);
    expect(within(before()).getAllByTestId("reach-path-edge")).toHaveLength(2);
  });

  it("shows a node the history does not name as unnamed, with its id", () => {
    view();
    const node = within(before()).getAllByTestId("reach-node").find((one) => one.getAttribute("data-node") === "t-2")!;
    expect(node.textContent).toContain("unnamed");
    expect(node.textContent).toContain("t-2");
  });

  it("holds in its tables the same edges and steps as the drawing", () => {
    view();
    const drawn = within(before()).getAllByTestId(/^reach-(path-)?edge$/).map((one) => one.getAttribute("data-record")).sort();
    const rows = screen.getAllByTestId("reach-edge-row").map((one) => one.getAttribute("data-record")).sort();
    expect(rows).toEqual(drawn);
    expect(screen.getAllByTestId("reach-path-row").map((one) => one.getAttribute("data-step"))).toEqual(["1", "2", "3"]);
  });
});

describe("after the fix", () => {
  const removal = (used: ReturnType<typeof usedEdges>) =>
    new Map(used.map((one) => [one.key, ok<EdgeChanges>({
      changes: one.kind === "action"
        ? [{ record: "3", inForce: true, noticedAt: "2026-10-01T00:00:00Z" }, { record: "9", inForce: false, noticedAt: "2026-11-03T09:30:00Z" }]
        : [{ record: one.record, inForce: true, noticedAt: "2026-10-01T00:00:00Z" }],
      begun: "2026-10-01T00:00:00Z",
      truncated: false,
    })]));

  it("draws an edge the history records removed as a dotted line labelled Removed, and says the reach was narrowed", () => {
    const used = usedEdges(pathSteps(PATH, buildReachMap(page(EDGES))));
    const withoutPermission = EDGES.filter((one) => one.kind !== "action");
    view({
      changes: removal(used),
      after: "2026-11-03T09:30:00Z",
      afterFrom: "first_removal",
      afterMap: ok(page(withoutPermission, { at: "2026-11-03T09:30:00Z" })),
    });
    const removed = within(after()).getAllByTestId("reach-removed-edge");
    expect(removed.map((one) => one.getAttribute("data-record"))).toEqual(["3"]);
    expect(removed[0].querySelector("line")!.getAttribute("stroke-dasharray")).toBe("2 4");
    expect(removed[0].querySelector("g > text")?.textContent).toBe("Removed");
    expect(within(after()).getByTestId("reach-fix-summary").textContent).toMatch(/^Narrowed/);
    expect(screen.getByTestId("reach-after-from").textContent).toMatch(/first recorded change after the dispatch/);
    const row = screen.getAllByTestId("reach-path-row").find((one) => one.getAttribute("data-step") === "3")!;
    expect(within(row).getByTestId("reach-step-after").textContent).toBe("removed at 2026-11-03T09:30:00Z");
  });

  it("says an edge the path used that has no change recorded at all as such, not as an unread list", () => {
    const used = usedEdges(pathSteps(PATH, buildReachMap(page(EDGES))));
    view({
      changes: new Map(used.map((one) => [one.key, ok<EdgeChanges>({ changes: null, begun: null, truncated: false })])),
      after: "2026-11-04T00:00:00Z",
      afterFrom: "asked",
      afterMap: ok(page(EDGES, { at: "2026-11-04T00:00:00Z" })),
    });
    const cells = screen.getAllByTestId("reach-step-after");
    expect(cells.every((one) => one.getAttribute("data-never-recorded") === "true")).toBe(true);
    expect(cells[0].textContent).toBe("still in force; Athena-Backend records no change of this edge at all");
  });

  it("says when the history records no removal after the dispatch, and leaves the time to the operator", () => {
    view();
    expect(within(after()).getByTestId("reach-map-waiting").textContent).toMatch(/records no change after the dispatch that took an edge this path used out of force/);
    expect((screen.getByTestId("reach-after-at") as HTMLInputElement).disabled).toBe(false);
    expect(within(after()).queryByTestId("reach-removed-edge")).toBeNull();
  });
});

describe("the live screen", () => {
  const STATUS = { configured: true, reachable: true, authorized: true, url: "https://backend.invalid", detail: "ok" };
  const DEPLOYMENTS = [{ uuid: "dep-1", name: "harbor-desk", environment: "production", decision: null, decisionLabel: "" }];

  function mount(path: string, answer: (url: string) => [number, unknown]) {
    const reads: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      reads.push(String(url));
      const [status, body] = answer(String(url));
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
    }));
    const client = new QueryClient({
      defaultOptions: { ...appQueryClient.getDefaultOptions(), queries: { ...appQueryClient.getDefaultOptions().queries, queryFn: getQueryFn({ on401: "throw" }) } },
    });
    const location = memoryLocation({ path, record: true });
    render(
      <QueryClientProvider client={client}>
        <Router hook={location.hook} searchHook={location.searchHook}>
          <Authority params={{ screen: "reach" }} />
        </Router>
      </QueryClientProvider>,
    );
    return reads;
  }

  it("says a backend that does not serve reach history yet so, from this console's own 404", async () => {
    mount("/authority/reach?deployment=dep-1", (url) => {
      if (url === "/api/assurance/status") return [200, STATUS];
      if (url === "/api/assurance/deployments") return [200, DEPLOYMENTS];
      if (url.endsWith("/authority-chains")) return [200, { chains: [], returned: 0, truncated: false }];
      return [404, { error: NOT_SERVED_TEXT, code: "reach_history_not_served" }];
    });
    await waitFor(() => expect(screen.getByTestId("reach-not-served").textContent).toContain(NOT_SERVED_TEXT));
    expect(screen.queryByTestId("reach-drawing")).toBeNull();
    expect(screen.queryByTestId("read-error")).toBeNull();
  });

  it("in sample mode carries the sample marking and Simulated environment, draws the sample, and reads nothing for it", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const reads = mount("/authority/reach", () => [503, { error: "no control plane is configured" }]);
    expect(screen.getByTestId("sample-mode-banner")).toBeTruthy();
    expect(screen.getByTestId("reach-simulated").textContent).toBe(SIMULATED);
    for (const panel of ["reach-before", "reach-after", "reach-tables"]) {
      expect(within(screen.getByTestId(panel)).getByTestId("sample-panel-label"), panel).toBeTruthy();
    }
    expect(within(before()).getByTestId("reach-drawing")).toBeTruthy();
    expect(within(after()).getAllByTestId("reach-removed-edge")).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(reads.filter((url) => /edge-history|authority-chains/.test(url))).toEqual([]);
  });

  it("outside sample mode shows no sample marking", async () => {
    mount("/authority/reach?deployment=dep-1", (url) => {
      if (url === "/api/assurance/status") return [200, STATUS];
      if (url === "/api/assurance/deployments") return [200, DEPLOYMENTS];
      if (url.endsWith("/authority-chains")) return [200, { chains: [], returned: 0, truncated: false }];
      return [404, { error: NOT_SERVED_TEXT, code: "reach_history_not_served" }];
    });
    await waitFor(() => expect(screen.getByTestId("reach-not-served")).toBeTruthy());
    expect(screen.queryByTestId("sample-mode-banner")).toBeNull();
    expect(screen.queryByTestId("reach-simulated")).toBeNull();
  });
});
