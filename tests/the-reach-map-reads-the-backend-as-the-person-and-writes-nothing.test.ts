import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import fs from "fs";
import path from "path";

import { makeApp, signIn, signInToBackend } from "./helpers";

/**
 * The reach map's three reads (server/reach-history.ts), against a stand-in
 * Athena-Backend that answers in the wire shapes the reach history contract names:
 *
 *   - each is relayed as a GET, as the signed-in person, and mapped to camelCase with
 *     every value not served kept null, a row id carried as a string, and a row that
 *     cannot be read counted, never dropped;
 *   - `at` is checked here first: given once, one exact instant with an offset; any
 *     other parameter is refused here; nothing is relayed for a refused request;
 *   - a backend that does not serve a reach read (its 404) is said as not served, a
 *     chain it does not have as not found, its 400 passed on with its words, its 403
 *     as a refusal;
 *   - no write is relayed, and the backend's paths and field names are written in
 *     server/reach-history.ts and nowhere else in this console.
 */

const DEP = "dep-1";

const EDGES = {
  at: "2026-11-02T10:00:00Z", begun: "2026-10-01T08:00:00Z", covered: true,
  edges: [
    {
      record: 812, kind: "invokes", source: { uuid: "a-1", kind: "agent", name: "support-agent" },
      target: { uuid: "t-1", kind: "tool", name: null }, in_force_from: "2026-10-01T08:00:00Z", noticed_at: "2026-10-01T08:00:00Z",
    },
    {
      record: "813", kind: "action", source: { uuid: "t-1", kind: "tool", name: null },
      target: { permission: "payments:refund" }, in_force_from: null, noticed_at: "2026-10-02T08:00:00Z",
    },
    "not an edge",
  ],
  returned: 2, total: 5, truncated: true, page_size: 2, offset: 0, next_offset: 2, unreadable: 0,
};

/** Every target shape the backend serves (assurance/edge_history_reads.py), and a row it could not read. */
const SHAPES = {
  at: "2026-11-02T10:00:00Z", begun: "2026-10-01T08:00:00Z", covered: true,
  edges: [
    { record: "820", kind: "tool_gap", source: { uuid: "a-1", kind: "agent", name: "support-agent" },
      target: { gap: { reference: "payments-v2", reasons: ["not_found", 7] } }, in_force_from: "2026-10-01T08:00:00Z", noticed_at: "2026-10-01T08:00:00Z" },
    { record: "821", kind: "component", source: { uuid: "t-1", kind: "tool", name: "payments" },
      target: { component: { kind: "tool", identifier: "payments@v1", name: "payments" } }, in_force_from: "2026-10-01T08:00:00Z", noticed_at: "2026-10-01T08:00:00Z" },
    { record: "822", kind: "declares", source: { uuid: "t-1", kind: "tool", name: "payments" },
      target: null, in_force_from: "2026-10-01T08:00:00Z", noticed_at: "2026-10-01T08:00:00Z" },
    { record: "823", kind: "component", source: { uuid: "t-2", kind: null, name: null },
      target: null, in_force_from: "2026-10-01T08:00:00Z", noticed_at: "2026-10-01T08:00:00Z",
      unreadable: "the recorded target of this row could not be read, so it is not shown" },
  ],
  returned: 4, total: 4, truncated: false, page_size: 500, offset: 0, next_offset: null, unreadable: 1,
};

/** Unknown history: the backend says so, and serves no list. */
const UNKNOWN = { at: "2026-11-02T10:00:00Z", begun: null, covered: false, edges: null, returned: 0, total: null, truncated: false, page_size: 500, offset: 0, next_offset: null, unreadable: 0 };
const NEVER = { kind: "invokes", source: "a-1", target: "t-1", begun: null, changes: null, returned: 0, total: null, truncated: false, page_size: 500, offset: 0, next_offset: null };

const CHANGES = {
  changes: [
    { record: 813, in_force: true, noticed_at: "2026-10-02T08:00:00Z" },
    { record: 990, in_force: false, noticed_at: "2026-11-03T09:30:00Z" },
  ],
};

const CHAIN = {
  uuid: "ch-1", workflow: "refunds", effect: "refund issued", verdict: "proven", effect_outcome_id: "out-1",
  observed_at: "2026-11-02T10:00:00+00:00", dispatch_at: "2026-11-02T10:00:00+00:00",
  hops: [
    {
      index: 0, from: { kind: "agent", ref: "support-agent" }, relation: "invokes", to: { kind: "tool", ref: "payments" },
      verdict: "proven", resolved: { source_uuid: "a-1", target_uuid: null },
      proven_by: [
        { verdict: "proven", code: "reach_in_force_at_dispatch", detail: "edge history row 812", record: "812", records: ["812"] },
        { verdict: "proven", code: "action_in_force_at_dispatch", detail: "two rows", record: null, records: ["813", "814"] },
      ],
      reasons: [{ verdict: "unproven", code: "x", detail: "y" }],
    },
  ],
};

interface Seen { method: string; path: string; query: string; authorization: string }

describe("the reach map's reads", () => {
  let app: Express;
  let user: Awaited<ReturnType<typeof signIn>>;
  let server: Server;
  const seen: Seen[] = [];

  beforeAll(async () => {
    const http = await import("http");
    server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const method = req.method ?? "GET";
        const [route, query = ""] = (req.url ?? "").split("?");
        const json = (code: number, payload: unknown) => {
          res.writeHead(code, { "Content-Type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        if (route === "/api/token/" && method === "POST") {
          let username = "(none)";
          try { username = String((JSON.parse(raw || "{}") as { username?: unknown }).username); } catch { /* not JSON */ }
          return json(200, { access: `access-for-${username}`, refresh: `refresh-for-${username}` });
        }
        if (route === "/api/token/revoke/") return json(200, { revoked: true });
        if (route === "/api/token/refresh/") return json(200, { access: "access-for-admin", refresh: "refresh-for-admin" });
        seen.push({ method, path: route, query, authorization: req.headers.authorization ?? "" });
        const answers: Record<string, [number, unknown]> = {
          [`/api/assurance/deployments/${DEP}/edge-history/`]: [200, EDGES],
          [`/api/assurance/deployments/${DEP}/edge-history/changes/`]: [200, CHANGES],
          [`/api/assurance/deployments/${DEP}/authority-chains/ch-1/`]: [200, CHAIN],
          "/api/assurance/deployments/dep-bare/edge-history/": [200, {}],
          "/api/assurance/deployments/dep-shapes/edge-history/": [200, SHAPES],
          "/api/assurance/deployments/dep-unknown/edge-history/": [200, UNKNOWN],
          "/api/assurance/deployments/dep-unknown/edge-history/changes/": [200, NEVER],
          "/api/assurance/deployments/dep-offset/edge-history/": [400, { offset: "?offset= must be a whole number from 0." }],
          "/api/assurance/deployments/dep-kind/edge-history/changes/": [400, { error: "?kind= must be one of ['identity', 'invokes'], not 'x'.", code: "kind_not_an_edge_kind" }],
          "/api/assurance/deployments/dep-refuses/edge-history/": [400, { error: "?at= must be a full ISO-8601 instant with an offset, such as 2026-11-02T10:00:00Z, not 'x'.", code: "at_not_an_instant" }],
          "/api/assurance/deployments/dep-forbidden/edge-history/": [403, { detail: "You do not have permission to perform this action." }],
          "/api/assurance/deployments/dep-down/edge-history/": [502, { detail: "bad gateway" }],
        };
        // Each refusal the backend's reach reads answer with, in its own words, by the code in the path.
        const coded = /^\/api\/assurance\/deployments\/dep-code-([a-z_]+)\/edge-history\/(changes\/)?$/.exec(route);
        if (coded && method === "GET") return json(400, { error: `The backend's own sentence for ${coded[1]}.`, code: coded[1] });
        const answer = answers[route];
        if (answer && method === "GET") return json(answer[0], answer[1]);
        return json(404, { detail: "Not found." });
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${port}`;
    process.env.ATHENA_FAILSAFE_USER = "svc-operator";
    process.env.ATHENA_FAILSAFE_PASSWORD = "svc-secret"; // pragma: allowlist secret
    app = await makeApp();
    user = await signIn(app);
    await signInToBackend(user);
  });

  afterAll(async () => {
    delete process.env.ATHENA_FAILSAFE_URL;
    delete process.env.ATHENA_FAILSAFE_USER;
    delete process.env.ATHENA_FAILSAFE_PASSWORD;
    await new Promise<void>((r) => server.close(() => r()));
  });

  const last = () => seen[seen.length - 1];

  it("reads the edges in force at an instant as the person, keeping every unserved value null and counting a row it cannot read", async () => {
    const res = await user.get(`/api/assurance/deployments/${DEP}/edge-history?at=2026-11-02T10:00:00Z&offset=2`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(last()).toMatchObject({ method: "GET", path: `/api/assurance/deployments/${DEP}/edge-history/`, authorization: "Bearer access-for-admin" });
    expect(new URLSearchParams(last().query).get("at")).toBe("2026-11-02T10:00:00Z");
    expect(new URLSearchParams(last().query).get("offset")).toBe("2");
    expect(res.body).toEqual({
      at: "2026-11-02T10:00:00Z", begun: "2026-10-01T08:00:00Z", covered: true,
      edges: [
        {
          record: "812", kind: "invokes",
          source: { uuid: "a-1", kind: "agent", name: "support-agent", permission: null, gap: null, component: null },
          target: { uuid: "t-1", kind: "tool", name: null, permission: null, gap: null, component: null },
          inForceFrom: "2026-10-01T08:00:00Z", noticedAt: "2026-10-01T08:00:00Z", unreadable: null,
        },
        {
          record: "813", kind: "action",
          source: { uuid: "t-1", kind: "tool", name: null, permission: null, gap: null, component: null },
          target: { uuid: null, kind: null, name: null, permission: "payments:refund", gap: null, component: null },
          inForceFrom: null, noticedAt: "2026-10-02T08:00:00Z", unreadable: null,
        },
      ],
      returned: 2, total: 5, truncated: true, pageSize: 2, offset: 0, nextOffset: 2, backendUnreadable: 0,
      unreadable: { edges: 1 },
    });
  });

  it("keeps an answer that says nothing as nothing: no begun, no covered, never an empty map that reads as covered", async () => {
    const res = await user.get("/api/assurance/deployments/dep-bare/edge-history?at=2026-11-02T10:00:00Z");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      at: null, begun: null, covered: null, edges: null, returned: null, total: null, truncated: null, pageSize: null, offset: null, nextOffset: null,
      backendUnreadable: null,
    });
  });

  it("serves every target shape as the backend sent it: a gap's reference and reasons, a component's naming, no target, and the backend's own count of rows it could not read, apart from this console's", async () => {
    const res = await user.get("/api/assurance/deployments/dep-shapes/edge-history?at=2026-11-02T10:00:00Z");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [gapRow, componentRow, declaresRow, unreadRow] = res.body.edges;
    expect(gapRow.target).toEqual({ uuid: null, kind: null, name: null, permission: null, gap: { reference: "payments-v2", reasons: ["not_found"] }, component: null });
    expect(componentRow.target).toEqual({ uuid: null, kind: null, name: null, permission: null, gap: null, component: { kind: "tool", identifier: "payments@v1", name: "payments" } });
    expect(declaresRow.target).toBeNull();
    expect(declaresRow.unreadable).toBeNull();
    expect(unreadRow.target).toBeNull();
    expect(unreadRow.unreadable).toBe("the recorded target of this row could not be read, so it is not shown");
    expect(res.body.backendUnreadable).toBe(1);
    // This console's own count, apart: the one gap reason that was not words.
    expect(res.body.unreadable).toEqual({ "edges.gapReasons": 1 });
  });

  it("keeps unknown history unknown: no list of edges and no total, and an edge nothing was ever recorded for as no list of changes, never as empty ones", async () => {
    const edges = await user.get("/api/assurance/deployments/dep-unknown/edge-history?at=2026-11-02T10:00:00Z");
    expect(edges.status).toBe(200);
    expect(edges.body).toMatchObject({ begun: null, covered: false, edges: null, total: null });
    const changes = await user.get("/api/assurance/deployments/dep-unknown/edge-history/changes?kind=invokes&source=a-1&target=t-1");
    expect(changes.status).toBe(200);
    expect(changes.body).toEqual({ changes: null, begun: null, truncated: false });
  });

  it("checks `at` here first: once, one exact instant to the second with an offset, as the backend reads one, and relays nothing it refuses", async () => {
    const before = seen.length;
    for (const query of ["", "?at=", "?at=yesterday", "?at=2026-11-02", "?at=2026-11-02T10:00:00", "?at=2026-11-02T10:00Z", "?at=2026-11-02T10:00:00.1234567Z", "?at=2026-13-45T10:00:00Z", "?at=2026-11-02T10:00:00Z&at=2026-11-03T10:00:00Z"]) {
      const res = await user.get(`/api/assurance/deployments/${DEP}/edge-history${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body.code, query).toBe("invalid_at");
    }
    for (const query of ["?at=2026-11-02T10:00:00Z&offset=-1", "?at=2026-11-02T10:00:00Z&offset=1e3"]) {
      expect((await user.get(`/api/assurance/deployments/${DEP}/edge-history${query}`)).body.code, query).toBe("invalid_offset");
    }
    const other = await user.get(`/api/assurance/deployments/${DEP}/edge-history?at=2026-11-02T10:00:00Z&kind=invokes`);
    expect(other.status).toBe(400);
    expect(other.body.code).toBe("unknown_parameter");
    expect(seen.length).toBe(before);
    // An offset other than Z is an instant too.
    expect((await user.get(`/api/assurance/deployments/${DEP}/edge-history?at=${encodeURIComponent("2026-11-02T12:00:00+02:00")}`)).status).toBe(200);
  });

  it("reads one edge's recorded changes, oldest first, with the edge passed on as asked", async () => {
    const res = await user.get(`/api/assurance/deployments/${DEP}/edge-history/changes?kind=action&source=t-1&target=${encodeURIComponent("payments:refund")}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(last().path).toBe(`/api/assurance/deployments/${DEP}/edge-history/changes/`);
    expect(Object.fromEntries(new URLSearchParams(last().query))).toEqual({ kind: "action", source: "t-1", target: "payments:refund" });
    expect(res.body).toEqual({
      changes: [
        { record: "813", inForce: true, noticedAt: "2026-10-02T08:00:00Z" },
        { record: "990", inForce: false, noticedAt: "2026-11-03T09:30:00Z" },
      ],
      begun: null,
      truncated: null,
    });
    for (const query of ["?kind=action&source=t-1", "?kind=action&source=t-1&target=", `?kind=action&source=t-1&target=${"p".repeat(2049)}`, "?kind=a&kind=b&source=t-1&target=x"]) {
      const refused = await user.get(`/api/assurance/deployments/${DEP}/edge-history/changes${query}`);
      expect(refused.status, query.slice(0, 60)).toBe(400);
      expect(refused.body.code).toBe("invalid_edge");
    }
  });

  it("reads one recorded chain with the assets the backend resolved and the row each reading rests on, null where it served none", async () => {
    const res = await user.get(`/api/assurance/deployments/${DEP}/authority-chains/ch-1`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(last().path).toBe(`/api/assurance/deployments/${DEP}/authority-chains/ch-1/`);
    expect(res.body).toEqual({
      uuid: "ch-1", workflow: "refunds", effect: "refund issued", verdict: "proven", effectOutcomeId: "out-1",
      observedAt: "2026-11-02T10:00:00+00:00", dispatchAt: "2026-11-02T10:00:00+00:00",
      hops: [
        {
          index: 0, relation: "invokes", from: { kind: "agent", ref: "support-agent" }, to: { kind: "tool", ref: "payments" },
          verdict: "proven", resolvedSource: "a-1", resolvedTarget: null,
          provenBy: [
            { verdict: "proven", code: "reach_in_force_at_dispatch", detail: "edge history row 812", record: "812", records: ["812"] },
            // Resting on more than one row: no single `record`, and every row in `records`.
            { verdict: "proven", code: "action_in_force_at_dispatch", detail: "two rows", record: null, records: ["813", "814"] },
          ],
          // A reading with no row served: null and none, never a row read out of its words.
          reasons: [{ verdict: "unproven", code: "x", detail: "y", record: null, records: [] }],
        },
      ],
    });
    expect((await user.get(`/api/assurance/deployments/${DEP}/authority-chains/..%2Fecho`)).status).toBe(400);
  });

  it("says a backend that does not serve reach history as not served, and a chain it does not have as not found", async () => {
    const edges = await user.get("/api/assurance/deployments/dep-old/edge-history?at=2026-11-02T10:00:00Z");
    expect(edges.status).toBe(404);
    expect(edges.body).toEqual({ code: "reach_history_not_served", error: "This backend does not serve reach history yet." });
    const changes = await user.get("/api/assurance/deployments/dep-old/edge-history/changes?kind=a&source=b&target=c");
    expect(changes.body.code).toBe("reach_history_not_served");
    const chain = await user.get(`/api/assurance/deployments/${DEP}/authority-chains/ch-none`);
    expect(chain.status).toBe(404);
    expect(chain.body.code).toBe("chain_not_found");
  });

  it("passes on every refusal code the backend's reach reads answer with, each with the backend's own sentence", async () => {
    const codes = ["at_missing", "at_repeated", "at_not_an_instant", "kind_missing", "source_missing", "target_missing", "kind_repeated", "kind_not_an_edge_kind", "source_not_a_source"];
    for (const code of codes) {
      const read = code.startsWith("at_") ? `edge-history?at=2026-11-02T10:00:00Z` : "edge-history/changes?kind=invokes&source=a&target=b";
      const res = await user.get(`/api/assurance/deployments/dep-code-${code}/${read}`);
      expect(res.status, code).toBe(400);
      expect(res.body, code).toEqual({
        code: "backend_refused_parameter", backendCode: code, error: `Athena-Backend refused this read: The backend's own sentence for ${code}.`,
      });
    }
  });

  it("passes on the backend's 400 with its own words and code, a bad offset's words with no code too, its 403 as a refusal, and an outage as an outage", async () => {
    const refused = await user.get("/api/assurance/deployments/dep-refuses/edge-history?at=2026-11-02T10:00:00Z");
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({
      code: "backend_refused_parameter", backendCode: "at_not_an_instant",
      error: "Athena-Backend refused this read: ?at= must be a full ISO-8601 instant with an offset, such as 2026-11-02T10:00:00Z, not 'x'.",
    });
    const kind = await user.get("/api/assurance/deployments/dep-kind/edge-history/changes?kind=x&source=a&target=b");
    expect(kind.status).toBe(400);
    expect(kind.body).toMatchObject({ backendCode: "kind_not_an_edge_kind", error: "Athena-Backend refused this read: ?kind= must be one of ['identity', 'invokes'], not 'x'." });
    const offset = await user.get("/api/assurance/deployments/dep-offset/edge-history?at=2026-11-02T10:00:00Z");
    expect(offset.status).toBe(400);
    expect(offset.body).toEqual({
      code: "backend_refused_parameter", backendCode: null, error: "Athena-Backend refused this read: offset: ?offset= must be a whole number from 0.",
    });
    const forbidden = await user.get("/api/assurance/deployments/dep-forbidden/edge-history?at=2026-11-02T10:00:00Z");
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe("backend_refused");
    const down = await user.get("/api/assurance/deployments/dep-down/edge-history?at=2026-11-02T10:00:00Z");
    expect(down.status).toBe(503);
  });

  it("relays no write: the backend sees only GETs for these reads", async () => {
    for (const route of [`/api/assurance/deployments/${DEP}/edge-history`, `/api/assurance/deployments/${DEP}/edge-history/changes`, `/api/assurance/deployments/${DEP}/authority-chains/ch-1`]) {
      for (const method of ["post", "put", "patch", "delete"] as const) {
        const res = await user[method](route).send({});
        expect(res.status, `${method} ${route}`).not.toBe(200);
      }
    }
    const reach = seen.filter((one) => /edge-history|authority-chains\/ch-/.test(one.path));
    expect(reach.length).toBeGreaterThan(0);
    expect(reach.every((one) => one.method === "GET")).toBe(true);
  });

  it("writes the backend's reach paths and field names in server/reach-history.ts and nowhere else in this console", () => {
    const root = path.resolve(__dirname, "..");
    const files = (dir: string): string[] =>
      fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) return files(rel);
        return /\.(ts|tsx)$/.test(entry.name) && !/settings/i.test(entry.name) ? [rel] : [];
      });
    // in_force_from is left out: the approval history (server/assurance.ts) reads a field of that name too.
    const wire = [/edge-history\/(changes\/)?[`'"?]/, /\bdispatch_at\b/, /\bsource_uuid\b/, /\btarget_uuid\b/, /\bnext_offset\b/];
    const holders = new Set<string>();
    for (const file of [...files("server"), ...files("client/src"), ...files("shared")]) {
      const text = fs.readFileSync(path.join(root, file), "utf8");
      if (wire.some((pattern) => pattern.test(text))) holders.add(file.split(path.sep).join("/"));
    }
    expect(Array.from(holders)).toEqual(["server/reach-history.ts"]);
  });
});
