import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";

import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";

/**
 * This server passes a page of the stop trail on as Athena-Backend answers it: the rows as the
 * list they always were, and beside them what its three headers say (athena-backend
 * failsafe/views.py audit_log). A header that is no answer is passed on as none, never as
 * "all of it", and a cursor is a row's place or is not sent.
 */
const HEADERS = ["x-failsafe-total", "x-failsafe-more", "x-failsafe-next"] as const;
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
let backend: http.Server;
let says: Record<string, string> = {};
let asked: string[] = [];
let app: Express;

beforeAll(async () => {
  backend = http.createServer((req, res) => {
    req.resume();
    const json = (code: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
    if (req.url?.startsWith("/api/token/")) return json(200, { access: "access-of-admin", refresh: "refresh-of-admin" });
    if (!req.url?.startsWith("/api/failsafe/audit/")) return json(404, { detail: "Not found." });
    asked.push(req.url);
    json(200, [{ uuid: "e-1", timestamp: "2026-12-01T00:00:00Z", event: "drafted", command_uuid: null, actor_username: "alice", detail: {} }], says);
  });
  await new Promise<void>((ready) => backend.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: `http://127.0.0.1:${(backend.address() as AddressInfo).port}`, ATHENA_FAILSAFE_USER: "svc", ATHENA_FAILSAFE_PASSWORD: "svc-password" }); // pragma: allowlist secret
  vi.resetModules();
  app = await makeApp();
}, 60_000);
afterAll(async () => {
  await new Promise<void>((done) => { backend.closeAllConnections(); backend.close(() => done()); });
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

describe("a page of the stop trail", () => {
  it.each<[string, Record<string, string>, Array<string | undefined>]>([
    ["a page with more after it", { "X-Failsafe-Total": "431", "X-Failsafe-More": "true", "X-Failsafe-Next": "232" }, ["431", "true", "232"]],
    ["the last page", { "X-Failsafe-Total": "431", "X-Failsafe-More": "false" }, ["431", "false", undefined]],
    ["an older Athena-Backend, which sends none", {}, [undefined, undefined, undefined]],
    ["answers that are none", { "X-Failsafe-Total": "-1", "X-Failsafe-More": "yes", "X-Failsafe-Next": "a b" }, [undefined, undefined, undefined]],
    ["a next page beside 'no more': the two do not agree, so neither is passed on", { "X-Failsafe-Total": "3", "X-Failsafe-More": "false", "X-Failsafe-Next": "2" }, ["3", undefined, undefined]],
  ])("is passed on as answered: %s", async (_which, headers, expected) => {
    says = headers;
    const admin = request.agent(app);
    await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
    const res = await admin.get("/api/failsafe/audit");
    expect([res.status, Array.isArray(res.body), res.body[0]?.actor]).toEqual([200, true, "alice"]);
    expect(HEADERS.map((one) => res.headers[one])).toEqual(expected);
  });

  it("is asked for by its cursor, with one command's filter beside it; anything else is refused here", async () => {
    const admin = request.agent(app);
    await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
    asked = [];
    expect((await admin.get("/api/failsafe/audit?cursor=232")).status).toBe(200);
    expect((await admin.get("/api/failsafe/audit?command=11111111-2222-4333-8444-555555555555&cursor=7")).status).toBe(200);
    expect(asked).toEqual(["/api/failsafe/audit/?cursor=232", "/api/failsafe/audit/?command=11111111-2222-4333-8444-555555555555&cursor=7"]);
    for (const odd of ["cursor=", "cursor=x", "cursor=-1", "cursor=1&cursor=2", `cursor=${"9".repeat(20)}`]) {
      expect((await admin.get(`/api/failsafe/audit?${odd}`)).status, odd).toBe(400);
    }
    expect(asked).toHaveLength(2);
  });
});
