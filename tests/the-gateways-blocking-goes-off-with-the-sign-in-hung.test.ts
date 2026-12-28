import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";

import { makeApp, signIn } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";

/**
 * SAFETY: turning the gateway's blocking off (server/gateway.ts) is a stop. It goes to
 * Athena-Backend with the failsafe service token while the backend's sign-in, and every read of
 * how the gateway stands, never answers, and while the kill switch is engaged; and what the
 * backend said of it is passed on as it is.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"] as const;
const TOKEN = newServiceToken();
let seen: Array<{ line: string; token: string | undefined }> = [];
let said: { status: number; body: string } = { status: 200, body: "" };
let server: http.Server;
let app: Express;
let admin: ReturnType<typeof request.agent>;

beforeEach(async () => {
  seen = [];
  server = http.createServer((req, res) => {
    req.resume();
    seen.push({ line: `${req.method} ${req.url}`, token: req.headers["x-failsafe-service-token"] as string | undefined });
    if (req.url !== "/api/audit/gateway/watch/") return; // The sign-in and every read: never answered.
    res.writeHead(said.status, { "Content-Type": "application/json" });
    res.end(said.body);
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, {
    ATHENA_FAILSAFE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ATHENA_FAILSAFE_USER: "svc-failsafe",
    ATHENA_FAILSAFE_PASSWORD: "stand-in-only", ATHENA_FAILSAFE_SERVICE_TOKEN: TOKEN, // pragma: allowlist secret
  });
  vi.resetModules();
  app = await makeApp();
  admin = await signIn(app);
});
afterEach(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((done) => server.close(() => done()));
  for (const name of ENV) delete process.env[name];
});

const press = () => admin.post("/api/assurance/gateway/watch").send({});
const offs = () => seen.filter((one) => one.line === "POST /api/audit/gateway/watch/");

describe("turning the gateway's blocking off", () => {
  it("goes at once with the service token while a read of the gateway and the sign-in hang", async () => {
    said = { status: 200, body: JSON.stringify({ mode: "SHADOW", in_force: true, detail: "This process refuses nothing from now on." }) };
    void admin.get("/api/assurance/gateway").then(() => undefined, () => undefined);
    const answer = await press();
    expect([answer.status, answer.body.state]).toEqual([200, "off"]);
    expect(offs()).toEqual([{ line: "POST /api/audit/gateway/watch/", token: TOKEN }]);
    expect(JSON.stringify(answer.body)).not.toContain(TOKEN);
  }, 30_000);

  it.each([
    [503, { in_force: false, in_force_here: true, owed: true, detail: "In force in the process that answered." }, 503, "owed"],
    [503, { detail: "down" }, 503, "refused"],
    [403, { detail: "You do not have permission to perform this action." }, 403, "refused"],
    [200, {}, 502, "not_known"],
  ])("HTTP %i %j is passed on as HTTP %i, %s", async (status, body, answered, state) => {
    said = { status, body: JSON.stringify(body) };
    const answer = await press();
    expect([answer.status, answer.body.state]).toEqual([answered, state]);
  }, 30_000);

  it("goes while the kill switch is engaged, as a deployment's pause and a claim's revocation do; a pause's lift does not", async () => {
    said = { status: 200, body: JSON.stringify({ mode: "SHADOW", in_force: true }) };
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    expect((await press()).body.state).toBe("off");
    const id = "11111111-1111-4111-8111-111111111111";
    const stops = [`POST /api/assurance/deployments/${id}/recompute/`, `POST /api/assurance/claims/${id}/transition/`];
    // Neither is answered here: that each was sent, with the token, is what is asked.
    void admin.post(`/api/assurance/deployments/${id}/recompute`).send({ paused: true }).then(() => undefined, () => undefined);
    void admin.post(`/api/assurance/claims/${id}/transition`).send({ toStatus: "revoked", note: "x" }).then(() => undefined, () => undefined);
    await vi.waitFor(() => expect(seen.filter((one) => one.token === TOKEN).map((one) => one.line)).toEqual(expect.arrayContaining(stops)));
    expect((await admin.post(`/api/assurance/deployments/${id}/recompute`).send({ paused: false, reason: "over" })).status).toBe(503);
    expect(seen.filter((one) => one.line === stops[0])).toHaveLength(1);
  }, 30_000);

  it("is an administrator's, and nobody else's", async () => {
    expect((await request(app).post("/api/assurance/gateway/watch").set("X-Requested-With", "x").send({})).status).toBeGreaterThanOrEqual(401);
    expect(offs()).toEqual([]);
  }, 30_000);
});
